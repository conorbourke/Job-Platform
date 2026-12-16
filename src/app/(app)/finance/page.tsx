import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { defaultFinance, type FinanceData } from "@/lib/personal/finance";
import { resolvePending } from "@/lib/personal/prices";
import { loadStore, saveStore } from "@/lib/personal/store";
import { todayLocal } from "@/lib/today";
import { FinanceClient } from "./finance-client";

export const metadata = { title: "Finance" };
export const dynamic = "force-dynamic";

export default async function FinancePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  let finance = await loadStore<FinanceData>(supabase, user.id, "finance", defaultFinance);
  // One-off seed jobs (holding quantities, Nov 26 estimate) once price history is reachable.
  if (finance.pending) {
    try {
      const r = await Promise.race([
        resolvePending(finance),
        new Promise<null>((res) => setTimeout(() => res(null), 12000)),
      ]);
      if (r?.changed) {
        finance = r.data;
        await saveStore(supabase, user.id, "finance", finance);
      }
    } catch {
      // try again next visit
    }
  }
  return <FinanceClient initial={finance} month={todayLocal().slice(0, 7)} />;
}
