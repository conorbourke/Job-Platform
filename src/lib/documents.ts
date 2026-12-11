import type { SupabaseClient } from "@supabase/supabase-js";
import { loadFactsBlock, QUALIFICATION_RULE } from "./facts";
import { aiJson } from "./ai";
import { mergeWithMaster, type CvContent } from "./cv-schema";
import { renderHtmlToPdf } from "./pdf/render";
import {
  briefHtml,
  coverLetterHtml,
  cvHtml,
  type BriefSection,
} from "./pdf/templates";
import type {
  Application,
  Company,
  CoverTemplate,
  CvTemplate,
  DocumentType,
  GeneratedDocument,
} from "./types";

// Per-page PDF margin for CV & cover: horizontal 0 (templates pad the sides),
// vertical 18mm so every page — including page 2+ — has top/bottom spacing.
export const DOC_MARGIN = { top: "18mm", bottom: "18mm", left: "0", right: "0" };

/** Format a date the way the cover letter shows it, e.g. "24 June 2026". */
function formatCoverDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

/* --------------------------- versioned storage --------------------------- */

/**
 * Store a generated document as a NEW version — documents are never
 * overwritten; every regeneration adds a row.
 */
export async function storeDocument(opts: {
  supabase: SupabaseClient;
  userId: string;
  applicationId: string;
  type: DocumentType;
  bytes: Uint8Array;
  ext: "pdf" | "docx";
  notes?: string | null;
  meta?: Record<string, unknown>;
}): Promise<GeneratedDocument> {
  const { supabase, userId, applicationId, type } = opts;

  const { data: latest } = await supabase
    .from("generated_documents")
    .select("version")
    .eq("application_id", applicationId)
    .eq("type", type)
    .order("version", { ascending: false })
    .limit(1);
  const version = (latest?.[0]?.version ?? 0) + 1;

  const contentType =
    opts.ext === "pdf"
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const path = `${userId}/${applicationId}/${type}-v${version}.${opts.ext}`;

  const { error: uploadError } = await supabase.storage
    .from("generated")
    .upload(path, opts.bytes.slice().buffer as ArrayBuffer, { contentType });
  if (uploadError) throw new Error(`Storage upload failed: ${uploadError.message}`);

  const { data: doc, error } = await supabase
    .from("generated_documents")
    .insert({
      user_id: userId,
      application_id: applicationId,
      type,
      version,
      storage_path: path,
      generation_notes: opts.notes ?? null,
      meta: opts.meta ?? {},
    })
    .select()
    .single();
  if (error) throw new Error(`Document insert failed: ${error.message}`);
  return doc as GeneratedDocument;
}

export async function downloadDocumentBytes(
  supabase: SupabaseClient,
  doc: GeneratedDocument
): Promise<Uint8Array> {
  const { data, error } = await supabase.storage
    .from("generated")
    .download(doc.storage_path);
  if (error || !data) throw new Error(`Download failed: ${error?.message}`);
  return new Uint8Array(await data.arrayBuffer());
}

/* ----------------------------- brief / prep ----------------------------- */

interface AppContext {
  application: Application;
  company: Company | null;
  attachmentTexts: string[];
}

async function loadAppContext(
  supabase: SupabaseClient,
  applicationId: string
): Promise<AppContext> {
  const { data: application } = await supabase
    .from("applications")
    .select("*")
    .eq("id", applicationId)
    .single<Application>();
  if (!application) throw new Error("Application not found");
  let company: Company | null = null;
  if (application.company_id) {
    const { data } = await supabase
      .from("companies")
      .select("*")
      .eq("id", application.company_id)
      .single<Company>();
    company = data;
  }

  // Supporting docs the candidate uploaded (job spec / personal specification).
  const { data: attachments } = await supabase
    .from("application_attachments")
    .select("filename, extracted_text")
    .eq("application_id", applicationId)
    .order("created_at");
  const attachmentTexts = (attachments ?? [])
    .filter((a) => a.extracted_text?.trim())
    .map((a) => `--- ${a.filename} ---\n${a.extracted_text!.trim()}`);

  return { application, company, attachmentTexts };
}

function contextPrompt(ctx: AppContext): string {
  return [
    `Job title: ${ctx.application.job_title}`,
    `Company: ${ctx.company?.name ?? "Unknown"}`,
    ctx.company?.recruitment_url ? `Company recruitment page: ${ctx.company.recruitment_url}` : "",
    ctx.application.location ? `Location: ${ctx.application.location}` : "",
    ctx.application.salary_text ? `Salary: ${ctx.application.salary_text}` : "",
    ctx.application.job_url ? `Job URL: ${ctx.application.job_url}` : "",
    ctx.application.notes ? `My notes: ${ctx.application.notes}` : "",
    ctx.application.job_description_text
      ? `Job description:\n${ctx.application.job_description_text}`
      : "",
    ctx.attachmentTexts.length
      ? `Supporting documents (job spec / personal specification):\n${ctx.attachmentTexts.join("\n\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function generateCompanyBrief(
  supabase: SupabaseClient,
  userId: string,
  applicationId: string
): Promise<GeneratedDocument> {
  const [ctx, facts] = await Promise.all([
    loadAppContext(supabase, applicationId),
    loadFactsBlock(supabase, userId),
  ]);
  const { sections } = await aiJson<{ sections: BriefSection[] }>({
    supabase,
    userId,
    feature: "company_brief",
    maxOutputTokens: 8000, // full PDFs' worth of sections; avoid cut-off JSON
    system:
      'You write concise company & role briefs for a job candidate. Return JSON: {"sections":[{"heading":string,"paragraphs":[string],"bullets":[string]}]}. Sections to cover: "Company overview" (what they do, size/market position as far as can be inferred — say when you are inferring), "The role" (what the job actually involves), "Why this role fits" (angles the candidate can use), "Key things to verify" (facts to check before interview). Be specific to the provided context; do not invent precise figures. ' + QUALIFICATION_RULE,
    user: contextPrompt(ctx) + (facts ? `\n\n${facts}` : ""),
  });

  const html = briefHtml({
    title: `Company & role brief — ${ctx.company?.name ?? ctx.application.job_title}`,
    subtitle: `${ctx.application.job_title}${ctx.company ? ` at ${ctx.company.name}` : ""}`,
    sections,
  });
  const pdf = await renderHtmlToPdf(html);
  return storeDocument({
    supabase,
    userId,
    applicationId,
    type: "company_brief",
    bytes: pdf,
    ext: "pdf",
  });
}

export async function generateInterviewPrep(
  supabase: SupabaseClient,
  userId: string,
  applicationId: string
): Promise<GeneratedDocument> {
  const [ctx, facts] = await Promise.all([
    loadAppContext(supabase, applicationId),
    loadFactsBlock(supabase, userId),
  ]);

  // Include the email thread — it often contains interview specifics.
  const { data: emails } = await supabase
    .from("application_emails")
    .select("direction, body_text")
    .eq("application_id", applicationId)
    .order("pasted_at");
  const thread = (emails ?? [])
    .map((e) => `${e.direction === "from_me" ? "ME" : "COMPANY"}: ${e.body_text}`)
    .join("\n---\n");

  const { sections } = await aiJson<{ sections: BriefSection[] }>({
    supabase,
    userId,
    feature: "interview_prep",
    maxOutputTokens: 8000, // full PDFs' worth of sections; avoid cut-off JSON
    system:
      'You prepare candidates for job interviews. Return JSON: {"sections":[{"heading":string,"paragraphs":[string],"bullets":[string]}]}. Sections: "Likely interview questions" (8-12, tailored to the job description), "Strong answer angles" (how to frame experience for the top 4-5 questions), "Questions to ask them" (5-6 sharp ones), "Logistics & reminders" (anything from the email thread: names, times, format). ' + QUALIFICATION_RULE,
    user:
      contextPrompt(ctx) +
      (thread ? `\n\nEmail thread:\n${thread}` : "") +
      (facts ? `\n\n${facts}` : ""),
  });

  const html = briefHtml({
    title: `Interview prep — ${ctx.application.job_title}`,
    subtitle: ctx.company ? `at ${ctx.company.name}` : "",
    sections,
  });
  const pdf = await renderHtmlToPdf(html);
  return storeDocument({
    supabase,
    userId,
    applicationId,
    type: "interview_prep",
    bytes: pdf,
    ext: "pdf",
  });
}

/* --------------------------- CV + cover + email --------------------------- */

export interface CvCoverResult {
  cv: GeneratedDocument;
  cover: GeneratedDocument;
  email_subject: string;
  email_body: string;
  application_email: string; // where to send it, if the posting states one
}

interface AiCvOutput {
  role_title: string;
  about_me: string;
  licenses: string[];
  experience_overrides: { responsibilities: string[]; achievements: string[] }[];
  cover_salutation: string;
  cover_letter_body: string;
  email_subject: string;
  email_body: string;
  application_email: string;
}

// AI prose loves em dashes, which reads as machine-written. Swap them for
// commas so tailored text looks human. (En dashes in date ranges are untouched.)
export function deDash(s: string): string {
  return s.replace(/\s*—\s*/g, ", ");
}

export async function generateCvAndCover(opts: {
  supabase: SupabaseClient;
  userId: string;
  applicationId: string;
  cvTemplateId: string;
  userNotes?: string;
  regenerationComment?: string;
  attachPortfolio: boolean;
}): Promise<CvCoverResult> {
  const { supabase, userId, applicationId } = opts;
  const [ctx, facts] = await Promise.all([
    loadAppContext(supabase, applicationId),
    loadFactsBlock(supabase, userId),
  ]);

  // Selected template (master or role template) + the master for fixed slots.
  const { data: template } = await supabase
    .from("cv_templates")
    .select("*")
    .eq("id", opts.cvTemplateId)
    .single<CvTemplate>();
  if (!template) throw new Error("CV template not found");
  const { data: master } = await supabase
    .from("cv_templates")
    .select("*")
    .eq("is_master", true)
    .single<CvTemplate>();
  if (!master) throw new Error("No master CV template — create one in CV Templates first.");

  const { data: coverTemplate } = await supabase
    .from("cover_templates")
    .select("*")
    .maybeSingle<CoverTemplate>();

  // For regeneration: feed the previous version's content back to the model.
  let previousContext = "";
  if (opts.regenerationComment) {
    const { data: prev } = await supabase
      .from("generated_documents")
      .select("meta")
      .eq("application_id", applicationId)
      .eq("type", "cv")
      .order("version", { ascending: false })
      .limit(1);
    const prevContent = (prev?.[0]?.meta as { cv_content?: CvContent })?.cv_content;
    if (prevContent) {
      previousContext = `\n\nPREVIOUS VERSION (the user wants changes to this):\n${JSON.stringify(prevContent)}\n\nUSER'S CHANGE REQUEST: ${opts.regenerationComment}`;
    } else {
      previousContext = `\n\nUSER'S CHANGE REQUEST: ${opts.regenerationComment}`;
    }
  }

  const portfolioInstruction = opts.attachPortfolio
    ? 'The candidate is attaching a portfolio PDF/slide deck of websites and admin systems they have built. Mention this attachment naturally in BOTH the cover letter and the email body (e.g. "I have also attached a portfolio of websites and admin systems I have built").'
    : "Do NOT mention any portfolio or slide deck anywhere — not in the cover letter, not in the email.";

  const out = await aiJson<AiCvOutput>({
    supabase,
    userId,
    feature: opts.regenerationComment ? "cv_cover_regeneration" : "cv_cover_generation",
    system: `You tailor CVs and cover letters to job descriptions. You NEVER invent employment history, employers, dates, education or qualifications the candidate does not have. You only rewrite the variable sections.

${QUALIFICATION_RULE} This applies to the summary, cover letter and email alike. If the CANDIDATE FACTS say something different from a template (e.g. a qualification is finished), follow the facts.

STYLE: Write in natural, human British English. Do NOT use em dashes (—) anywhere in the text; use commas, brackets or full stops instead. Avoid AI-tell phrasing.

Return JSON exactly:
{
 "role_title": string,                  // headline title tuned to the job
 "about_me": string,                    // concise professional summary tuned to the job. 2-3 sentences, MUST fit within 4 lines (roughly 50-55 words max)
 "licenses": [string],                  // reordered/filtered from the candidate's real licenses & qualifications; never add new ones
 "experience_overrides": [              // SAME length & order as the candidate's experience array. NEVER include or change job titles/companies, those are fixed.
   {"responsibilities": [string], "achievements": [string]}  // responsibilities: 2-4 tailored bullets from the candidate's REAL duties. achievements: 0-3 "Key Achievements" bullets (quantified where the master gives numbers) from the candidate's REAL results, use [] if none. Never fabricate.
 ],
 "cover_salutation": string,            // "Dear <name>," if a specific recipient/hiring-contact name is given in the job description or notes; otherwise exactly "Dear Hiring Manager,"
 "cover_letter_body": string,           // body paragraphs ONLY, separated by blank lines. Do NOT include a salutation ("Dear ..."), a sign-off ("Warm regards"), the sender's name, or contact details, the template adds those. Professional, specific, UK English
 "email_subject": string,               // e.g. "Application for <role>, <name>"
 "email_body": string,                  // short email: please find attached CV and cover letter, 3-6 sentences, UK English
 "application_email": string            // the email address the application should be SENT TO if one appears in the job description, notes or supporting documents; otherwise ""
}

${portfolioInstruction}`,
    user: `JOB CONTEXT:\n${contextPrompt(ctx)}\n\nCANDIDATE'S SELECTED CV TEMPLATE ("${template.label}"):\n${JSON.stringify(template.content)}\n\nMASTER CV (fixed facts — companies, dates, education are immutable):\n${JSON.stringify(master.content)}\n\n${facts ? `${facts}\n\n` : ""}${opts.userNotes ? `SPECIFIC INFORMATION FROM THE CANDIDATE TO USE: ${opts.userNotes}` : ""}${previousContext}`,
  });

  // Strip em dashes from all AI prose so nothing reads as machine-written.
  out.about_me = deDash(out.about_me);
  out.cover_letter_body = deDash(out.cover_letter_body);
  out.licenses = out.licenses.map(deDash);
  out.experience_overrides = out.experience_overrides.map((e) => ({
    responsibilities: e.responsibilities.map(deDash),
    achievements: (e.achievements ?? []).map(deDash),
  }));

  // Structurally enforce fixed slots: merge AI output over the master. Job
  // titles and companies stay exactly as the master, only the responsibilities
  // are re-prioritised, so the AI can't append invented role suffixes.
  const cvContent = mergeWithMaster(master.content, {
    role_title: out.role_title,
    about_me: out.about_me,
    licenses: out.licenses,
    experience_overrides: out.experience_overrides.map((e) => ({
      responsibilities: e.responsibilities,
      achievements: e.achievements,
    })),
  });

  // Render CV through the exact same pipeline as the templates themselves.
  const cvPdf = await renderHtmlToPdf(cvHtml(cvContent), { margin: DOC_MARGIN });

  // Cover letter follows a fixed format (name, date, salutation, body, sign-off,
  // signature, contact). The AI supplies the body paragraphs only.
  const contactLine = master.content.contact_line;
  const senderEmail = contactLine.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0] ?? null;
  const senderPhone = contactLine.match(/\+?\d[\d\s()]{7,}\d/)?.[0]?.trim() ?? null;
  const addressLines = (master.content.address ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  let signatureDataUrl: string | null = null;
  if (coverTemplate?.signature_image_path) {
    const { data: sig } = await supabase.storage
      .from("signatures")
      .download(coverTemplate.signature_image_path);
    if (sig) {
      const buf = Buffer.from(await sig.arrayBuffer());
      const ext = coverTemplate.signature_image_path.split(".").pop()?.toLowerCase();
      const mime = ext === "png" ? "image/png" : "image/jpeg";
      signatureDataUrl = `data:${mime};base64,${buf.toString("base64")}`;
    }
  }

  const coverPdf = await renderHtmlToPdf(
    coverLetterHtml({
      bodyText: out.cover_letter_body,
      senderName: master.content.full_name,
      addressLines,
      senderEmail,
      senderPhone,
      date: formatCoverDate(new Date()),
      salutation: out.cover_salutation?.trim() || "Dear Hiring Manager,",
      signatureDataUrl,
    }),
    { margin: DOC_MARGIN }
  );

  const applicationEmail = (out.application_email ?? "").trim();
  const sharedMeta = {
    email_subject: out.email_subject,
    email_body: out.email_body,
    application_email: applicationEmail,
  };
  const cvDoc = await storeDocument({
    supabase,
    userId,
    applicationId,
    type: "cv",
    bytes: cvPdf,
    ext: "pdf",
    notes: opts.regenerationComment ?? null,
    meta: { ...sharedMeta, cv_content: cvContent, template_label: template.label },
  });
  const coverDoc = await storeDocument({
    supabase,
    userId,
    applicationId,
    type: "cover_letter",
    bytes: coverPdf,
    ext: "pdf",
    notes: opts.regenerationComment ?? null,
    meta: sharedMeta,
  });

  return {
    cv: cvDoc,
    cover: coverDoc,
    email_subject: out.email_subject,
    email_body: out.email_body,
    application_email: applicationEmail,
  };
}
