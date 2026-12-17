import type { SupabaseClient } from "@supabase/supabase-js";
import { todayLocal } from "../today";
import { defaultFinance, snapshotTotal, totalsByKind, type FinanceData, type PriceMap } from "./finance";
import { defaultFitness, latestWeight, migrateFitness, type FitnessData } from "./fitness";
import { livePrices } from "./prices";
import { loadStore, saveStore } from "./store";
import { defaultTodo, type TodoData } from "./todo";
import { defaultVision, migrateVision, type Metric, type VisionData } from "./vision";

export type MetricValues = Partial<Record<Metric, number>>;

export interface Everything {
  today: string;
  todo: TodoData;
  finance: FinanceData;
  fitness: FitnessData;
  vision: VisionData;
  prices: PriceMap;
  metrics: MetricValues;
  netWorth: number;
  pricesLive: boolean;
}

/** Live prices, but never hold the page up for long. */
async function quickPrices(finance: FinanceData, ms: number): Promise<PriceMap | null> {
  return Promise.race([
    livePrices(finance.holdings).catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), ms)),
  ]);
}

/** Everything the Home and Vision pages need, with the live numbers goals track. */
export async function loadEverything(
  supabase: SupabaseClient,
  userId: string,
  opts: { live?: boolean } = {}
): Promise<Everything> {
  const today = todayLocal();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [todo, finance, storedFitness, storedVision, appsMonth, appsAll, interviews] = await Promise.all([
    loadStore<TodoData>(supabase, userId, "todo", defaultTodo),
    loadStore<FinanceData>(supabase, userId, "finance", defaultFinance),
    loadStore<FitnessData>(supabase, userId, "fitness", () => defaultFitness(today)),
    loadStore<VisionData>(supabase, userId, "vision", defaultVision),
    supabase.from("applications").select("id", { count: "exact", head: true }).gte("date_submitted", monthStart),
    supabase.from("applications").select("id", { count: "exact", head: true }).neq("status", "draft"),
    supabase.from("interviews").select("id", { count: "exact", head: true }),
  ]);

  // One-off data fixes (saved once, then skipped).
  const fit = migrateFitness(storedFitness);
  const vis = migrateVision(storedVision);
  const fitness = fit.data;
  const vision = vis.data;
  await Promise.all([
    fit.changed ? saveStore(supabase, userId, "fitness", fitness).catch(() => {}) : null,
    vis.changed ? saveStore(supabase, userId, "vision", vision).catch(() => {}) : null,
  ]);

  const prices = (opts.live ? await quickPrices(finance, 3500) : null) ?? {};
  const pricesLive = Object.keys(prices).length > 0;
  const totals = totalsByKind(finance.holdings, prices);
  const lastSnap = finance.snapshots.at(-1);
  const netWorth = pricesLive ? totals.cash + totals.crypto + totals.equity + totals.gold : lastSnap ? snapshotTotal(lastSnap) : 0;
  const btc = finance.holdings.filter((h) => h.kind === "crypto").reduce((n, h) => n + (pricesLive ? (h.quantity ?? 0) * (prices[h.id] ?? 0) || (h.value ?? 0) : h.value ?? 0), 0);

  return {
    today,
    todo,
    finance,
    fitness,
    vision,
    prices,
    pricesLive,
    netWorth,
    metrics: {
      net_worth: Math.round(netWorth),
      btc_value: Math.round(btc),
      weight_lb: latestWeight(fitness.weights)?.lb ?? fitness.profile.startLb,
      applications_month: appsMonth.count ?? 0,
      applied_total: appsAll.count ?? 0,
      interviews_total: interviews.count ?? 0,
    },
  };
}

export const eur = (n: number, digits = 0) =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: digits }).format(n);
