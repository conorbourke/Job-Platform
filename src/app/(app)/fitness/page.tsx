import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { APP_URL } from "@/config";
import { defaultFitness, type FitnessData } from "@/lib/personal/fitness";
import { loadStore } from "@/lib/personal/store";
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
  const data = await loadStore<FitnessData>(supabase, user.id, "fitness", () => defaultFitness(today));
  return <FitnessClient initial={data} today={today} userId={user.id} appUrl={APP_URL} />;
}
