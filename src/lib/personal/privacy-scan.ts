import type { SupabaseClient } from "@supabase/supabase-js";
import { aiWebJson } from "../ai";
import { mergeFindings, type Finding, type PrivacyData } from "./privacy";

/**
 * Search the web for pages that show the owner's personal details (people-
 * search sites, data brokers, directories, old profiles, leaked lists) using
 * Claude's web search, and fold what it finds into the Privacy list.
 */
export async function runPrivacyScan(
  supabase: SupabaseClient,
  userId: string,
  data: PrivacyData,
  today: string
): Promise<{ data: PrivacyData; found: number; added: number }> {
  const p = data.profile;
  if (!p.fullName.trim()) throw new Error("Add your full name first.");
  const known = data.sites.map((s) => s.name).join(", ");
  const out = await aiWebJson<{ findings?: Finding[] }>({
    supabase,
    userId,
    feature: "privacy_scan",
    system: `You help a person find where their personal information is published online, so they can ask for it to be removed. Use web search. Look for: people-search and data-broker sites, business-contact databases (ZoomInfo, RocketReach, Apollo, Lusha, SignalHire, ContactOut and similar), public directories, company registries, old forum or social profiles, leaked or scraped lists, and any page showing their email, phone or address. Only report pages that plausibly refer to THIS person (match name plus location, email, employer or other details given). Do not report the person's own active social profiles unless they expose contact details.

Return ONLY JSON: {"findings":[{"name": site name, "url": the page about them (or the site's search page), "category": "people-search"|"b2b"|"credit-marketing"|"search"|"social"|"other", "what": short note on what data is shown, "optOutUrl": the site's removal/opt-out page if you found it, "privacyEmail": the site's privacy/DPO email if you found it}]}. Up to 15 findings, most exposing first. Never invent URLs or emails: leave a field out if you did not see it.`,
    user: [
      `Full name: ${p.fullName}`,
      p.emails ? `Email addresses: ${p.emails}` : "",
      p.phone ? `Phone: ${p.phone}` : "",
      p.location ? `Location: ${p.location}` : "",
      known ? `Already being tracked (still report them if they show this person, so they can be flagged): ${known}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    maxOutputTokens: 4000,
  });
  return mergeFindings(data, out?.findings ?? [], today);
}
