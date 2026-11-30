"use client";

import { useRef, useState } from "react";
import { VoiceTextarea } from "@/components/voice-textarea";
import { useUndoable } from "@/components/undo-toast";
import type { FormAnswer, FormFillState, FormQuestion, FormVersion } from "@/lib/forms/form-fill";

export interface JobOption {
  id: string;
  label: string;
}

const LEAVE = "Leave it for me to fill in";

function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function downloadUrl(id: string, format: "docx" | "pdf", n?: number) {
  const q = new URLSearchParams();
  if (n) q.set("v", String(n));
  if (format === "pdf") q.set("format", "pdf");
  const qs = q.toString();
  return `/api/form-fill/${id}/download${qs ? `?${qs}` : ""}`;
}

function needsInput(v: FormVersion | undefined) {
  return (v?.fills ?? []).filter((f) => f.status === "needs_input").length;
}

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const json = res ? await res.json().catch(() => ({})) : {};
  return { ok: !!res?.ok && !!json.form, form: json.form as FormFillState | undefined, error: json.error as string | undefined };
}

/**
 * Form Filler: upload a Word application form → answer a few multiple-choice
 * questions about anything the AI can't know → get the same form back filled
 * in (Word + PDF, signature included) → add corrections and recreate it.
 */
export function FormFillerClient({
  initialForms,
  jobs,
  initialJobId,
}: {
  initialForms: FormFillState[];
  jobs: JobOption[];
  initialJobId: string;
}) {
  const [forms, setForms] = useState(initialForms);
  const [openId, setOpenId] = useState<string | null>(initialForms[0]?.id ?? null);
  const [asking, setAsking] = useState<FormFillState | null>(null);
  const [drafting, setDrafting] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<{ id: string; message: string } | null>(null);
  const { schedule, toast } = useUndoable();
  const open = forms.find((f) => f.id === openId) ?? null;

  function upsert(form: FormFillState) {
    setForms((list) => [form, ...list.filter((f) => f.id !== form.id)]);
    setOpenId(form.id);
  }

  async function draft(form: FormFillState, answers: FormAnswer[]) {
    setAsking(null);
    setOpenId(form.id);
    setDrafting(form.id);
    setDraftError(null);
    const r = await postJson(`/api/form-fill/${form.id}`, { answers });
    setDrafting(null);
    if (!r.ok || !r.form) {
      setDraftError({ id: form.id, message: r.error ?? "Couldn't fill in the form. Try again." });
      return;
    }
    upsert(r.form);
  }

  function started(form: FormFillState) {
    upsert(form);
    if (form.questions?.length) setAsking(form);
    else void draft(form, []);
  }

  function remove(form: FormFillState) {
    setForms((list) => list.filter((f) => f.id !== form.id));
    if (openId === form.id) setOpenId(null);
    schedule(
      "Form deleted",
      async () => {
        await fetch(`/api/form-fill/${form.id}`, { method: "DELETE" });
      },
      () => setForms((list) => [...list, form].sort((a, b) => b.created_at.localeCompare(a.created_at)))
    );
  }

  return (
    <div className="max-w-4xl space-y-6">
      {toast}
      {asking && (
        <QuestionsDialog
          form={asking}
          onSubmit={(answers) => draft(asking, answers)}
          onClose={() => setAsking(null)}
        />
      )}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Form Filler</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Upload a Word application form. You&apos;ll be asked about anything it can&apos;t know, then you get
          the same form back filled in from your CV, facts and experience records, as Word and PDF, with your
          signature where one is needed. Check it, say what to change, and recreate it.
        </p>
      </div>

      <NewForm jobs={jobs} initialJobId={initialJobId} onStarted={started} />

      {forms.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Your forms</h2>
          <ul className="card divide-y divide-neutral-100">
            {forms.map((f) => {
              const latest = f.versions.at(-1);
              const missing = needsInput(latest);
              return (
                <li key={f.id}>
                  <button
                    onClick={() => setOpenId(f.id === openId ? null : f.id)}
                    className={`flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left text-sm hover:bg-neutral-50 ${
                      f.id === openId ? "bg-neutral-50" : ""
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-neutral-900">{f.title}</span>
                      <span className="text-xs text-neutral-400">
                        {when(f.created_at)} · {latest ? `version ${latest.n}` : drafting === f.id ? "filling in…" : "not filled in yet"}
                      </span>
                    </span>
                    {missing > 0 && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        {missing} to fill
                      </span>
                    )}
                    <span className="text-xs text-neutral-400">{f.id === openId ? "▲" : "▼"}</span>
                  </button>
                  {f.id === openId && open && (
                    <FormView
                      form={open}
                      drafting={drafting === open.id}
                      draftError={draftError?.id === open.id ? draftError.message : null}
                      onAsk={() => (open.questions?.length ? setAsking(open) : draft(open, []))}
                      onUpdated={upsert}
                      onDelete={() => remove(open)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/* ------------------------------- new form ------------------------------- */

function NewForm({
  jobs,
  initialJobId,
  onStarted,
}: {
  jobs: JobOption[];
  initialJobId: string;
  onStarted: (f: FormFillState) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [jobId, setJobId] = useState(jobs.some((j) => j.id === initialJobId) ? initialJobId : "");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function pick(f: File | undefined | null) {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".docx")) {
      setError("Please choose a Word .docx form. (Old .doc files: open in Word and Save As .docx.)");
      return;
    }
    setError(null);
    setFile(f);
  }

  async function submit() {
    if (!file) return;
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    if (jobId) fd.append("application_id", jobId);
    if (notes.trim()) fd.append("notes", notes.trim());
    const res = await fetch("/api/form-fill", { method: "POST", body: fd }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok || !json.form) {
      setError(json.error ?? "Couldn't read the form. Check your connection and try again.");
      return;
    }
    setFile(null);
    setNotes("");
    if (input.current) input.current.value = "";
    onStarted(json.form);
  }

  return (
    <section className="card space-y-4 p-5">
      <h2 className="font-semibold">Fill in a new form</h2>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          pick(e.dataTransfer.files?.[0]);
        }}
        onClick={() => input.current?.click()}
        className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center text-sm transition-colors ${
          dragging ? "border-accent-500 bg-accent-50" : "border-neutral-300 hover:bg-neutral-50"
        }`}
      >
        <input
          ref={input}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0])}
        />
        {file ? (
          <span className="font-medium text-neutral-800">📄 {file.name}</span>
        ) : (
          <span className="text-neutral-500">
            Drop the Word form here, or <span className="font-medium text-accent-600">choose a file</span> (.docx)
          </span>
        )}
      </div>

      <div>
        <label className="label" htmlFor="job">
          Which job is it for? <span className="font-normal text-neutral-400">(optional, helps with the longer answers)</span>
        </label>
        <select id="job" className="input" value={jobId} onChange={(e) => setJobId(e.target.value)}>
          <option value="">Not linked to a job</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="label" htmlFor="notes">
          Anything the AI should know? <span className="font-normal text-neutral-400">(optional)</span>
        </label>
        <VoiceTextarea
          id="notes"
          value={notes}
          onChange={setNotes}
          className="min-h-[5rem]"
          placeholder="e.g. Use the Quarterdeck Academy for the leadership answers. Keep the competency answers to about 200 words."
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button onClick={submit} disabled={!file || busy} className="btn-primary">
          {busy ? "Reading the form…" : "Continue"}
        </button>
        {busy && <span className="text-xs text-neutral-400">Working out what to ask you. About 20 to 40 seconds.</span>}
      </div>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

/* ---------------------------- questions pop-up ---------------------------- */

function QuestionsDialog({
  form,
  onSubmit,
  onClose,
}: {
  form: FormFillState;
  onSubmit: (answers: FormAnswer[]) => void;
  onClose: () => void;
}) {
  const questions = form.questions ?? [];
  const previous = new Map((form.answers ?? []).map((a) => [a.question, a.answer]));
  const [picked, setPicked] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const q of questions) {
      const prev = previous.get(q.question);
      if (prev) init[q.id] = prev.split("; ").filter((p) => q.options.includes(p) || p === LEAVE);
    }
    return init;
  });
  const [other, setOther] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const q of questions) {
      const prev = previous.get(q.question);
      const custom = prev?.split("; ").filter((p) => !q.options.includes(p) && p !== LEAVE).join("; ");
      if (custom) init[q.id] = custom;
    }
    return init;
  });

  function toggle(q: FormQuestion, option: string) {
    setPicked((p) => {
      const cur = p[q.id] ?? [];
      if (option === LEAVE) return { ...p, [q.id]: cur.includes(LEAVE) ? [] : [LEAVE] };
      const without = cur.filter((o) => o !== LEAVE);
      if (!q.multi) return { ...p, [q.id]: [option] };
      return { ...p, [q.id]: without.includes(option) ? without.filter((o) => o !== option) : [...without, option] };
    });
    if (option === LEAVE || !q.multi) setOther((o) => ({ ...o, [q.id]: "" }));
  }

  function answerFor(q: FormQuestion): string {
    const chosen = picked[q.id] ?? [];
    if (chosen.includes(LEAVE)) return LEAVE;
    const typed = (other[q.id] ?? "").trim();
    return [...chosen, ...(typed ? [typed] : [])].join("; ");
  }

  const answered = questions.filter((q) => answerFor(q)).length;

  function submit() {
    onSubmit(
      questions
        .map((q) => ({ question: q.question, answer: answerFor(q) || LEAVE }))
        .filter((a) => a.answer)
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="border-b border-neutral-100 px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">A few questions first</h2>
              <p className="mt-0.5 text-xs text-neutral-500">
                {form.title}: the form asks for things that aren&apos;t in your CV or settings. Pick an answer, or write
                your own. Anything you skip is left highlighted for you to fill in.
              </p>
            </div>
            <button onClick={onClose} className="btn-ghost px-2 py-1 text-lg leading-none" aria-label="Close">
              ×
            </button>
          </div>
        </div>

        <ol className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {questions.map((q, i) => {
            const chosen = picked[q.id] ?? [];
            const leave = chosen.includes(LEAVE);
            return (
              <li key={q.id} className="space-y-2">
                <p className="text-sm font-medium text-neutral-900">
                  {i + 1}. {q.question}
                  {q.multi && <span className="ml-1 font-normal text-neutral-400">(pick any)</span>}
                </p>
                <div className="flex flex-wrap gap-2">
                  {[...q.options, LEAVE].map((o) => {
                    const on = chosen.includes(o);
                    return (
                      <button
                        key={o}
                        type="button"
                        onClick={() => toggle(q, o)}
                        className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                          on
                            ? o === LEAVE
                              ? "border-amber-400 bg-amber-50 text-amber-900"
                              : "border-accent-600 bg-accent-600 text-white"
                            : "border-neutral-300 text-neutral-700 hover:bg-neutral-50"
                        }`}
                        aria-pressed={on}
                      >
                        {o}
                      </button>
                    );
                  })}
                </div>
                {!leave && (
                  <input
                    className="input"
                    placeholder={q.options.length ? "Or type your own answer" : "Type your answer"}
                    value={other[q.id] ?? ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      setOther((o) => ({ ...o, [q.id]: v }));
                      if (v && !q.multi) setPicked((p) => ({ ...p, [q.id]: [] }));
                    }}
                  />
                )}
              </li>
            );
          })}
        </ol>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 px-5 py-4">
          <span className="text-xs text-neutral-500">
            {answered} of {questions.length} answered
          </span>
          <div className="flex gap-2">
            <button onClick={() => onSubmit([])} className="btn-secondary">
              Skip, draft anyway
            </button>
            <button onClick={submit} className="btn-primary">
              Draft the form
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------- one form -------------------------------- */

function FormView({
  form,
  drafting,
  draftError,
  onAsk,
  onUpdated,
  onDelete,
}: {
  form: FormFillState;
  drafting: boolean;
  draftError: string | null;
  onAsk: () => void;
  onUpdated: (f: FormFillState) => void;
  onDelete: () => void;
}) {
  const latest = form.versions.at(-1);
  const [corrections, setCorrections] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const missing = needsInput(latest);

  async function recreate() {
    setBusy(true);
    setError(null);
    const r = await postJson(`/api/form-fill/${form.id}`, { corrections });
    setBusy(false);
    if (!r.ok || !r.form) {
      setError(r.error ?? "Couldn't recreate the form. Try again.");
      return;
    }
    setCorrections("");
    onUpdated(r.form);
  }

  if (!latest) {
    return (
      <div className="space-y-3 border-t border-neutral-100 bg-white px-4 py-5 text-sm">
        {drafting ? (
          <p className="animate-pulse text-neutral-600">
            Filling in the form and making the PDF. This can take 1 to 2 minutes…
          </p>
        ) : (
          <>
            {draftError && <p className="rounded-lg bg-red-50 p-3 text-red-700">{draftError}</p>}
            <button onClick={onAsk} className="btn-primary">
              {form.questions?.length ? `Answer ${form.questions.length} questions and draft` : "Draft the form"}
            </button>
          </>
        )}
        <button onClick={onDelete} className="block text-xs text-neutral-400 hover:text-red-600">
          Delete this form
        </button>
      </div>
    );
  }

  const fills = [...latest.fills].sort(
    (a, b) => Number(b.status === "needs_input") - Number(a.status === "needs_input") || a.p - b.p
  );
  const shown = showAll ? fills : fills.slice(0, 12);

  return (
    <div className="space-y-5 border-t border-neutral-100 bg-white px-4 py-5">
      <div className="flex flex-wrap items-center gap-2">
        {latest.has_pdf && (
          <a href={downloadUrl(form.id, "pdf")} className="btn-primary">
            Download PDF
          </a>
        )}
        <a href={downloadUrl(form.id, "docx")} className={latest.has_pdf ? "btn-secondary" : "btn-primary"}>
          Download Word (.docx)
        </a>
        <span className="text-xs text-neutral-500">
          Version {latest.n}
          {missing > 0 ? ` · ${missing} answer${missing === 1 ? "" : "s"} still need you (highlighted yellow)` : " · nothing left to fill"}
        </span>
      </div>

      {latest.warnings.length > 0 && (
        <ul className="list-disc space-y-1 rounded-lg bg-amber-50 p-3 pl-7 text-xs text-amber-800">
          {latest.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      <div>
        <h3 className="mb-2 text-sm font-semibold">What was filled in</h3>
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {shown.map((f, i) => (
            <li key={`${f.p}-${i}`} className="grid gap-1 px-3 py-2 text-sm sm:grid-cols-[12rem_1fr]">
              <span className="font-medium text-neutral-600">{f.label}</span>
              <span
                className={`whitespace-pre-wrap ${
                  f.status === "needs_input" ? "rounded bg-yellow-100 px-1 text-amber-900" : "text-neutral-800"
                }`}
              >
                {f.mode === "signature" ? "✍️ Your signature" : f.text.length > 400 && !showAll ? `${f.text.slice(0, 400)}…` : f.text}
              </span>
            </li>
          ))}
        </ul>
        {fills.length > 12 && (
          <button onClick={() => setShowAll((v) => !v)} className="mt-2 text-xs font-medium text-accent-600 hover:underline">
            {showAll ? "Show less" : `Show all ${fills.length} answers in full`}
          </button>
        )}
      </div>

      <div className="rounded-xl border border-neutral-200 p-4">
        <label className="label" htmlFor={`corr-${form.id}`}>
          Corrections
        </label>
        <VoiceTextarea
          id={`corr-${form.id}`}
          value={corrections}
          onChange={setCorrections}
          className="min-h-[6rem]"
          disabled={busy}
          placeholder="e.g. My Eircode is … Change the reason for leaving at Quarterdeck to … Make the change management answer about the Academy."
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button onClick={recreate} disabled={busy || !corrections.trim()} className="btn-primary">
            {busy ? "Recreating…" : "Recreate with corrections"}
          </button>
          {busy && <span className="text-xs text-neutral-400">This can take 1 to 2 minutes.</span>}
        </div>
        {error && <p className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold">Versions</h3>
        <ul className="space-y-1 text-sm">
          {[...form.versions].reverse().map((v) => (
            <li key={v.n} className="flex flex-wrap items-baseline gap-2">
              <span className="font-medium text-neutral-800">Version {v.n}</span>
              {v.has_pdf && (
                <a href={downloadUrl(form.id, "pdf", v.n)} className="text-xs font-medium text-accent-600 hover:underline">
                  PDF
                </a>
              )}
              <a href={downloadUrl(form.id, "docx", v.n)} className="text-xs font-medium text-accent-600 hover:underline">
                Word
              </a>
              <span className="text-xs text-neutral-400">{when(v.created_at)}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-neutral-500" title={v.corrections ?? ""}>
                {v.corrections ? `Corrections: ${v.corrections}` : "First draft"}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <button onClick={onDelete} className="text-xs text-neutral-400 hover:text-red-600">
        Delete this form
      </button>
    </div>
  );
}
