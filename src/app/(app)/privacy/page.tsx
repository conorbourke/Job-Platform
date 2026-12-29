import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { defaultPrivacy, withDirectory, type PrivacyData } from "@/lib/personal/privacy";
import { loadStore } from "@/lib/personal/store";
import { todayLocal } from "@/lib/today";
import { PrivacyClient } from "./privacy-client";

export const metadata = { title: "Privacy" };
export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const data = withDirectory(await loadStore<PrivacyData>(supabase, user.id, "privacy", defaultPrivacy));
  return <PrivacyClient initial={data} today={todayLocal()} />;
}
