import type { SupabaseClient } from "@supabase/supabase-js";
import type { UserSettings } from "./types";

/**
 * Accuracy rules every prompt that writes about the candidate shares, so a
 * finished qualification is never described as one still in progress.
 */
export const QUALIFICATION_RULE =
  'QUALIFICATIONS: Treat every degree, qualification and course as COMPLETED unless its dates clearly show it is still running (an end of "Present", "ongoing" or a future year) AND the candidate facts below do not say otherwise. Never write "currently studying", "pursuing", "undertaking", "working towards", "in progress" or similar about a completed qualification. Keep any grade or classification (e.g. Distinction) exactly as given.';

/** Longest facts text we pass to the model. */
export const MAX_FACTS_CHARS = 2000;
/** Longest experience-records text (sea time logs etc.) we pass to the model. */
export const MAX_RECORDS_CHARS = 8000;

/**
 * The candidate's own "always true" facts as a prompt block, or "" if none.
 * They win over anything in templates, notes or earlier versions.
 */
export function factsBlock(facts: string | null | undefined): string {
  const text = (facts ?? "").trim().slice(0, MAX_FACTS_CHARS);
  if (!text) return "";
  return `CANDIDATE FACTS (written by the candidate, always true; they override anything in the CV templates, notes or previous versions that conflicts with them, including the tense of qualifications):\n${text}`;
}

/**
 * The candidate's experience records (e.g. sea time: charter weeks per year,
 * vessel types and cruising areas) as a prompt block, or "" if none. Real,
 * verified detail the CV may draw on; never to be inflated.
 */
export function recordsBlock(records: string | null | undefined): string {
  const text = (records ?? "").trim().slice(0, MAX_RECORDS_CHARS);
  if (!text) return "";
  return `CANDIDATE'S EXPERIENCE RECORDS (real, written by the candidate, e.g. sea time logs). Use them as evidence where relevant to the role: you may quote totals, vessel types/sizes, cruising areas and year ranges, and you may add up figures, but never round up, inflate or invent anything not shown here. Where a total is stated and your own sum differs, use the sum of the lines. When a record belongs to one of the candidate's existing positions (it names the same employer or says which role it is part of), treat it as part of that position: draw on it for that position's responsibilities and achievements when it is relevant to the target role, and never present it as a separate job:\n${text}`;
}

/**
 * Everything the candidate has told the AI about themselves outside the CV:
 * "always true" facts plus experience records. Empty string when neither is set.
 */
export async function loadFactsBlock(supabase: SupabaseClient, userId: string): Promise<string> {
  const { data } = await supabase
    .from("profiles")
    .select("settings")
    .eq("id", userId)
    .maybeSingle<{ settings: UserSettings | null }>();
  return [factsBlock(data?.settings?.ai_facts), recordsBlock(data?.settings?.career_records)]
    .filter(Boolean)
    .join("\n\n");
}
