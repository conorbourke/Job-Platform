import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiLimitError, aiWebJson } from "@/lib/ai";
import type { Difficulty, Route } from "@/lib/personal/accounts";

const DIFFS: Difficulty[] = ["easy", "medium", "hard", "limited", "impossible"];

/**
 * For sites JustDeleteMe doesn't list: find each site's own account-deletion
 * page and privacy email with web search. Body: { sites: [{ host, name }] } (max 8).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { sites } = (await request.json().catch(() => ({}))) as { sites?: { host?: unknown; name?: unknown }[] };
  const list = (Array.isArray(sites) ? sites : [])
    .map((s) => ({ host: String(s?.host ?? ""), name: String(s?.name ?? "") }))
    .filter((s) => /^[a-z0-9.-]{3,253}$/i.test(s.host))
    .slice(0, 8);
  if (!list.length) return NextResponse.json({ routes: {} });

  try {
    const out = await aiWebJson<{ sites?: ({ host?: string } & Route)[] }>({
      supabase,
      userId: user.id,
      feature: "account_deletion_lookup",
      system: `For each website, find how a user deletes their account. Use web search and prefer the site's own help pages. Return ONLY JSON: {"sites":[{"host": the host as given, "deletionUrl": the page where the account is deleted or the help article explaining it, "howTo": one short line of steps (e.g. "Settings > Account > Delete account"), "difficulty": "easy"|"medium"|"hard"|"limited"|"impossible", "privacyEmail": the site's privacy/DPO email if published}]}. "impossible" means accounts can't be deleted online (then the privacy email matters most). Never invent URLs or emails: leave a field out if you didn't find it.`,
      user: list.map((s) => `- ${s.host}${s.name && s.name !== s.host ? ` (${s.name})` : ""}`).join("\n"),
      maxOutputTokens: 3000,
    });
    const routes: Record<string, Route> = {};
    for (const s of out?.sites ?? []) {
      if (!s?.host) continue;
      routes[s.host] = {
        deletionUrl: s.deletionUrl && /^https?:\/\//.test(s.deletionUrl) ? s.deletionUrl : undefined,
        howTo: typeof s.howTo === "string" ? s.howTo.slice(0, 300) : undefined,
        difficulty: DIFFS.includes(s.difficulty as Difficulty) ? s.difficulty : undefined,
        privacyEmail: typeof s.privacyEmail === "string" && /@/.test(s.privacyEmail) ? s.privacyEmail : undefined,
      };
    }
    return NextResponse.json({ routes, tried: list.map((s) => s.host) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Lookup failed" },
      { status: err instanceof AiLimitError ? 429 : 500 }
    );
  }
}
