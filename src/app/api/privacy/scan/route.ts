import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiLimitError } from "@/lib/ai";
import { defaultPrivacy, withDirectory, type PrivacyData } from "@/lib/personal/privacy";
import { runPrivacyScan } from "@/lib/personal/privacy-scan";
import { loadStore, saveStore } from "@/lib/personal/store";
import { todayLocal } from "@/lib/today";

/** "Scan now": search the web for the owner's details and save what's found. */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const privacy = withDirectory(await loadStore<PrivacyData>(supabase, user.id, "privacy", defaultPrivacy));
  if (!privacy.profile.fullName.trim()) {
    return NextResponse.json({ error: "Add your full name first." }, { status: 400 });
  }
  try {
    const r = await runPrivacyScan(supabase, user.id, privacy, todayLocal());
    await saveStore(supabase, user.id, "privacy", r.data);
    return NextResponse.json({ ok: true, data: r.data, found: r.found, added: r.added });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Scan failed" },
      { status: err instanceof AiLimitError ? 429 : 500 }
    );
  }
}
