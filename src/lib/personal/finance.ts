/**
 * Finance: holdings (live-priced), month-by-month net worth snapshots and
 * spending imported from Revolut CSV exports. All values in EUR.
 */

export type HoldingKind = "cash" | "crypto" | "equity" | "gold";
export const KINDS: HoldingKind[] = ["cash", "crypto", "equity", "gold"];
export const KIND_LABELS: Record<HoldingKind, string> = {
  cash: "Cash",
  crypto: "Bitcoin / crypto",
  equity: "Equities",
  gold: "Gold",
};

export interface Holding {
  id: string;
  name: string;
  kind: HoldingKind;
  /** crypto: CoinGecko id or ticker (BTC); equity: ticker (IREN); gold: troy ounces via PAXG. */
  symbol?: string;
  quantity?: number;
  /** Fixed value for cash, or a fallback when there is no live price. */
  value?: number;
  /** Quantity was worked out from a past value; edit it if you know the exact amount. */
  estimatedQty?: boolean;
}

export interface Snapshot {
  month: string; // YYYY-MM
  cash: number;
  crypto: number;
  equities: number;
  gold: number;
  note?: string;
  estimate?: boolean;
  /** The current month, kept up to date from live prices until the month ends. */
  live?: boolean;
}

export interface Txn {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number; // EUR; negative = money out
  currency: string; // original currency
  originalAmount: number;
  type: string; // Revolut type, e.g. CARD_PAYMENT
  category: string;
}

export interface FinanceData {
  currency: "EUR";
  holdings: Holding[];
  snapshots: Snapshot[];
  transactions: Txn[];
  /** One-off jobs that need price history (run on the server, then cleared). */
  pending?: {
    deriveQuantitiesFrom?: { month: string; date: string };
    estimateMonth?: { month: string; from: string; to: string };
  };
}

export const snapshotTotal = (s: Pick<Snapshot, "cash" | "crypto" | "equities" | "gold">) =>
  (s.cash || 0) + (s.crypto || 0) + (s.equities || 0) + (s.gold || 0);

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

const S = (month: string, cash: number, crypto: number, equities: number, gold: number, note?: string): Snapshot => ({
  month,
  cash,
  crypto,
  equities,
  gold,
  ...(note ? { note } : {}),
});

/** Seeded from Conor's spreadsheet (Oct 2024 to Oct 2026). */
export function defaultFinance(): FinanceData {
  return {
    currency: "EUR",
    holdings: [
      { id: "cash", name: "Cash", kind: "cash", value: 6300 },
      { id: "btc", name: "Bitcoin", kind: "crypto", symbol: "BTC", value: 128700, estimatedQty: true },
      { id: "iren", name: "IREN", kind: "equity", symbol: "IREN", value: 9350, estimatedQty: true },
      { id: "gold", name: "Gold", kind: "gold", symbol: "pax-gold", value: 1090, estimatedQty: true },
    ],
    snapshots: [
      S("2024-10", 179740, 16140, 9900, 8000),
      S("2024-11", 137795, 99355, 10269, 8800),
      S("2024-12", 104300, 132500, 5400, 5000),
      S("2025-01", 88250, 159550, 5900, 0),
      S("2025-02", 82550, 121188, 6600, 0),
      S("2025-03", 66470, 132400, 7150, 0),
      S("2025-04", 54000, 144100, 11500, 0),
      S("2025-05", 42900, 163700, 13300, 0),
      S("2025-06", 37400, 168100, 15800, 0),
      S("2025-07", 33700, 187200, 15800, 0),
      S("2025-08", 41300, 182000, 9450, 0),
      S("2025-09", 34750, 202000, 10200, 0),
      S("2025-10", 16400, 212800, 1260, 1300),
      S("2025-11", 8400, 173800, 200, 2000, "1k on PB"),
      S("2025-12", 12400, 156450, 180, 4600, "6k on uni"),
      S("2026-01", 12400, 144000, 180, 3500),
      S("2026-02", 31860, 104600, 0, 1600),
      S("2026-03", 26560, 109200, 0, 2200, "2k car"),
      S("2026-04", 24860, 115600, 0, 3540),
      S("2026-05", 12400, 109500, 10140, 5500, "1k YW"),
      S("2026-06", 15000, 93500, 5000, 1200),
      S("2026-07", 18300, 96400, 1240, 6100),
      S("2026-08", 14000, 125260, 10180, 1425),
      { ...S("2026-09", 10150, 128700, 10400, 1370, "Estimate"), estimate: true },
      S("2026-10", 6300, 128700, 9350, 1090),
    ],
    transactions: [],
    pending: {
      deriveQuantitiesFrom: { month: "2026-10", date: "2026-10-31" },
      estimateMonth: { month: "2026-11", from: "2026-10-31", to: "2026-11-30" },
    },
  };
}

/* ------------------------------ live values ------------------------------ */

export type PriceMap = Record<string, number>; // holding id → EUR price per unit

export function holdingValue(h: Holding, prices: PriceMap): number {
  if (h.kind === "cash") return h.value ?? 0;
  const p = prices[h.id];
  if (p !== undefined && h.quantity !== undefined) return h.quantity * p;
  return h.value ?? 0;
}

export function totalsByKind(holdings: Holding[], prices: PriceMap): Record<HoldingKind, number> {
  const t: Record<HoldingKind, number> = { cash: 0, crypto: 0, equity: 0, gold: 0 };
  for (const h of holdings) t[h.kind] += holdingValue(h, prices);
  return t;
}

/** Fold live totals into the current month's snapshot (creating it if needed). */
export function withLiveSnapshot(
  snapshots: Snapshot[],
  month: string,
  totals: Record<HoldingKind, number>
): Snapshot[] {
  const round = (n: number) => Math.round(n);
  const live: Snapshot = {
    month,
    cash: round(totals.cash),
    crypto: round(totals.crypto),
    equities: round(totals.equity),
    gold: round(totals.gold),
    live: true,
  };
  const existing = snapshots.find((s) => s.month === month);
  if (existing && !existing.live) return snapshots; // typed in by hand: leave it
  const next = snapshots.filter((s) => s.month !== month);
  next.push(existing?.note ? { ...live, note: existing.note } : live);
  // Earlier "live" months are final now.
  return next
    .map((s) => (s.live && s.month < month ? { ...s, live: false } : s))
    .sort((a, b) => a.month.localeCompare(b.month));
}

/** Estimate a month from the previous one using price changes. */
export function estimateSnapshot(
  prev: Snapshot,
  month: string,
  ratios: { crypto: number; equities: number; gold: number }
): Snapshot {
  return {
    month,
    cash: prev.cash,
    crypto: Math.round(prev.crypto * ratios.crypto),
    equities: Math.round(prev.equities * ratios.equities),
    gold: Math.round(prev.gold * ratios.gold),
    note: "Estimate from BTC, IREN and gold price moves",
    estimate: true,
  };
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthLabel(m: string): string {
  const [y, mm] = m.split("-");
  return `${MONTHS[Number(mm) - 1]} ${y.slice(2)}`;
}

/* --------------------------- Revolut CSV import --------------------------- */

/** RFC 4180-ish CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const CATEGORY_RULES: [string, RegExp][] = [
  ["Groceries", /tesco|lidl|aldi|sainsbury|asda|spar|centra|dunnes|supervalu|m&s|marks.?spencer|co-?op|iceland|waitrose|morrisons|carrefour|mercadona|konzum|supermarket/i],
  ["Eating out", /deliveroo|just ?eat|uber ?eats|mcdonald|burger|kfc|subway|starbucks|costa|caffe|cafe|coffee|restaurant|bar |pub|pizza|nando|greggs|bistro|grill|kitchen|taverna/i],
  ["Transport", /uber(?! ?eats)|bolt|translink|taxi|ryanair|aer ?lingus|easyjet|jet2|british airways|train|rail|bus|parking|circle ?k|applegreen|texaco|shell|esso|maxol|fuel|petrol|toll/i],
  ["Subscriptions", /netflix|spotify|apple\.com|icloud|google|youtube|amazon prime|disney|openai|anthropic|claude|chatgpt|microsoft|adobe|patreon|now tv|sky /i],
  ["Shopping", /amazon|ebay|zara|h&m|primark|ikea|argos|currys|boots|asos|shein|temu|aliexpress|decathlon|jd sports|tk ?maxx/i],
  ["Bills & utilities", /vodafone|three|eir|o2|ee |bt |virgin media|electric|power ?ni|sse|energia|gas|water|insurance|council|rent/i],
  ["Health & fitness", /gym|puregym|fitness|pharmacy|chemist|doctor|dentist|physio|myprotein/i],
  ["Travel", /airbnb|booking\.com|hotel|hostel|expedia|marina|yacht/i],
  ["Cash", /atm|cash withdrawal/i],
];

const NOT_SPENDING_TYPES = /^(TOPUP|EXCHANGE|TRANSFER|CARD_REFUND|REFUND|REWARD|INTEREST|CASHBACK)$/i;

export function categorise(description: string, type: string): string {
  if (/^ATM$/i.test(type)) return "Cash";
  if (/^TOPUP$/i.test(type)) return "Top-ups";
  if (/^EXCHANGE$/i.test(type)) return "Currency exchange";
  if (/^TRANSFER$/i.test(type)) return "Transfers";
  if (/REFUND/i.test(type)) return "Refunds";
  for (const [cat, re] of CATEGORY_RULES) if (re.test(description)) return cat;
  return "Other";
}

/** Categories that are money moving, not money spent. */
export const NON_SPEND_CATEGORIES = new Set(["Top-ups", "Currency exchange", "Transfers", "Refunds"]);

export interface ParsedRevolut {
  rows: Omit<Txn, "amount" | "id">[];
  skipped: number;
}

/** Parse a Revolut account statement CSV (completed transactions only). */
export function parseRevolutCsv(text: string): ParsedRevolut {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("That file is empty.");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  // First matching name wins, in the order given (not the order of the columns).
  const col = (...names: string[]) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const iType = col("type");
  const iDate = col("completed date", "started date", "date");
  const iStart = col("started date");
  const iDesc = col("description");
  const iAmount = col("amount");
  const iFee = col("fee");
  const iCur = col("currency");
  const iState = col("state");
  if (iDate < 0 || iDesc < 0 || iAmount < 0) {
    throw new Error("That doesn't look like a Revolut statement CSV (no Date / Description / Amount columns).");
  }
  let skipped = 0;
  const out: ParsedRevolut["rows"] = [];
  for (const r of rows.slice(1)) {
    const state = iState >= 0 ? r[iState]?.trim().toUpperCase() : "COMPLETED";
    const date = (r[iDate]?.trim() || (iStart >= 0 ? r[iStart]?.trim() : "")).slice(0, 10);
    const amount = Number(r[iAmount]);
    const fee = iFee >= 0 ? Number(r[iFee]) || 0 : 0;
    if (state !== "COMPLETED" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(amount)) {
      skipped++;
      continue;
    }
    const type = iType >= 0 ? r[iType]?.trim() || "" : "";
    const description = r[iDesc]?.trim() || "";
    out.push({
      date,
      description,
      currency: (iCur >= 0 ? r[iCur]?.trim() : "") || "EUR",
      originalAmount: Math.round((amount - fee) * 100) / 100,
      type,
      category: categorise(description, type),
    });
  }
  return { rows: out, skipped };
}

export function txnKey(t: Pick<Txn, "date" | "description" | "originalAmount" | "currency">): string {
  return `${t.date}|${t.description}|${t.originalAmount}|${t.currency}`;
}

/** Merge imported transactions, skipping ones already imported. */
export function mergeTxns(existing: Txn[], incoming: Txn[]): { all: Txn[]; added: number } {
  const seen = new Set(existing.map(txnKey));
  const fresh = incoming.filter((t) => !seen.has(txnKey(t)) && (seen.add(txnKey(t)), true));
  return {
    all: [...existing, ...fresh].sort((a, b) => b.date.localeCompare(a.date)),
    added: fresh.length,
  };
}

/** Spending (positive EUR) per month per category, ignoring money moves. */
export function spendingByMonth(txns: Txn[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const t of txns) {
    if (NON_SPEND_CATEGORIES.has(t.category) || NOT_SPENDING_TYPES.test(t.type)) continue;
    if (t.amount >= 0) continue;
    const m = t.date.slice(0, 7);
    const cats = out.get(m) ?? new Map<string, number>();
    cats.set(t.category, (cats.get(t.category) ?? 0) - t.amount);
    out.set(m, cats);
  }
  return out;
}
