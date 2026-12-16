import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiLimitError, aiWebJson } from "@/lib/ai";
import { defaultPrivacy, type PrivacyData, type Site } from "@/lib/personal/privacy";
import { loadStore } from "@/lib/personal/store";

interface Finding {
  name: string;
  url: string;
  category?: Site["category"];
  what?: string;
  optOutUrl?: string;
  privacyEmail?: string;
}

/**
 * Search the web for pages that show the owner's personal details (people-
 * search sites, data brokers, directories, old profiles, leaked lists) using
 * Claude's web search. Returns findings for the Privacy tab to add.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const privacy = await loadStore<PrivacyData>(supabase, user.id, "privacy", defaultPrivacy);
  const p = privacy.profile;
  if (!p.fullName.trim()) {
    return NextResponse.json({ error: "Add your full name first." }, { status: 400 });
  }

  try {
    const out = await aiWebJson<{ findings?: Finding[] }>({
      supabase,
      userId: user.id,
      feature: "privacy_scan",
      system: `You help a person find where their personal information is published online, so they can ask for it to be removed. Use web search. Look for: people-search and data-broker sites, business-contact databases (ZoomInfo, RocketReach, Apollo, Lusha, SignalHire, ContactOut), public directories, company registries, old forum or social profiles, leaked or scraped lists, and any page showing their email, phone or address. Only report pages that plausibly refer to THIS person (match name plus location, email, employer or other details given). Do not report the person's own active social profiles unless they expose contact details.

Return ONLY JSON: {"findings":[{"name": site name, "url": the page about them (or the site's search page), "category": "people-search"|"marketing"|"search"|"social"|"other", "what": short note on what data is shown, "optOutUrl": the site's removal/opt-out page if you found it, "privacyEmail": the site's privacy/DPO email if you found it}]}. Up to 15 findings, most exposing first. Never invent URLs or emails: leave a field out if you did not see it.`,
      user: [
        `Full name: ${p.fullName}`,
        p.emails ? `Email addresses: ${p.emails}` : "",
        p.phone ? `Phone: ${p.phone}` : "",
        p.location ? `Location: ${p.location}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      maxOutputTokens: 4000,
    });
    const findings = (out?.findings ?? []).filter((f) => f?.name && /^https?:\/\//.test(f.url ?? ""));
    return NextResponse.json({ findings });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Scan failed" },
      { status: err instanceof AiLimitError ? 429 : 500 }
    );
  }
}
