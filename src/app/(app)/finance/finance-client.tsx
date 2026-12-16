"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SaveBadge, useStore } from "@/components/use-store";
import {
  holdingValue,
  KIND_LABELS,
  KINDS,
  mergeTxns,
  monthLabel,
  newId,
  NON_SPEND_CATEGORIES,
  parseRevolutCsv,
  snapshotTotal,
  spendingByMonth,
  totalsByKind,
  withLiveSnapshot,
  type FinanceData,
  type Holding,
  type HoldingKind,
  type PriceMap,
  type Snapshot,
  type Txn,
} from "@/lib/personal/finance";

const eur = (n: number, digits = 0) =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: digits }).format(n);

const SERIES: { key: "cash" | "crypto" | "equities" | "gold"; label: string; colour: string }[] = [
  { key: "cash", label: "Cash", colour: "#64748b" },
  { key: "crypto", label: "Bitcoin", colour: "#f97316" },
  { key: "equities", label: "Equities", colour: "#3b82f6" },
  { key: "gold", label: "Gold", colour: "#a16207" },
];

export function FinanceClient({ initial, month }: { initial: FinanceData; month: string }) {
  const { value, update, state } = useStore<FinanceData>("finance", initial);
  const [prices, setPrices] = useState<PriceMap>({});
  const [pricedAt, setPricedAt] = useState<string | null>(null);
  const [loadingPrices, setLoadingPrices] = useState(false);
  const holdingsRef = useRef(value.holdings);
  holdingsRef.current = value.holdings;

  const refresh = useCallback(async () => {
    setLoadingPrices(true);
    const res = await fetch("/api/finance/prices", { cache: "no-store" }).catch(() => null);
    const json = res?.ok ? await res.json().catch(() => null) : null;
    setLoadingPrices(false);
    if (!json?.prices) return;
    setPrices(json.prices);
    setPricedAt(json.at);
    // Keep this month's row in the history up to date with live values,
    // but only when every priced holding actually got a live price.
    const priced = holdingsRef.current.filter((h) => h.kind !== "cash" && h.quantity !== undefined);
    if (!priced.length || !priced.every((h) => json.prices[h.id])) return;
    const totals = totalsByKind(holdingsRef.current, json.prices);
    update((d) => {
      const next = withLiveSnapshot(d.snapshots, month, totals);
      return JSON.stringify(next) === JSON.stringify(d.snapshots) ? d : { ...d, snapshots: next };
    });
  }, [month, update]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => document.visibilityState === "visible" && void refresh(), 60_000);
    return () => clearInterval(t);
  }, [refresh]);

  const totals = totalsByKind(value.holdings, prices);
  const net = totals.cash + totals.crypto + totals.equity + totals.gold;
  const prev = value.snapshots.filter((s) => s.month < month).at(-1);
  const change = prev ? net - snapshotTotal(prev) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Finance</h1>
          <p className="mt-1 text-sm text-neutral-500">Holdings at live prices, month-by-month history and spending. All in euro.</p>
        </div>
        <SaveBadge state={state} />
      </div>

      {/* Net worth */}
      <section className="card flex flex-wrap items-end justify-between gap-4 p-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Net worth</p>
          <p className="text-3xl font-semibold">{eur(net)}</p>
          {change !== null && prev && (
            <p className={`mt-1 text-sm ${change >= 0 ? "text-green-700" : "text-red-600"}`}>
              {change >= 0 ? "▲" : "▼"} {eur(Math.abs(change))} ({((change / Math.max(1, snapshotTotal(prev))) * 100).toFixed(1)}%) since end of{" "}
              {monthLabel(prev.month)}
            </p>
          )}
        </div>
        <div className="min-w-[14rem] flex-1 sm:max-w-md">
          <div className="flex h-3 overflow-hidden rounded-full bg-neutral-100">
            {KINDS.map((k) => (
              <div
                key={k}
                style={{ width: `${net ? (totals[k] / net) * 100 : 0}%`, background: SERIES.find((s) => (s.key === "equities" ? "equity" : s.key) === k)?.colour }}
                title={`${KIND_LABELS[k]}: ${eur(totals[k])}`}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
            {KINDS.map((k) => (
              <span key={k}>
                {KIND_LABELS[k]} <strong>{eur(totals[k])}</strong>
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs text-neutral-400">
            {loadingPrices ? "Updating prices…" : pricedAt ? `Prices updated ${new Date(pricedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}, refreshes every minute` : "Live prices unavailable right now; showing saved values"}{" "}
            <button onClick={() => void refresh()} className="text-accent-600 hover:underline">
              Refresh
            </button>
          </p>
        </div>
      </section>

      <Holdings holdings={value.holdings} prices={prices} update={update} />
      <History snapshots={value.snapshots} month={month} update={update} />
      <Spending txns={value.transactions} update={update} />
    </div>
  );
}

type Update = (fn: (d: FinanceData) => FinanceData) => void;

/* -------------------------------- holdings -------------------------------- */

function Holdings({ holdings, prices, update }: { holdings: Holding[]; prices: PriceMap; update: Update }) {
  const [adding, setAdding] = useState(false);

  function setHolding(id: string, patch: Partial<Holding>) {
    update((d) => ({ ...d, holdings: d.holdings.map((h) => (h.id === id ? { ...h, ...patch } : h)) }));
  }

  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Holdings</h2>
        <button onClick={() => setAdding((v) => !v)} className="btn-secondary text-sm">
          {adding ? "Cancel" : "+ Add holding"}
        </button>
      </div>
      {adding && (
        <AddHolding
          onAdd={(h) => {
            update((d) => ({ ...d, holdings: [...d.holdings, h] }));
            setAdding(false);
          }}
        />
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-left text-xs uppercase tracking-wide text-neutral-500">
              <th className="py-2 pr-3">Holding</th>
              <th className="py-2 pr-3">Quantity</th>
              <th className="py-2 pr-3 text-right">Price</th>
              <th className="py-2 pr-3 text-right">Value</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {holdings.map((h) => {
              const price = prices[h.id];
              return (
                <tr key={h.id} className="border-b border-neutral-100">
                  <td className="py-2 pr-3">
                    <p className="font-medium">{h.name}</p>
                    <p className="text-xs text-neutral-400">
                      {KIND_LABELS[h.kind]}
                      {h.symbol && h.kind !== "gold" ? ` · ${h.symbol.toUpperCase()}` : h.kind === "gold" ? " · troy oz" : ""}
                    </p>
                  </td>
                  <td className="py-2 pr-3">
                    {h.kind === "cash" ? (
                      <NumberCell value={h.value ?? 0} onChange={(v) => setHolding(h.id, { value: v })} prefix="€" />
                    ) : (
                      <div className="flex items-center gap-1">
                        <NumberCell value={h.quantity ?? 0} onChange={(v) => setHolding(h.id, { quantity: v, estimatedQty: false })} />
                        {h.estimatedQty && (
                          <span className="text-[10px] text-amber-700" title="Worked out from your October value. Type your exact amount.">
                            est.
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right text-neutral-600">{h.kind === "cash" ? "–" : price ? eur(price, price < 100 ? 2 : 0) : "…"}</td>
                  <td className="py-2 pr-3 text-right font-medium">{eur(holdingValue(h, prices))}</td>
                  <td className="py-2 text-right">
                    <button
                      onClick={() => update((d) => ({ ...d, holdings: d.holdings.filter((x) => x.id !== h.id) }))}
                      className="text-xs text-neutral-300 hover:text-red-600"
                      aria-label={`Remove ${h.name}`}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-neutral-400">
        Bitcoin and gold from CoinGecko (gold via PAX Gold, per troy ounce), shares from Yahoo Finance, converted to euro. Click a number to change it.
      </p>
    </section>
  );
}

function NumberCell({ value, onChange, prefix }: { value: number; onChange: (v: number) => void; prefix?: string }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(String(value));
  if (!editing) {
    return (
      <button onClick={() => { setText(String(value)); setEditing(true); }} className="rounded px-1 text-left hover:bg-neutral-100">
        {prefix}
        {value.toLocaleString("en-IE", { maximumFractionDigits: 6 })}
      </button>
    );
  }
  const commit = () => {
    const n = Number(text.replace(/[,€\s]/g, ""));
    if (Number.isFinite(n) && n >= 0) onChange(n);
    setEditing(false);
  };
  return (
    <input
      autoFocus
      className="input w-32 py-1"
      inputMode="decimal"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setEditing(false);
      }}
    />
  );
}

function AddHolding({ onAdd }: { onAdd: (h: Holding) => void }) {
  const [kind, setKind] = useState<HoldingKind>("equity");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [amount, setAmount] = useState("");
  return (
    <form
      className="mb-4 grid gap-2 rounded-lg bg-neutral-50 p-3 sm:grid-cols-5"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(amount.replace(/[,€\s]/g, ""));
        if (!Number.isFinite(n) || n < 0) return;
        const label = name.trim() || symbol.trim().toUpperCase() || KIND_LABELS[kind];
        onAdd(
          kind === "cash"
            ? { id: newId(), name: label, kind, value: n }
            : { id: newId(), name: label, kind, symbol: kind === "gold" ? "pax-gold" : symbol.trim(), quantity: n }
        );
      }}
    >
      <select className="input" value={kind} onChange={(e) => setKind(e.target.value as HoldingKind)}>
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_LABELS[k]}
          </option>
        ))}
      </select>
      <input className="input" placeholder="Name (e.g. Revolut)" value={name} onChange={(e) => setName(e.target.value)} />
      {kind === "equity" || kind === "crypto" ? (
        <input className="input" placeholder={kind === "equity" ? "Ticker, e.g. IREN" : "Coin, e.g. BTC"} value={symbol} onChange={(e) => setSymbol(e.target.value)} required />
      ) : (
        <span className="hidden sm:block" />
      )}
      <input
        className="input"
        inputMode="decimal"
        placeholder={kind === "cash" ? "Amount €" : kind === "gold" ? "Troy ounces" : "Quantity"}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        required
      />
      <button type="submit" className="btn-primary">
        Add
      </button>
    </form>
  );
}

/* --------------------------------- history --------------------------------- */

function History({ snapshots, month, update }: { snapshots: Snapshot[]; month: string; update: Update }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [range, setRange] = useState<"12" | "24" | "all">("24");
  const shown = range === "all" ? snapshots : snapshots.slice(-Number(range));

  function save(s: Snapshot) {
    update((d) => ({
      ...d,
      snapshots: [...d.snapshots.filter((x) => x.month !== s.month), { ...s, live: false }].sort((a, b) => a.month.localeCompare(b.month)),
    }));
    setEditing(null);
  }

  function addMonth() {
    const last = snapshots.at(-1);
    const [y, m] = (last?.month ?? month).split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    if (snapshots.some((s) => s.month === next)) return;
    update((d) => ({
      ...d,
      snapshots: [...d.snapshots, { month: next, cash: 0, crypto: 0, equities: 0, gold: 0 }].sort((a, b) => a.month.localeCompare(b.month)),
    }));
    setEditing(next);
  }

  const rows = [...snapshots].reverse();
  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Month by month</h2>
        <div className="flex gap-1">
          {(["12", "24", "all"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`rounded-full px-3 py-1 text-xs font-medium ${range === r ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-600"}`}
            >
              {r === "all" ? "All" : `${r} months`}
            </button>
          ))}
        </div>
      </div>
      <StackedChart snapshots={shown} />
      <div className="mt-2 flex flex-wrap gap-3 text-xs text-neutral-500">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.colour }} /> {s.label}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="inline-block h-0.5 w-4 bg-neutral-900" /> Total
        </span>
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-left text-xs uppercase tracking-wide text-neutral-500">
              <th className="py-2 pr-3">Month</th>
              <th className="py-2 pr-3 text-right">Cash</th>
              <th className="py-2 pr-3 text-right">Bitcoin</th>
              <th className="py-2 pr-3 text-right">Equities</th>
              <th className="py-2 pr-3 text-right">Gold</th>
              <th className="py-2 pr-3 text-right">Total</th>
              <th className="py-2 pr-3 text-right">Change</th>
              <th className="py-2">Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => {
              const before = rows[i + 1];
              const total = snapshotTotal(s);
              const diff = before ? total - snapshotTotal(before) : null;
              if (editing === s.month) return <EditRow key={s.month} s={s} onSave={save} onCancel={() => setEditing(null)} />;
              return (
                <tr key={s.month} onClick={() => setEditing(s.month)} className="cursor-pointer border-b border-neutral-100 hover:bg-neutral-50">
                  <td className="whitespace-nowrap py-2 pr-3 font-medium">
                    {monthLabel(s.month)}
                    {s.live && <span className="ml-1 rounded bg-green-100 px-1 text-[10px] text-green-800">live</span>}
                    {s.estimate && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">est.</span>}
                  </td>
                  <td className="py-2 pr-3 text-right">{eur(s.cash)}</td>
                  <td className="py-2 pr-3 text-right">{eur(s.crypto)}</td>
                  <td className="py-2 pr-3 text-right">{eur(s.equities)}</td>
                  <td className="py-2 pr-3 text-right">{eur(s.gold)}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{eur(total)}</td>
                  <td className={`whitespace-nowrap py-2 pr-3 text-right ${diff === null ? "" : diff >= 0 ? "text-green-700" : "text-red-600"}`}>
                    {diff === null ? "–" : `${diff >= 0 ? "+" : "−"}${eur(Math.abs(diff))} (${((diff / Math.max(1, snapshotTotal(before!))) * 100).toFixed(1)}%)`}
                  </td>
                  <td className="py-2 text-xs text-neutral-500">{s.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center justify-between">
        <p className="text-xs text-neutral-400">This month updates itself from live prices. Click any month to correct it.</p>
        <button onClick={addMonth} className="btn-secondary text-sm">
          + Add month
        </button>
      </div>
    </section>
  );
}

function EditRow({ s, onSave, onCancel }: { s: Snapshot; onSave: (s: Snapshot) => void; onCancel: () => void }) {
  const [v, setV] = useState(s);
  const num = (k: "cash" | "crypto" | "equities" | "gold") => (
    <td className="py-1 pr-2">
      <input
        className="input py-1 text-right"
        inputMode="decimal"
        value={v[k]}
        onChange={(e) => setV({ ...v, [k]: Number(e.target.value.replace(/[,€\s]/g, "")) || 0 })}
      />
    </td>
  );
  return (
    <tr className="border-b border-neutral-100 bg-accent-50">
      <td className="py-1 pr-2 font-medium">{monthLabel(s.month)}</td>
      {num("cash")}
      {num("crypto")}
      {num("equities")}
      {num("gold")}
      <td className="py-1 pr-2 text-right font-semibold">{eur(snapshotTotal(v))}</td>
      <td className="py-1 pr-2" />
      <td className="py-1">
        <div className="flex gap-1">
          <input className="input py-1 text-xs" placeholder="Note" value={v.note ?? ""} onChange={(e) => setV({ ...v, note: e.target.value || undefined, estimate: false })} />
          <button onClick={() => onSave(v)} className="btn-primary px-2 py-1 text-xs">
            Save
          </button>
          <button onClick={onCancel} className="btn-ghost px-2 py-1 text-xs">
            ×
          </button>
        </div>
      </td>
    </tr>
  );
}

function StackedChart({ snapshots }: { snapshots: Snapshot[] }) {
  if (!snapshots.length) return null;
  const W = 760;
  const H = 240;
  const pad = { l: 52, r: 8, t: 10, b: 26 };
  const max = Math.max(...snapshots.map(snapshotTotal), 1);
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const bw = (W - pad.l - pad.r) / snapshots.length;
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const line = snapshots
    .map((s, i) => `${i ? "L" : "M"}${(pad.l + bw * (i + 0.5)).toFixed(1)},${y(snapshotTotal(s)).toFixed(1)}`)
    .join(" ");
  const labelEvery = Math.ceil(snapshots.length / 12);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Net worth by month">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="stroke-neutral-100" />
          <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="fill-neutral-400 text-[10px]">
            €{t >= 1000 ? `${Math.round(t / 1000)}k` : t}
          </text>
        </g>
      ))}
      {snapshots.map((s, i) => {
        let acc = 0;
        return (
          <g key={s.month}>
            {SERIES.map((ser) => {
              const v = s[ser.key] || 0;
              const y0 = y(acc);
              acc += v;
              const y1 = y(acc);
              return (
                <rect key={ser.key} x={pad.l + bw * i + bw * 0.15} width={bw * 0.7} y={y1} height={Math.max(0, y0 - y1)} fill={ser.colour} opacity={s.estimate ? 0.55 : 1}>
                  <title>{`${monthLabel(s.month)} · ${ser.label}: ${eur(v)}`}</title>
                </rect>
              );
            })}
            {i % labelEvery === 0 && (
              <text x={pad.l + bw * (i + 0.5)} y={H - 8} textAnchor="middle" className="fill-neutral-400 text-[10px]">
                {monthLabel(s.month)}
              </text>
            )}
          </g>
        );
      })}
      <path d={line} fill="none" strokeWidth={2} className="stroke-neutral-900" />
    </svg>
  );
}

function niceStep(raw: number) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/* --------------------------------- spending --------------------------------- */

const CATEGORY_LIST = [
  "Groceries",
  "Eating out",
  "Transport",
  "Subscriptions",
  "Shopping",
  "Bills & utilities",
  "Health & fitness",
  "Travel",
  "Cash",
  "Other",
  "Transfers",
  "Top-ups",
  "Currency exchange",
  "Refunds",
];

function Spending({ txns, update }: { txns: Txn[]; update: Update }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const byMonth = useMemo(() => spendingByMonth(txns), [txns]);
  const months = [...byMonth.keys()].sort().reverse();
  const [sel, setSel] = useState<string | null>(null);
  const current = sel ?? months[0] ?? null;
  const idx = current ? months.indexOf(current) : -1;
  const prevMonth = idx >= 0 ? months[idx + 1] : undefined;

  async function importFile(file: File) {
    setBusy(true);
    setMsg(null);
    try {
      const parsed = parseRevolutCsv(await file.text());
      const currencies = [...new Set(parsed.rows.map((r) => r.currency.toUpperCase()))].filter((c) => c !== "EUR");
      let rates: Record<string, number> = { EUR: 1 };
      if (currencies.length) {
        const res = await fetch(`/api/finance/fx?c=${currencies.join(",")}`).catch(() => null);
        rates = { ...rates, ...((await res?.json().catch(() => null))?.rates ?? {}) };
      }
      const missing = currencies.filter((c) => !rates[c]);
      const incoming: Txn[] = parsed.rows
        .filter((r) => rates[r.currency.toUpperCase()])
        .map((r) => ({ ...r, id: newId(), amount: Math.round(r.originalAmount * rates[r.currency.toUpperCase()] * 100) / 100 }));
      const added = mergeTxns(txns, incoming).added;
      update((d) => ({ ...d, transactions: mergeTxns(d.transactions, incoming).all }));
      setMsg(
        `Imported ${added} new transaction${added === 1 ? "" : "s"}${parsed.skipped ? `, skipped ${parsed.skipped} pending/declined` : ""}${
          missing.length ? `. Couldn't convert ${missing.join(", ")}` : ""
        }.`
      );
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Couldn't read that file.");
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  }

  const cats = current ? [...(byMonth.get(current) ?? new Map()).entries()].sort((a, b) => b[1] - a[1]) : [];
  const total = cats.reduce((n, [, v]) => n + v, 0);
  const prevCats = prevMonth ? byMonth.get(prevMonth) : undefined;
  const prevTotal = prevCats ? [...prevCats.values()].reduce((n, v) => n + v, 0) : null;
  const monthTxns = current ? txns.filter((t) => t.date.startsWith(current)) : [];

  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Spending</h2>
        <div className="flex items-center gap-2">
          <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
          <button onClick={() => input.current?.click()} disabled={busy} className="btn-primary text-sm">
            {busy ? "Importing…" : "Import Revolut CSV"}
          </button>
        </div>
      </div>
      {msg && <p className="mb-3 rounded-lg bg-neutral-50 p-2 text-sm text-neutral-700">{msg}</p>}

      {months.length === 0 ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void importFile(f);
          }}
          className="rounded-xl border-2 border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500"
        >
          <p className="font-medium text-neutral-700">Drop a Revolut statement here</p>
          <p className="mt-1">
            In the Revolut app: tap your account → ⋯ → Statement → Excel (CSV) → pick the dates → Share/Save. Import as often as you like;
            duplicates are skipped.
          </p>
        </div>
      ) : (
        <>
          <div className="mb-4 flex gap-1 overflow-x-auto">
            {months.slice(0, 12).map((m) => (
              <button
                key={m}
                onClick={() => setSel(m)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${m === current ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-600"}`}
              >
                {monthLabel(m)}
              </button>
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <p className="text-2xl font-semibold">{eur(total)}</p>
              {prevTotal !== null && prevMonth && (
                <p className={`text-sm ${total <= prevTotal ? "text-green-700" : "text-red-600"}`}>
                  {total <= prevTotal ? "▼" : "▲"} {eur(Math.abs(total - prevTotal))} vs {monthLabel(prevMonth)} ({eur(prevTotal)})
                </p>
              )}
              <ul className="mt-4 space-y-2 text-sm">
                {cats.map(([cat, v]) => {
                  const before = prevCats?.get(cat) ?? 0;
                  return (
                    <li key={cat}>
                      <div className="flex justify-between gap-2">
                        <span>{cat}</span>
                        <span className="text-neutral-600">
                          {eur(v)}
                          {prevCats && (
                            <span className={`ml-2 text-xs ${v <= before ? "text-green-700" : "text-red-600"}`}>
                              {v <= before ? "−" : "+"}
                              {eur(Math.abs(v - before))}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-neutral-100">
                        <div className="h-1.5 rounded-full bg-accent-600" style={{ width: `${total ? (v / total) * 100 : 0}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-xs text-neutral-400">Transfers, top-ups, exchanges and refunds aren&apos;t counted as spending.</p>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-neutral-600">Transactions</p>
              <ul className="max-h-80 divide-y divide-neutral-100 overflow-y-auto text-sm">
                {monthTxns.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 py-1.5">
                    <span className="w-12 shrink-0 text-xs text-neutral-400">{t.date.slice(8)}/{t.date.slice(5, 7)}</span>
                    <span className="min-w-0 flex-1 truncate" title={t.description}>
                      {t.description}
                    </span>
                    <select
                      className="rounded border border-neutral-200 bg-white px-1 py-0.5 text-xs text-neutral-600"
                      value={t.category}
                      onChange={(e) =>
                        update((d) => ({ ...d, transactions: d.transactions.map((x) => (x.id === t.id ? { ...x, category: e.target.value } : x)) }))
                      }
                    >
                      {CATEGORY_LIST.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    <span className={`w-20 shrink-0 text-right ${t.amount < 0 ? "" : "text-green-700"} ${NON_SPEND_CATEGORIES.has(t.category) ? "text-neutral-400" : ""}`}>
                      {eur(t.amount, 2)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <SpendingTrend byMonth={byMonth} />
        </>
      )}
    </section>
  );
}

function SpendingTrend({ byMonth }: { byMonth: Map<string, Map<string, number>> }) {
  const months = [...byMonth.keys()].sort().slice(-12);
  if (months.length < 2) return null;
  const totals = months.map((m) => [...(byMonth.get(m)?.values() ?? [])].reduce((n, v) => n + v, 0));
  const max = Math.max(...totals, 1);
  return (
    <div className="mt-6">
      <p className="mb-2 text-sm font-medium text-neutral-600">Monthly spending</p>
      <div className="flex h-32 items-end gap-2">
        {months.map((m, i) => (
          <div key={m} className="flex flex-1 flex-col items-center gap-1">
            <div className="w-full rounded-t bg-accent-500" style={{ height: `${(totals[i] / max) * 100}%` }} title={`${monthLabel(m)}: ${eur(totals[i])}`} />
            <span className="text-[10px] text-neutral-400">{monthLabel(m)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
