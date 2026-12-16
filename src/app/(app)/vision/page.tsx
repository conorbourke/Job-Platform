import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadEverything } from "@/lib/personal/metrics";
import { VisionClient } from "./vision-client";

export const metadata = { title: "Vision" };
export const dynamic = "force-dynamic";

export default async function VisionPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const all = await loadEverything(supabase, user.id, { live: true });
  const linked: Record<string, { total: number; doing: number; done: number }> = {};
  for (const c of all.todo.cards) {
    if (!c.goalId) continue;
    const l = (linked[c.goalId] ??= { total: 0, doing: 0, done: 0 });
    l.total++;
    if (c.column === "doing") l.doing++;
    if (c.column === "done") l.done++;
  }
  return <VisionClient initial={all.vision} metrics={all.metrics} linked={linked} />;
}
