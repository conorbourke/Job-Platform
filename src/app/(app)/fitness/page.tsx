import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { APP_URL } from "@/config";
import { defaultFitness, migrateFitness, type FitnessData } from "@/lib/personal/fitness";
import { loadStore, saveStore } from "@/lib/personal/store";
import { todayLocal } from "@/lib/today";
import { FitnessClient } from "./fitness-client";

export const metadata = { title: "Fitness" };
export const dynamic = "force-dynamic";

export default async function FitnessPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const today = todayLocal();
  const stored = await loadStore<FitnessData | null>(supabase, user.id, "fitness", () => null);
  // First visit: save the default plan so its start date stays put.
  let data = stored ?? defaultFitness(today);
  const migrated = migrateFitness(data);
  data = migrated.data;
  if (!stored || migrated.changed) await saveStore(supabase, user.id, "fitness", data).catch(() => {});
  return <FitnessClient initial={data} today={today} userId={user.id} appUrl={APP_URL} />;
}
