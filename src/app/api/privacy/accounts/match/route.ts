import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { matchJdm } from "@/lib/personal/accounts";
import { jdmEntries } from "@/lib/personal/jdm";

/** Deletion links for website hosts, from the JustDeleteMe list. Body: { hosts: string[] } */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { hosts } = (await request.json().catch(() => ({}))) as { hosts?: unknown };
  const list = Array.isArray(hosts) ? hosts.filter((h): h is string => typeof h === "string" && /^[a-z0-9.-]{3,253}$/i.test(h)).slice(0, 2000) : [];
  try {
    return NextResponse.json({ routes: matchJdm(list, await jdmEntries()) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Lookup failed" }, { status: 502 });
  }
}
