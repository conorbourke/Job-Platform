import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { withDirectory, type PrivacyData } from "@/lib/personal/privacy";
import { runPrivacyScan } from "@/lib/personal/privacy-scan";
import { loadStore, saveStore } from "@/lib/personal/store";
import { todayLocal } from "@/lib/today";

/**
 * Daily privacy scan (monitoring). Triggered by GitHub Actions with
 * `Authorization: Bearer $CRON_SECRET`. Skips anyone without a name set or
 * already scanned today.
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const today = todayLocal();
  const { data: profiles } = await admin.from("profiles").select("id").eq("deactivated", false);
  const results: { found: number; added: number }[] = [];
  for (const p of profiles ?? []) {
    try {
      const stored = await loadStore<PrivacyData | null>(admin, p.id, "privacy", () => null);
      if (!stored?.profile?.fullName?.trim() || stored.lastScan === today) continue;
      const r = await runPrivacyScan(admin, p.id, withDirectory(stored), today);
      await saveStore(admin, p.id, "privacy", r.data);
      results.push({ found: r.found, added: r.added });
    } catch {
      // one failure shouldn't stop the rest
    }
  }
  return NextResponse.json({ ok: true, scanned: results.length, added: results.reduce((n, r) => n + r.added, 0) });
}
