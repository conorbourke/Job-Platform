import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { defaultFinance, type FinanceData } from "@/lib/personal/finance";
import { livePrices } from "@/lib/personal/prices";
import { loadStore } from "@/lib/personal/store";

/** Live EUR prices for the holdings in the Finance tab. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const finance = await loadStore<FinanceData>(supabase, user.id, "finance", defaultFinance);
  const prices = await livePrices(finance.holdings);
  return NextResponse.json({ prices, at: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
