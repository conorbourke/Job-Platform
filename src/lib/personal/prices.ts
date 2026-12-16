import type { FinanceData, Holding, PriceMap } from "./finance";
import { estimateSnapshot } from "./finance";

/**
 * Live and historical prices in EUR, from free keyless sources:
 *  - Crypto and gold: CoinGecko (gold via PAX Gold, 1 token = 1 troy ounce).
 *  - Equities: Yahoo Finance chart API, converted to EUR with Yahoo FX.
 * Every call is best-effort: a failed source just leaves that price out.
 */

const TIMEOUT = 8000;
const CRYPTO_IDS: Record<string, string> = {
  btc: "bitcoin",
  bitcoin: "bitcoin",
  eth: "ethereum",
  sol: "solana",
  xrp: "ripple",
  ada: "cardano",
  doge: "dogecoin",
};

const YAHOO_CRYPTO: Record<string, string> = {
  bitcoin: "BTC",
  ethereum: "ETH",
  solana: "SOL",
  ripple: "XRP",
  cardano: "ADA",
  dogecoin: "DOGE",
};

/** Backup Yahoo symbol for crypto/gold when CoinGecko is unavailable. */
export function yahooBackup(h: Holding): string | null {
  if (h.kind === "gold") return "GC=F"; // gold futures, USD per troy ounce
  const id = coingeckoId(h);
  const t = id ? YAHOO_CRYPTO[id] ?? h.symbol?.toUpperCase() : null;
  return t ? `${t}-EUR` : null;
}

export function coingeckoId(h: Holding): string | null {
  if (h.kind === "gold") return "pax-gold";
  if (h.kind !== "crypto" || !h.symbol) return null;
  const s = h.symbol.trim().toLowerCase();
  return CRYPTO_IDS[s] ?? s;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (personal dashboard)" },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

/** Latest price (and its currency) for a Yahoo symbol, e.g. IREN or USDEUR=X. */
async function yahooQuote(symbol: string): Promise<{ price: number; currency: string } | null> {
  try {
    const j = (await getJson(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`
    )) as { chart?: { result?: { meta?: { regularMarketPrice?: number; currency?: string } }[] } };
    const meta = j.chart?.result?.[0]?.meta;
    return meta?.regularMarketPrice ? { price: meta.regularMarketPrice, currency: meta.currency ?? "USD" } : null;
  } catch {
    return null;
  }
}

/** Close price on (or just before) a date for a Yahoo symbol. */
async function yahooClose(symbol: string, date: string): Promise<{ price: number; currency: string } | null> {
  try {
    const end = Math.floor(new Date(`${date}T23:59:59Z`).getTime() / 1000);
    const start = end - 10 * 86400;
    const j = (await getJson(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${start}&period2=${end}&interval=1d`
    )) as {
      chart?: { result?: { meta?: { currency?: string }; indicators?: { quote?: { close?: (number | null)[] }[] } }[] };
    };
    const r = j.chart?.result?.[0];
    const closes = (r?.indicators?.quote?.[0]?.close ?? []).filter((c): c is number => typeof c === "number");
    const last = closes.at(-1);
    return last ? { price: last, currency: r?.meta?.currency ?? "USD" } : null;
  } catch {
    return null;
  }
}

async function toEur(amount: number, currency: string, date?: string): Promise<number | null> {
  if (currency.toUpperCase() === "EUR") return amount;
  const pair = `${currency.toUpperCase()}EUR=X`;
  const fx = date ? await yahooClose(pair, date) : await yahooQuote(pair);
  return fx ? amount * fx.price : null;
}

/** How many EUR one unit of `currency` buys today (null if unknown). */
export async function fxRateToEur(currency: string): Promise<number | null> {
  return toEur(1, currency);
}

/** Current EUR price per unit for every priced holding. */
export async function livePrices(holdings: Holding[]): Promise<PriceMap> {
  const prices: PriceMap = {};
  const ids = [...new Set(holdings.map(coingeckoId).filter((x): x is string => !!x))];
  const jobs: Promise<void>[] = [];
  if (ids.length) {
    jobs.push(
      (async () => {
        try {
          const j = (await getJson(
            `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(",")}&vs_currencies=eur`
          )) as Record<string, { eur?: number }>;
          for (const h of holdings) {
            const id = coingeckoId(h);
            if (id && j[id]?.eur) prices[h.id] = j[id].eur!;
          }
        } catch {
          // leave crypto/gold unpriced this time
        }
      })()
    );
  }
  for (const h of holdings.filter((x) => x.kind === "equity" && x.symbol)) {
    jobs.push(
      (async () => {
        const q = await yahooQuote(h.symbol!.trim().toUpperCase());
        const eur = q ? await toEur(q.price, q.currency) : null;
        if (eur) prices[h.id] = eur;
      })()
    );
  }
  await Promise.all(jobs);

  // Backup source for anything CoinGecko didn't price.
  await Promise.all(
    holdings
      .filter((h) => (h.kind === "crypto" || h.kind === "gold") && prices[h.id] === undefined)
      .map(async (h) => {
        const sym = yahooBackup(h);
        const q = sym ? await yahooQuote(sym) : null;
        const eur = q ? await toEur(q.price, q.currency) : null;
        if (eur) prices[h.id] = eur;
      })
  );
  return prices;
}

/** EUR price per unit of a holding on a past date (CoinGecko keeps 365 days free). */
export async function historicPrice(h: Holding, date: string): Promise<number | null> {
  const cg = coingeckoId(h);
  if (cg) {
    try {
      const [y, m, d] = date.split("-");
      const j = (await getJson(
        `https://api.coingecko.com/api/v3/coins/${cg}/history?date=${d}-${m}-${y}&localization=false`
      )) as { market_data?: { current_price?: { eur?: number } } };
      if (j.market_data?.current_price?.eur) return j.market_data.current_price.eur;
    } catch {
      // fall through to the backup source
    }
    const sym = yahooBackup(h);
    const c = sym ? await yahooClose(sym, date) : null;
    return c ? await toEur(c.price, c.currency, date) : null;
  }
  if (h.kind === "equity" && h.symbol) {
    const c = await yahooClose(h.symbol.trim().toUpperCase(), date);
    return c ? await toEur(c.price, c.currency, date) : null;
  }
  return null;
}

/**
 * Run the one-off jobs from the seed: work out holding quantities from a
 * month's values, and estimate a missing month from price moves. Returns the
 * updated data and whether anything changed. Jobs that fail stay pending.
 */
export async function resolvePending(data: FinanceData): Promise<{ data: FinanceData; changed: boolean }> {
  const pending = data.pending;
  if (!pending) return { data, changed: false };
  const next: FinanceData = { ...data, holdings: [...data.holdings], snapshots: [...data.snapshots], pending: { ...pending } };
  let changed = false;

  if (pending.deriveQuantitiesFrom) {
    const { date } = pending.deriveQuantitiesFrom;
    let allDone = true;
    next.holdings = await Promise.all(
      next.holdings.map(async (h) => {
        if (h.kind === "cash" || h.quantity !== undefined || !h.value) return h;
        const p = await historicPrice(h, date);
        if (!p) {
          allDone = false;
          return h;
        }
        changed = true;
        const decimals = h.kind === "equity" ? 2 : 6;
        return { ...h, quantity: Number((h.value / p).toFixed(decimals)), estimatedQty: true };
      })
    );
    if (allDone) {
      delete next.pending!.deriveQuantitiesFrom;
      changed = true;
    }
  }

  if (pending.estimateMonth) {
    const { month, from, to } = pending.estimateMonth;
    const prev = next.snapshots.filter((s) => s.month < month).at(-1);
    const already = next.snapshots.some((s) => s.month === month);
    if (!prev || already) {
      delete next.pending!.estimateMonth;
      changed = true;
    } else {
      const ratio = async (kind: Holding["kind"]) => {
        const h = next.holdings.find((x) => x.kind === kind && (x.symbol || kind === "gold"));
        if (!h) return 1;
        const [a, b] = await Promise.all([historicPrice(h, from), historicPrice(h, to)]);
        return a && b ? b / a : null;
      };
      const [crypto, equities, gold] = await Promise.all([ratio("crypto"), ratio("equity"), ratio("gold")]);
      if (crypto && equities && gold) {
        next.snapshots = [...next.snapshots, estimateSnapshot(prev, month, { crypto, equities, gold })].sort((x, y) =>
          x.month.localeCompare(y.month)
        );
        delete next.pending!.estimateMonth;
        changed = true;
      }
    }
  }

  if (next.pending && !next.pending.deriveQuantitiesFrom && !next.pending.estimateMonth) delete next.pending;
  return { data: next, changed };
}
