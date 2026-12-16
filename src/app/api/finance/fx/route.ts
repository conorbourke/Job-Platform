import { NextResponse } from "next/server";
import { fxRateToEur } from "@/lib/personal/prices";

/** EUR exchange rates for currencies in an imported statement: ?c=GBP,USD */
export async function GET(request: Request) {
  const list = (new URL(request.url).searchParams.get("c") ?? "")
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .filter((c) => /^[A-Z]{3}$/.test(c))
    .slice(0, 10);
  const rates: Record<string, number> = { EUR: 1 };
  await Promise.all(
    list.map(async (c) => {
      const r = await fxRateToEur(c);
      if (r) rates[c] = r;
    })
  );
  return NextResponse.json({ rates });
}
