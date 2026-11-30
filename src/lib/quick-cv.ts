import type { SupabaseClient } from "@supabase/supabase-js";
import { aiJson } from "./ai";
import { mergeWithMaster, type CvContent } from "./cv-schema";
import { deDash, DOC_MARGIN } from "./documents";
import { loadFactsBlock, QUALIFICATION_RULE } from "./facts";
import { renderHtmlToPdf } from "./pdf/render";
import { cvHtml } from "./pdf/templates";
import type { CvTemplate } from "./types";

/**
 * CV Builder: describe the kind of job in your own words ("skipper of 50-60ft
 * catamarans in the BVI", "event manager in Belfast") and get a CV tailored
 * to it. Files live in the existing "generated" bucket under
 * <userId>/quick-cv/, so no database table is needed; the title travels in
 * the file name.
 */

export const QUICK_CV_FOLDER = "quick-cv";
export const MAX_BRIEF_CHARS = 4000;

export interface QuickCv {
  path: string; // full storage path
  title: string;
  createdAt: string; // ISO timestamp
}

/** Turn a title into a short, safe file-name part. */
export function slugify(title: string): string {
  return (
    title
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 60)
      .replace(/-$/, "") || "cv"
  );
}

/** Storage path for a new CV: <user>/quick-cv/<timestamp>__<slug>.pdf */
export function quickCvPath(userId: string, title: string, now: Date): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  return `${userId}/${QUICK_CV_FOLDER}/${stamp}__${slugify(title)}.pdf`;
}

/** Read the title and date back out of a stored file name. */
export function parseQuickCvName(name: string): { title: string; createdAt: string } | null {
  const m = name.match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z__(.+)\.pdf$/);
  if (!m) return null;
  return {
    title: m[6].replace(/-/g, " "),
    createdAt: `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`,
  };
}

/** True only for this user's own CV Builder files (guards download/delete). */
export function isOwnQuickCvPath(userId: string, path: string): boolean {
  const prefix = `${userId}/${QUICK_CV_FOLDER}/`;
  return path.startsWith(prefix) && !path.includes("..") && !path.slice(prefix.length).includes("/");
}

/** The user's CV Builder files, newest first. */
export async function listQuickCvs(supabase: SupabaseClient, userId: string): Promise<QuickCv[]> {
  const { data } = await supabase.storage
    .from("generated")
    .list(`${userId}/${QUICK_CV_FOLDER}`, { limit: 100, sortBy: { column: "name", order: "desc" } });
  return (data ?? [])
    .map((f) => {
      const parsed = parseQuickCvName(f.name);
      return parsed ? { path: `${userId}/${QUICK_CV_FOLDER}/${f.name}`, ...parsed } : null;
    })
    .filter((x): x is QuickCv => x !== null);
}

interface AiBriefOutput {
  title: string;
  role_title: string;
  about_me: string;
  licenses: string[];
  experience_overrides: { responsibilities: string[]; achievements: string[] }[];
}

/** Build, render and store a CV tailored to the user's description. */
export async function generateCvFromBrief(opts: {
  supabase: SupabaseClient;
  userId: string;
  brief: string;
}): Promise<QuickCv> {
  const { supabase, userId } = opts;
  const brief = opts.brief.trim().slice(0, MAX_BRIEF_CHARS);
  if (!brief) throw new Error("Describe the kind of job first.");

  const [{ data: templates }, facts] = await Promise.all([
    supabase.from("cv_templates").select("*").returns<CvTemplate[]>(),
    loadFactsBlock(supabase, userId),
  ]);
  const master = (templates ?? []).find((t) => t.is_master);
  if (!master) throw new Error("No master CV yet. Create one in CV & Templates first.");

  // Role templates hold other real wording for the same jobs; useful material.
  const others = (templates ?? [])
    .filter((t) => !t.is_master)
    .map((t) => ({
      label: t.label,
      about_me: t.content.about_me,
      experience: t.content.experience.map((e) => ({
        company: e.company,
        responsibilities: e.responsibilities,
        achievements: e.achievements ?? [],
      })),
    }));

  const out = await aiJson<AiBriefOutput>({
    supabase,
    userId,
    feature: "cv_brief_generation",
    system: `You tailor a candidate's CV to the kind of job they describe in their own words (there is no specific job advert). You NEVER invent employment history, employers, dates, education, licences or qualifications the candidate does not have. You only rewrite the variable sections.

${QUALIFICATION_RULE} If the CANDIDATE FACTS say something different from a template, follow the facts.

HOW TO TAILOR: Work out what an employer for the described role values most (skills, tickets, sea time, vessel types, locations, sectors, responsibilities) and lead with the candidate's real evidence of exactly that. Follow any focus the candidate asks for (e.g. "focus on skippering skills").

STYLE: Natural, human British English. Do NOT use em dashes (—); use commas, brackets or full stops. Avoid AI-tell phrasing.

Return JSON exactly:
{
 "title": string,                 // 3-6 word name for this CV, e.g. "Skipper BVI catamarans" or "Event manager Belfast"
 "role_title": string,            // headline title for the target role
 "about_me": string,              // professional summary aimed at the described role. 2-3 sentences, MUST fit within 4 lines (about 50-55 words max)
 "licenses": [string],            // the candidate's REAL licences & qualifications, most relevant to the described role first. Include every one relevant to that kind of work; leave out only ones that add nothing for it, unless the candidate asks for all. Never add new ones; keep their wording
 "experience_overrides": [        // SAME length & order as the master CV's experience array. Never include or change job titles/companies, those are fixed
   {"responsibilities": [string], "achievements": [string]}  // responsibilities: 2-4 bullets from the candidate's REAL duties, angled at the described role. achievements: 0-3 real results (quantified where the source gives numbers), [] if none. Never fabricate
 ]
}`,
    user: `WHAT THE CANDIDATE WANTS THIS CV FOR (their own words):\n${brief}\n\nMASTER CV (fixed facts: companies, dates, education are immutable):\n${JSON.stringify(master.content)}\n\n${
      others.length ? `OTHER REAL WORDING FROM THE CANDIDATE'S ROLE TEMPLATES (same jobs, may be reused):\n${JSON.stringify(others)}\n\n` : ""
    }${facts}`,
    maxOutputTokens: 6000,
  });

  const cvContent: CvContent = mergeWithMaster(master.content, {
    role_title: out.role_title,
    about_me: deDash(out.about_me ?? ""),
    licenses: (out.licenses ?? []).map(deDash),
    experience_overrides: (out.experience_overrides ?? []).map((e) => ({
      responsibilities: (e.responsibilities ?? []).map(deDash),
      achievements: (e.achievements ?? []).map(deDash),
    })),
  });

  const pdf = await renderHtmlToPdf(cvHtml(cvContent), { margin: DOC_MARGIN });
  const title = (out.title || out.role_title || "Tailored CV").trim();
  const now = new Date();
  const path = quickCvPath(userId, title, now);
  const { error } = await supabase.storage
    .from("generated")
    .upload(path, pdf.slice().buffer as ArrayBuffer, { contentType: "application/pdf" });
  if (error) throw new Error(`Storage upload failed: ${error.message}`);

  return { path, ...parseQuickCvName(path.split("/").pop()!)! };
}
