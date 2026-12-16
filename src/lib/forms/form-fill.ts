import type { SupabaseClient } from "@supabase/supabase-js";
import { aiJson } from "../ai";
import { loadFactsBlock, QUALIFICATION_RULE } from "../facts";
import { todayLocal } from "../today";
import type { CvTemplate } from "../types";
import {
  addSignatureToDocx,
  applyFills,
  formMapText,
  imageSize,
  mapFormXml,
  readFormDocx,
  signatureRunXml,
  writeFormDocx,
  type FillMode,
  type FillOp,
} from "./docx-fill";
import { docxToPdf } from "./docx-pdf";

/**
 * Form Filler: upload a Word application form, get the same document back
 * completed, then send corrections and get a new version. Everything lives in
 * the "generated" bucket under <user>/form-fill/<id>/ (original.docx,
 * v1.docx, v2.docx…, state.json), so no database table is needed.
 */

export const FORM_FILL_FOLDER = "form-fill";
const BUCKET = "generated";
export const MAX_NOTES_CHARS = 4000;

export interface FormVersion {
  n: number;
  created_at: string;
  corrections: string | null;
  fills: FillOp[];
  warnings: string[];
  has_pdf?: boolean;
}

/** Something the AI needs from the candidate before drafting. */
export interface FormQuestion {
  id: string;
  question: string;
  options: string[]; // suggested answers; the candidate can always write their own
  multi: boolean; // more than one option may apply
}

export interface FormAnswer {
  question: string;
  answer: string;
}

export interface FormFillState {
  id: string;
  title: string;
  original_name: string;
  created_at: string;
  application_id: string | null;
  notes: string;
  questions?: FormQuestion[];
  answers?: FormAnswer[];
  versions: FormVersion[];
}

export function isValidFormId(id: string): boolean {
  return /^[\w-]{6,80}$/.test(id);
}

export function newFormId(now: Date): string {
  return now.toISOString().replace(/[:.]/g, "-") + "-" + Math.random().toString(36).slice(2, 8);
}

function folder(userId: string, id: string) {
  return `${userId}/${FORM_FILL_FOLDER}/${id}`;
}

export function versionPath(userId: string, id: string, n: number, format: "docx" | "pdf" = "docx") {
  return `${folder(userId, id)}/v${n}.${format}`;
}

/** "Application Form - Marine Officer.docx" → "Application Form - Marine Officer - completed.docx" */
export function completedFileName(
  originalName: string,
  n: number,
  latest: boolean,
  format: "docx" | "pdf" = "docx"
): string {
  const base = originalName.replace(/\.docx$/i, "").replace(/[^\w\s().,&'-]/g, " ").replace(/\s+/g, " ").trim() || "Application form";
  return `${base} - completed${latest ? "" : ` v${n}`}.${format}`;
}

async function upload(supabase: SupabaseClient, path: string, bytes: Uint8Array, contentType: string) {
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, bytes.slice().buffer as ArrayBuffer, { contentType, upsert: true, cacheControl: "0" });
  if (error) throw new Error(`Storage upload failed: ${error.message}`);
}

async function download(supabase: SupabaseClient, path: string): Promise<Uint8Array | null> {
  const { data } = await supabase.storage.from(BUCKET).download(path);
  return data ? new Uint8Array(await data.arrayBuffer()) : null;
}

export async function loadState(supabase: SupabaseClient, userId: string, id: string): Promise<FormFillState | null> {
  if (!isValidFormId(id)) return null;
  const bytes = await download(supabase, `${folder(userId, id)}/state.json`);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as FormFillState;
  } catch {
    return null;
  }
}

async function saveState(supabase: SupabaseClient, userId: string, state: FormFillState) {
  await upload(
    supabase,
    `${folder(userId, state.id)}/state.json`,
    new TextEncoder().encode(JSON.stringify(state)),
    "application/json"
  );
}

/** The user's forms, newest first. */
export async function listForms(supabase: SupabaseClient, userId: string): Promise<FormFillState[]> {
  const { data } = await supabase.storage
    .from(BUCKET)
    .list(`${userId}/${FORM_FILL_FOLDER}`, { limit: 50, sortBy: { column: "name", order: "desc" } });
  const ids = (data ?? []).map((f) => f.name).filter(isValidFormId);
  const states = await Promise.all(ids.map((id) => loadState(supabase, userId, id)));
  return states
    .filter((s): s is FormFillState => s !== null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function deleteForm(supabase: SupabaseClient, userId: string, id: string) {
  const dir = folder(userId, id);
  const { data } = await supabase.storage.from(BUCKET).list(dir, { limit: 1000 });
  const paths = (data ?? []).map((f) => `${dir}/${f.name}`);
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
}

/* ------------------------------------ AI ------------------------------------ */

const MODES: FillMode[] = ["set", "append", "blank", "replace", "after", "signature"];

/** Keep only well-formed fills; the writer re-checks targets against the form. */
export function sanitiseFills(raw: unknown): FillOp[] {
  if (!Array.isArray(raw)) return [];
  const out: FillOp[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const p = Number(r?.p);
    const mode = r?.mode as FillMode;
    const text = typeof r?.text === "string" && r.text.trim() ? r.text : mode === "signature" ? "Signature" : "";
    if (!Number.isInteger(p) || p < 0 || !MODES.includes(mode) || !text.trim()) continue;
    out.push({
      p,
      mode,
      text,
      label: typeof r.label === "string" && r.label.trim() ? r.label.trim() : `Field #${p}`,
      status: r.status === "needs_input" || /\[TO FILL/i.test(text) ? "needs_input" : "filled",
      ...(mode === "blank" ? { blank: Math.max(1, Number(r.blank) || 1) } : {}),
      ...(mode === "signature" && Number(r.blank) > 0 ? { blank: Number(r.blank) } : {}),
      ...(mode === "replace" && typeof r.find === "string" ? { find: r.find } : {}),
    });
  }
  return out;
}

const SYSTEM = `You complete job application forms (Word documents) for a candidate, writing the answers straight into the form.

You get a MAP of the form: one line per paragraph, "#<number> [T<table>.R<row>.C<column>] <text>". "∅" means the paragraph is empty (that is usually where an answer goes). ">" means a table nested inside a cell. Flags: "(merged cell, do not use)", "(spans N cols)", "(N blanks)" for ____ lines.

Return ONLY JSON:
{"title": string, "fills": [{"p": number, "mode": "set"|"append"|"blank"|"replace"|"after"|"signature", "text": string, "label": string, "status": "filled"|"needs_input", "blank"?: number, "find"?: string}]}

"title": a short name for this form, e.g. "Marine Officer, Dún Laoghaire-Rathdown County Council".

WHERE TO WRITE
- Label with an empty paragraph to its right in the same row, or the next empty paragraph in the same cell → "set" into that empty paragraph.
- Label alone in its cell with no free space next to it (e.g. "Surname:" where the answer is typed after the label) → "append" to the label's own paragraph.
- Grids (column headers in one row, empty rows below) → one row per item, "set" each column's empty cell. Work out columns from the header rows (a header spanning 2 columns, like "Dates" over "From" / "To", covers two cells).
- Repeated blocks (e.g. several "Employer:" sections) → fill in order, current/most recent job first, one job per block. Put multi-line answers (duties) in the empty paragraph(s) under that heading.
- "____" blanks → "blank" with the 1-based blank number within that paragraph (e.g. "PRINT NAME____Date:____": name is blank 1, date is blank 2).
- Signature fields ("Signature:", "Signed", "Applicant's signature") → mode "signature" (text "Signature"): the candidate's signature image is inserted there. Use "blank" with the blank number if the signature goes on a ____ line, otherwise it goes after the label. Never type the name as a signature.
- Choices written in the form such as "YES/NO" → "replace" with "find": "YES/NO" and "text": "YES" or "NO".
- Long answers (competencies, "reasons for applying", "other information") → "set" into the first empty paragraph inside that question's cell/area; if there is none, "after" the question paragraph.
- Never write into merged cells, "office use only" areas, instructions or declarations (except values they ask for, like print name and date). Never change the form's own text. Never fill the same empty paragraph twice.

WHAT TO WRITE
- The candidate's ANSWERS TO YOUR QUESTIONS are facts: use them exactly. An answer of "Leave for me to fill in" means put a "[TO FILL: …]" entry there.
- Use ONLY the candidate data given (CV, facts, experience records, notes, answers, job). Never invent employers, dates, addresses, phone numbers, qualifications, grades, exam results, referees, ID numbers or yes/no answers.
- If something the form asks for is not in the data, still place an entry there with "status": "needs_input" and "text": "[TO FILL: <what is needed>]". For a YES/NO you cannot answer from the data, use "append" on the YES/NO paragraph with "[TO FILL: YES or NO]". Leave optional fields that don't apply empty (no entry), e.g. an employee number the candidate doesn't have.
- ${QUALIFICATION_RULE}
- Dates as dd/mm/yyyy unless the form shows another format; use today's date for "Date" in the declaration. Use the candidate's full name for "print name".
- Competency/essay answers: first person, specific real examples (situation, what they did, result) from their actual experience and records, aimed at this job, about the length the form asks for (e.g. ~200 words). UK/Irish English. No em dashes.
- "label": short name of the field, e.g. "Surname", "Employer 1: Position held", "Competency: Delivering results".`;

async function candidateData(supabase: SupabaseClient, userId: string, applicationId: string | null) {
  const [{ data: master }, facts, app] = await Promise.all([
    supabase.from("cv_templates").select("content").eq("is_master", true).maybeSingle<Pick<CvTemplate, "content">>(),
    loadFactsBlock(supabase, userId),
    applicationId
      ? supabase
          .from("applications")
          .select("job_title, location, job_description_text, companies(name)")
          .eq("id", applicationId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const job = app.data as
    | { job_title: string; location: string | null; job_description_text: string | null; companies: { name: string } | null }
    | null;
  const jobText = job
    ? [
        `Job: ${job.job_title}${job.companies?.name ? ` at ${job.companies.name}` : ""}`,
        job.location ? `Location: ${job.location}` : "",
        job.job_description_text ? `Description:\n${job.job_description_text.slice(0, 10000)}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";
  return {
    cv: master?.content ?? null,
    text: [
      `CANDIDATE CV (structured; personal details, jobs, dates and education are facts):\n${JSON.stringify(master?.content ?? {})}`,
      facts,
      jobText ? `THE JOB THIS FORM IS FOR:\n${jobText}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

async function runAi(opts: {
  supabase: SupabaseClient;
  userId: string;
  map: string;
  data: string;
  notes: string;
  answers: FormAnswer[];
  hasSignature: boolean;
  previous?: FillOp[];
  corrections?: string;
}): Promise<{ title: string; fills: FillOp[] }> {
  const parts = [
    `TODAY: ${todayLocal().split("-").reverse().join("/")}`,
    opts.data,
    opts.notes.trim() ? `NOTES FROM THE CANDIDATE (facts and instructions to follow):\n${opts.notes.trim()}` : "",
    opts.answers.length
      ? `ANSWERS TO YOUR QUESTIONS:\n${opts.answers.map((a) => `- ${a.question}\n  → ${a.answer}`).join("\n")}`
      : "",
    opts.hasSignature
      ? "The candidate has a signature image on file: use mode \"signature\" wherever the form asks for a signature."
      : "The candidate has NO signature image on file: for signature fields use \"[TO FILL: signature]\" with status \"needs_input\".",
    `FORM MAP:\n${opts.map}`,
  ];
  if (opts.previous) {
    parts.push(
      `YOUR PREVIOUS FILLS (the version the candidate reviewed):\n${JSON.stringify(opts.previous)}`,
      `CORRECTIONS FROM THE CANDIDATE: apply every one of these. Keep all other fills exactly as they were unless a correction affects them. Corrections that supply missing information replace the matching "[TO FILL: …]" entries. Return the COMPLETE fills list again, not just the changes.\n${opts.corrections}`
    );
  }
  const out = await aiJson<{ title?: string; fills?: unknown }>({
    supabase: opts.supabase,
    userId: opts.userId,
    feature: "form_fill",
    system: SYSTEM,
    user: parts.filter(Boolean).join("\n\n"),
    maxOutputTokens: 16000,
  });
  return { title: (out.title ?? "").trim(), fills: sanitiseFills(out.fills) };
}

/** The candidate's signature image (from Settings), if any. */
async function loadSignature(supabase: SupabaseClient, userId: string) {
  const { data: cover } = await supabase
    .from("cover_templates")
    .select("signature_image_path")
    .eq("user_id", userId)
    .maybeSingle<{ signature_image_path: string | null }>();
  if (!cover?.signature_image_path) return null;
  const { data } = await supabase.storage.from("signatures").download(cover.signature_image_path);
  if (!data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  const size = imageSize(bytes);
  return size ? { bytes, ...size } : null;
}

async function renderVersion(
  supabase: SupabaseClient,
  userId: string,
  state: FormFillState,
  original: Uint8Array,
  fills: FillOp[],
  corrections: string | null,
  signature: Awaited<ReturnType<typeof loadSignature>>
): Promise<FormVersion> {
  const { zip, xml } = await readFormDocx(original);
  const paras = mapFormXml(xml);
  const result = applyFills(xml, paras, fills, {
    signatureRun: signature ? signatureRunXml(signature.width, signature.height) : null,
  });
  if (result.signatureUsed && signature) await addSignatureToDocx(zip, signature.bytes, signature.ext);
  const n = (state.versions.at(-1)?.n ?? 0) + 1;
  const docx = await writeFormDocx(zip, result.xml);
  await upload(
    supabase,
    versionPath(userId, state.id, n),
    docx,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );

  const warnings = [...result.warnings];
  let hasPdf = false;
  try {
    const { pdf, exactLayout } = await docxToPdf(docx, result.xml);
    await upload(supabase, versionPath(userId, state.id, n, "pdf"), pdf, "application/pdf");
    hasPdf = true;
    if (!exactLayout) {
      warnings.push("The PDF uses a simplified layout this time. For an exact copy, open the .docx and export it to PDF.");
    }
  } catch (err) {
    warnings.push(`PDF couldn't be made (${err instanceof Error ? err.message : "unknown error"}). The .docx is ready.`);
  }

  return { n, created_at: new Date().toISOString(), corrections, fills, warnings, has_pdf: hasPdf };
}

const QUESTIONS_SYSTEM = `You are about to fill in a job application form (a Word document) for a candidate. First, work out what you must ASK them.

You get the candidate's data (CV, facts, experience records, notes, job) and a MAP of the form: one line per paragraph, "#<number> [T<table>.R<row>.C<column>] <text>", "∅" = empty.

Return ONLY JSON: {"title": string, "questions": [{"id": "q1", "question": string, "options": [string], "multi": boolean}]}

"title": a short name for this form, e.g. "Marine Officer, Dún Laoghaire-Rathdown County Council".

Ask only for things the form asks for that are NOT in the candidate's data or notes, plus choices only the candidate can make:
- Yes/No declarations (e.g. objections to contacting employers, pension, redundancy, driving licence, interview arrangements, eligibility criteria) → options like ["Yes", "No"].
- Choices with likely answers (e.g. where they saw the job: the employer's website, publicjobs.ie, LinkedIn, Indeed, a newspaper) → 2-5 options.
- Missing personal facts (e.g. Eircode/postcode, home phone, employee number, school names and exam results, qualification dates) → "options": [] (they'll type or say it). Group related items into one question (e.g. one question per referee asking for name, position, address, email and employer).
- For long essay/competency answers, only if there is a genuine choice: which of their real roles or projects to use as the example → options are their actual roles, "multi": true.
Skip: anything answerable from the data, office-use fields, and optional fields that clearly don't apply. At most 12 questions, most important first. Plain, friendly wording. If nothing is needed, return "questions": [].`;

function sanitiseQuestions(raw: unknown): FormQuestion[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[])
    .filter((q) => typeof q?.question === "string" && q.question.trim())
    .slice(0, 12)
    .map((q, i) => ({
      id: `q${i + 1}`,
      question: String(q.question).trim(),
      options: Array.isArray(q.options)
        ? (q.options as unknown[]).filter((o): o is string => typeof o === "string" && !!o.trim()).slice(0, 8)
        : [],
      multi: q.multi === true,
    }));
}

/** Step 1: upload the form and work out what to ask the candidate first. */
export async function startForm(opts: {
  supabase: SupabaseClient;
  userId: string;
  fileName: string;
  bytes: Uint8Array;
  applicationId: string | null;
  notes: string;
}): Promise<FormFillState> {
  const { supabase, userId } = opts;
  const { xml } = await readFormDocx(opts.bytes);
  const paras = mapFormXml(xml);
  if (paras.filter((p) => p.text.trim()).length < 3) {
    throw new Error("Couldn't find any questions in that document.");
  }

  const id = newFormId(new Date());
  await upload(
    supabase,
    `${folder(userId, id)}/original.docx`,
    opts.bytes,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );

  const data = await candidateData(supabase, userId, opts.applicationId);
  const out = await aiJson<{ title?: string; questions?: unknown }>({
    supabase,
    userId,
    feature: "form_questions",
    system: QUESTIONS_SYSTEM,
    user: [
      data.text,
      opts.notes.trim() ? `NOTES FROM THE CANDIDATE:\n${opts.notes.trim()}` : "",
      `FORM MAP:\n${formMapText(paras)}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    maxOutputTokens: 3000,
  });

  const state: FormFillState = {
    id,
    title: (out.title ?? "").trim() || opts.fileName.replace(/\.docx$/i, ""),
    original_name: opts.fileName,
    created_at: new Date().toISOString(),
    application_id: opts.applicationId,
    notes: opts.notes,
    questions: sanitiseQuestions(out.questions),
    answers: [],
    versions: [],
  };
  await saveState(supabase, userId, state);
  return state;
}

/**
 * Step 2 (and every correction after it): fill the form and store a new
 * version (.docx + .pdf). `answers` are the candidate's answers to the
 * questions; `corrections` is set when revising an earlier version.
 */
export async function draftForm(opts: {
  supabase: SupabaseClient;
  userId: string;
  id: string;
  answers?: FormAnswer[];
  corrections?: string;
}): Promise<FormFillState> {
  const { supabase, userId } = opts;
  const state = await loadState(supabase, userId, opts.id);
  if (!state) throw new Error("Form not found.");
  if (opts.answers) state.answers = opts.answers;
  const original = await download(supabase, `${folder(userId, state.id)}/original.docx`);
  if (!original) throw new Error("The original form is missing from storage.");

  const { xml } = await readFormDocx(original);
  const paras = mapFormXml(xml);
  const [data, signature] = await Promise.all([
    candidateData(supabase, userId, state.application_id),
    loadSignature(supabase, userId),
  ]);
  const previous = opts.corrections ? state.versions.at(-1)?.fills : undefined;
  const ai = await runAi({
    supabase,
    userId,
    map: formMapText(paras),
    data: data.text,
    notes: state.notes,
    answers: state.answers ?? [],
    hasSignature: !!signature,
    ...(previous ? { previous, corrections: opts.corrections } : {}),
  });
  if (ai.fills.length === 0) {
    throw new Error(
      opts.corrections
        ? "The AI didn't return any answers. Try rewording the corrections."
        : "The AI couldn't work out where the answers go in this form."
    );
  }
  if (ai.title && !state.versions.length) state.title = ai.title;

  state.versions.push(
    await renderVersion(supabase, userId, state, original, ai.fills, opts.corrections ?? null, signature)
  );
  await saveState(supabase, userId, state);
  return state;
}
