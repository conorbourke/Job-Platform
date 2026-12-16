import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { LB_PER_KG, upsertWeight, type FitnessData } from "@/lib/personal/fitness";
import { loadStore, saveStore } from "@/lib/personal/store";
import { todayLocal } from "@/lib/today";

/**
 * Health data in from an iPhone Shortcut (Apple Health) or any automation.
 * POST JSON: { "token": "...", "weight_kg"?: 81.2, "weight_lb"?: 179, "steps"?: 8400,
 *              "calories_out"?: 2300, "date"?: "2026-12-17" }
 * The token (shown in the Fitness tab) is "<userId>.<secret>".
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const token = typeof body?.token === "string" ? body.token : request.headers.get("x-ingest-token") ?? "";
  const userId = token.split(".")[0];
  if (!body || !/^[0-9a-f-]{36}$/i.test(userId)) {
    return NextResponse.json({ error: "Invalid token" }, { status: 401 });
  }

  const admin = createAdminClient();
  const data = await loadStore<FitnessData | null>(admin, userId, "fitness", () => null);
  if (!data?.ingestToken || !safeEqual(data.ingestToken, token)) {
    return NextResponse.json({ error: "Invalid token" }, { status: 401 });
  }

  const num = (v: unknown) => {
    const n = typeof v === "string" ? Number(v.replace(",", ".")) : typeof v === "number" ? v : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(body.date) ? body.date.slice(0, 10) : todayLocal();
  const kg = num(body.weight_kg);
  const lbIn = num(body.weight_lb);
  const lb = lbIn ?? (kg ? kg * LB_PER_KG : null);
  const steps = num(body.steps);
  const caloriesOut = num(body.calories_out);

  let next = data;
  if (lb && lb > 60 && lb < 600) {
    next = { ...next, weights: upsertWeight(next.weights, { date, lb: Math.round(lb * 10) / 10, source: "shortcut" }) };
  }
  if (steps || caloriesOut) {
    const daily = (next.daily ?? []).filter((d) => d.date !== date);
    daily.push({ date, ...(steps ? { steps: Math.round(steps) } : {}), ...(caloriesOut ? { caloriesOut: Math.round(caloriesOut) } : {}) });
    next = { ...next, daily: daily.sort((a, b) => a.date.localeCompare(b.date)).slice(-400) };
  }
  if (next === data) return NextResponse.json({ ok: true, saved: false, note: "Nothing to save" });
  await saveStore(admin, userId, "fitness", next);
  return NextResponse.json({ ok: true, saved: true, date, weight_lb: lb ? Math.round(lb * 10) / 10 : undefined });
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
