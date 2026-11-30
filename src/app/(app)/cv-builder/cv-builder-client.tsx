"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useDictation } from "@/components/use-dictation";
import { useUndoable } from "@/components/undo-toast";
import type { QuickCv } from "@/lib/quick-cv";

const MAX_CHARS = 4000;
const DRAFT_KEY = "cv-builder-draft";

const EXAMPLES = [
  "Skipper in the BVI on 50 to 60 foot catamarans. Focus on skippering skills, guest experience and all relevant licences.",
  "Event manager job in Belfast. Focus on planning, budgets, suppliers and running events on the day.",
  "Sailing instructor at a watersports centre. Focus on teaching, safety and RYA instructor tickets.",
];

function downloadUrl(path: string, inline = false) {
  return `/api/quick-cv/download?path=${encodeURIComponent(path)}${inline ? "&inline=1" : ""}`;
}

function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Describe the job you want a CV for (typed or spoken), then create it. */
export function CvBuilderClient({ initialCvs, hasMaster }: { initialCvs: QuickCv[]; hasMaster: boolean }) {
  const [brief, setBrief] = useState("");
  const [cvs, setCvs] = useState(initialCvs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latest, setLatest] = useState<QuickCv | null>(null);
  const { schedule, toast } = useUndoable();

  const dictation = useDictation((text) =>
    setBrief((b) => (b && !/\s$/.test(b) ? `${b} ${text}` : b + text).slice(0, MAX_CHARS))
  );

  // Keep an unsent description if you leave the page.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) setBrief(saved);
    } catch {}
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, brief);
    } catch {}
  }, [brief]);

  async function create() {
    dictation.stop();
    setBusy(true);
    setError(null);
    setLatest(null);
    const res = await fetch("/api/quick-cv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brief }),
    }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok || !json.cv) {
      setError(json.error ?? "Couldn't create the CV. Check your connection and try again.");
      return;
    }
    setLatest(json.cv);
    setCvs((list) => [json.cv, ...list]);
  }

  function remove(cv: QuickCv) {
    setCvs((list) => list.filter((c) => c.path !== cv.path));
    if (latest?.path === cv.path) setLatest(null);
    schedule(
      "CV deleted",
      async () => {
        await fetch(`/api/quick-cv?path=${encodeURIComponent(cv.path)}`, { method: "DELETE" });
      },
      () => setCvs((list) => [...list, cv].sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    );
  }

  const shown = dictation.interim ? `${brief}${brief && !/\s$/.test(brief) ? " " : ""}${dictation.interim}` : brief;

  return (
    <div className="max-w-3xl space-y-6">
      {toast}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">CV Builder</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Say or type the kind of job you want a CV for. It&apos;s built from your master CV, so
          only your real experience and licences are used, tailored to that kind of role.
        </p>
      </div>

      {!hasMaster && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          You need a master CV first.{" "}
          <Link href="/templates" className="font-medium underline">
            Set it up in CV &amp; Templates
          </Link>
          .
        </div>
      )}

      <section className="card space-y-3 p-5">
        <label htmlFor="brief" className="label">
          What&apos;s this CV for?
        </label>
        <div className="relative">
          <textarea
            id="brief"
            className={`input min-h-[9rem] pr-14 ${dictation.listening ? "ring-2 ring-red-300" : ""}`}
            placeholder="e.g. Skipper in the BVI on 50-60ft catamarans, focus on skippering skills and include all relevant licences."
            maxLength={MAX_CHARS}
            value={shown}
            readOnly={dictation.listening}
            onChange={(e) => setBrief(e.target.value)}
          />
          {dictation.supported && (
            <button
              type="button"
              onClick={dictation.listening ? dictation.stop : dictation.start}
              className={`absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full text-lg transition-colors ${
                dictation.listening
                  ? "animate-pulse bg-red-600 text-white"
                  : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200"
              }`}
              aria-label={dictation.listening ? "Stop voice input" : "Speak instead of typing"}
              title={dictation.listening ? "Stop" : "Speak"}
            >
              {dictation.listening ? "■" : "🎤"}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-400">
          <span>
            {dictation.listening
              ? "Listening… tap ■ when you're done."
              : dictation.supported
                ? "Tap 🎤 to talk, or type."
                : "Type here, or use your keyboard's mic to dictate."}
          </span>
          <span>
            {brief.length}/{MAX_CHARS}
          </span>
        </div>
        {dictation.error && <p className="text-xs text-red-600">{dictation.error}</p>}

        {!brief.trim() && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-neutral-500">Try one of these:</p>
            <div className="flex flex-col gap-1">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setBrief(ex)}
                  className="rounded-lg border border-neutral-200 px-3 py-2 text-left text-xs text-neutral-600 hover:bg-neutral-50"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            onClick={create}
            disabled={busy || !brief.trim() || !hasMaster}
            className="btn-primary"
          >
            {busy ? "Creating your CV…" : "Create CV"}
          </button>
          {brief && !busy && (
            <button onClick={() => setBrief("")} className="btn-ghost text-sm">
              Clear
            </button>
          )}
          {busy && <span className="text-xs text-neutral-400">This usually takes 20 to 40 seconds.</span>}
        </div>
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </section>

      {latest && (
        <section className="rounded-xl border border-green-200 bg-green-50 p-5">
          <p className="font-medium text-green-900">Your CV is ready: {latest.title}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={downloadUrl(latest.path)} className="btn-primary">
              Download PDF
            </a>
            <a href={downloadUrl(latest.path, true)} target="_blank" rel="noopener noreferrer" className="btn-secondary">
              Preview
            </a>
          </div>
          <p className="mt-2 text-xs text-green-800">
            Not quite right? Change the description above (e.g. &quot;put the RYA tickets first&quot;) and create it again.
          </p>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Your CVs</h2>
        {cvs.length === 0 ? (
          <p className="text-sm text-neutral-400">CVs you create here will be listed here.</p>
        ) : (
          <ul className="card divide-y divide-neutral-100">
            {cvs.map((cv) => (
              <li key={cv.path} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-neutral-900">{cv.title}</span>
                  <span className="text-xs text-neutral-400">{when(cv.createdAt)}</span>
                </span>
                <a href={downloadUrl(cv.path, true)} target="_blank" rel="noopener noreferrer" className="btn-ghost px-2 py-1 text-xs">
                  Preview
                </a>
                <a href={downloadUrl(cv.path)} className="btn-secondary px-3 py-1 text-xs">
                  Download
                </a>
                <button onClick={() => remove(cv)} className="btn-ghost px-2 py-1 text-xs text-red-500" title="Delete">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
