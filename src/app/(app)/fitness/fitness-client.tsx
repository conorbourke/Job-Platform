"use client";

import { useEffect, useMemo, useState } from "react";
import { SaveBadge, useStore } from "@/components/use-store";
import {
  ACTIVITY_LABELS,
  buildPlan,
  latestWeight,
  LB_PER_KG,
  planSheetRows,
  upsertWeight,
  type Activity,
  type FitnessData,
  type FitnessProfile,
  type PlanDay,
} from "@/lib/personal/fitness";

const TYPE_STYLE: Record<PlanDay["type"], { label: string; cls: string }> = {
  fast: { label: "Fast", cls: "bg-orange-100 text-orange-800" },
  extended: { label: "36h fast", cls: "bg-red-100 text-red-800" },
  eat: { label: "Eat", cls: "bg-green-100 text-green-800" },
  holiday: { label: "Holiday", cls: "bg-violet-100 text-violet-800" },
};

const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function FitnessClient({ initial, today, userId }: { initial: FitnessData; today: string; userId: string; appUrl: string }) {
  const { value, update, state } = useStore<FitnessData>("fitness", initial);
  const p = value.profile;
  const plan = useMemo(() => buildPlan(p), [p]);
  const latest = latestWeight(value.weights);
  const todayRow = plan.days.find((d) => d.date === today);
  const latestPlanRow = latest ? plan.days.find((d) => d.date === latest.date) : undefined;
  const behind = latest && latestPlanRow ? Math.round((latest.lb - latestPlanRow.projectedLb) * 10) / 10 : null;

  const [unit, setUnit] = useState<"lb" | "kg">("lb");
  const [entry, setEntry] = useState("");
  const [entryDate, setEntryDate] = useState(today);
  const [showAll, setShowAll] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  function setProfile(patch: Partial<FitnessProfile>) {
    update((d) => ({ ...d, profile: { ...d.profile, ...patch } }));
  }

  function logWeight(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(entry.replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) return;
    const lb = unit === "kg" ? n * LB_PER_KG : n;
    update((d) => ({ ...d, weights: upsertWeight(d.weights, { date: entryDate, lb: Math.round(lb * 10) / 10, source: "manual" }) }));
    setEntry("");
  }

  async function downloadSheet() {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(planSheetRows(plan, value.weights));
    ws["!cols"] = [5, 11, 8, 18, 14, 11, 15, 13, 20, 18, 70].map((w) => ({ wch: w }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "60-day plan");
    XLSX.writeFile(wb, `Fasting plan ${p.startDate}.xlsx`);
  }

  function newToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    const secret = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    update((d) => ({ ...d, ingestToken: `${userId}.${secret}` }));
  }

  const rows = showAll ? plan.days : plan.days.filter((d) => d.date >= addDaysLocal(today, -3)).slice(0, 14);
  const lbToKg = (lb: number) => Math.round((lb / LB_PER_KG) * 10) / 10;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Fitness</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {p.days}-day alternate-day fasting plan: {p.startLb} → {p.goalLb} lb, {fmtDate(p.startDate)} to {fmtDate(plan.endDate)}.
          </p>
        </div>
        <SaveBadge state={state} />
      </div>

      {/* Summary */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Today">
          {todayRow ? (
            <>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TYPE_STYLE[todayRow.type].cls}`}>{TYPE_STYLE[todayRow.type].label}</span>
              <span className="ml-2 text-xl font-semibold">{todayRow.kcal.toLocaleString()} kcal</span>
              <p className="mt-1 text-xs text-neutral-500">Day {todayRow.day} · {todayRow.proteinG ? `${todayRow.proteinG}g protein` : "water, tea, black coffee"}</p>
            </>
          ) : (
            <span className="text-sm text-neutral-500">{today < p.startDate ? `Starts ${fmtDate(p.startDate)}` : "Plan finished"}</span>
          )}
        </Stat>
        <Stat label="Weight">
          <span className="text-xl font-semibold">{latest ? `${latest.lb} lb` : "–"}</span>
          {latest && <span className="ml-1 text-xs text-neutral-500">({lbToKg(latest.lb)} kg) · {fmtDate(latest.date)}</span>}
          {behind !== null && (
            <p className={`mt-1 text-xs ${behind <= 0.5 ? "text-green-700" : "text-amber-700"}`}>
              {behind <= 0 ? `${Math.abs(behind)} lb ahead of plan` : `${behind} lb behind plan`}
            </p>
          )}
        </Stat>
        <Stat label="Eat days">
          <span className="text-xl font-semibold">{plan.eatKcal.toLocaleString()} kcal</span>
          <p className="mt-1 text-xs text-neutral-500">Fast days {p.fastKcal} kcal · maintenance ≈ {plan.maintenanceAtStart.toLocaleString()}</p>
        </Stat>
        <Stat label="Projected finish">
          <span className="text-xl font-semibold">{plan.finalLb} lb</span>
          <p className="mt-1 text-xs text-neutral-500">
            {plan.fastDays} fast days{plan.extendedFasts ? ` incl. ${plan.extendedFasts} × 36h` : ", no 2-day fasts needed"} · avg deficit {plan.avgDeficit} kcal
          </p>
        </Stat>
      </div>

      {behind !== null && behind > 1.5 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          You&apos;re {behind} lb behind the plan. Water weight swings 1 to 3 lb day to day, so check the trend over a week. If it
          stays behind, turn your next fast day into a 36-hour fast (dinner to breakfast two days later), or add a 30-minute walk on
          eat days.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section className="card p-5">
          <h2 className="mb-3 font-semibold">Progress</h2>
          <WeightChart plan={plan.days} weights={value.weights} goal={p.goalLb} />
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Log weight</h2>
          <form onSubmit={logWeight} className="space-y-2">
            <div className="flex gap-2">
              <input className="input" inputMode="decimal" placeholder={unit === "lb" ? "e.g. 178.4" : "e.g. 81.0"} value={entry} onChange={(e) => setEntry(e.target.value)} />
              <select className="input w-20" value={unit} onChange={(e) => setUnit(e.target.value as "lb" | "kg")}>
                <option value="lb">lb</option>
                <option value="kg">kg</option>
              </select>
            </div>
            <div className="flex gap-2">
              <input type="date" className="input" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
              <button type="submit" className="btn-primary shrink-0">
                Save
              </button>
            </div>
          </form>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
            {[...value.weights].reverse().slice(0, 30).map((w) => (
              <li key={w.date} className="flex justify-between gap-2">
                <span className="text-neutral-500">{fmtDate(w.date)}</span>
                <span>
                  {w.lb} lb <span className="text-xs text-neutral-400">({lbToKg(w.lb)} kg{w.source === "shortcut" ? " · synced" : ""})</span>
                </span>
                <button
                  onClick={() => update((d) => ({ ...d, weights: d.weights.filter((x) => x.date !== w.date) }))}
                  className="text-xs text-neutral-300 hover:text-red-600"
                  aria-label="Remove"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Plan table */}
      <section className="card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">The plan</h2>
          <div className="flex gap-2">
            <button onClick={() => setShowAll((v) => !v)} className="btn-secondary text-sm">
              {showAll ? "Show this fortnight" : `Show all ${plan.days.length} days`}
            </button>
            <button onClick={downloadSheet} className="btn-primary text-sm">
              ⬇ Download spreadsheet (.xlsx)
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-left text-xs uppercase tracking-wide text-neutral-500">
                <th className="py-2 pr-3">Day</th>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3 text-right">Calories</th>
                <th className="py-2 pr-3 text-right">Protein</th>
                <th className="py-2 pr-3 text-right">Projected</th>
                <th className="py-2 pr-3 text-right">Actual</th>
                <th className="py-2">Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const actual = value.weights.find((w) => w.date === d.date);
                return (
                  <tr key={d.day} className={`border-b border-neutral-100 ${d.date === today ? "bg-accent-50 font-medium" : ""}`}>
                    <td className="py-2 pr-3">{d.day}</td>
                    <td className="whitespace-nowrap py-2 pr-3">
                      {d.weekday} {fmtDate(d.date)}
                    </td>
                    <td className="py-2 pr-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TYPE_STYLE[d.type].cls}`}>{TYPE_STYLE[d.type].label}</span>
                    </td>
                    <td className="py-2 pr-3 text-right">{d.kcal.toLocaleString()}</td>
                    <td className="py-2 pr-3 text-right">{d.proteinG ? `${d.proteinG}g` : "–"}</td>
                    <td className="py-2 pr-3 text-right">{d.projectedLb}</td>
                    <td className="py-2 pr-3 text-right">{actual ? actual.lb : ""}</td>
                    <td className="py-2 text-xs text-neutral-500">{d.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-neutral-400">
          Estimates from your age, height, weight and activity (Mifflin-St Jeor). Fast days: one ~{p.fastKcal} kcal high-protein meal, plenty of
          water. Not medical advice: check with a GP first if you have a health condition or take medication.
        </p>
      </section>

      {/* Settings */}
      <details className="card p-5">
        <summary className="cursor-pointer font-semibold">Plan settings</summary>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Start date">
            <input type="date" className="input" value={p.startDate} onChange={(e) => e.target.value && setProfile({ startDate: e.target.value })} />
          </Field>
          <Field label="Days">
            <input type="number" min={14} max={180} className="input" value={p.days} onChange={(e) => setProfile({ days: clamp(Number(e.target.value), 14, 180) })} />
          </Field>
          <Field label="Start weight (lb)">
            <input type="number" className="input" value={p.startLb} onChange={(e) => setProfile({ startLb: Number(e.target.value) || p.startLb })} />
          </Field>
          <Field label="Goal weight (lb)">
            <input type="number" className="input" value={p.goalLb} onChange={(e) => setProfile({ goalLb: Number(e.target.value) || p.goalLb })} />
          </Field>
          <Field label="Age">
            <input type="number" className="input" value={p.age} onChange={(e) => setProfile({ age: clamp(Number(e.target.value), 16, 90) })} />
          </Field>
          <Field label="Height (cm)">
            <input type="number" className="input" value={p.heightCm} onChange={(e) => setProfile({ heightCm: clamp(Number(e.target.value), 120, 230) })} />
          </Field>
          <Field label="Activity">
            <select className="input" value={p.activity} onChange={(e) => setProfile({ activity: e.target.value as Activity })}>
              {Object.entries(ACTIVITY_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fast-day calories">
            <input type="number" min={0} max={800} step={50} className="input" value={p.fastKcal} onChange={(e) => setProfile({ fastKcal: clamp(Number(e.target.value), 0, 800) })} />
          </Field>
        </div>
      </details>

      {/* Sync */}
      <details className="card p-5">
        <summary className="cursor-pointer font-semibold">Sync your scale and Fitbit automatically (iPhone)</summary>
        <div className="mt-4 space-y-3 text-sm text-neutral-700">
          <p>
            Your ActiveEra scale and Fitbit can both write to <strong>Apple Health</strong> (turn that on in each app&apos;s settings). An iPhone
            Shortcut then sends the latest numbers here every morning.
          </p>
          {value.ingestToken ? (
            <>
              <div className="space-y-1">
                <p className="text-xs font-medium text-neutral-500">Address</p>
                <code className="block break-all rounded bg-neutral-100 p-2 text-xs">
                  {origin}/api/fitness/ingest
                </code>
                <p className="text-xs font-medium text-neutral-500">Your private token (treat it like a password)</p>
                <code className="block break-all rounded bg-neutral-100 p-2 text-xs">{value.ingestToken}</code>
              </div>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Shortcuts app → Automation → New → Time of Day, e.g. 9:00 daily, Run Immediately.</li>
                <li>
                  Add <em>Find Health Samples</em>: Type <strong>Weight</strong>, sort by Start Date, latest first, limit 1. Add another for{" "}
                  <strong>Steps</strong> (today, statistics: sum) if you want steps.
                </li>
                <li>
                  Add <em>Get Contents of URL</em>: the address above, Method <strong>POST</strong>, Request Body <strong>JSON</strong> with keys{" "}
                  <code>token</code> (the token above), <code>weight_kg</code> (the Weight sample, or use <code>weight_lb</code> if Health is in
                  pounds) and <code>steps</code>.
                </li>
                <li>Run it once to test. The weight appears in the log above, marked &ldquo;synced&rdquo;.</li>
              </ol>
              <button onClick={newToken} className="text-xs text-neutral-400 hover:text-red-600">
                Make a new token (the old one stops working)
              </button>
            </>
          ) : (
            <button onClick={newToken} className="btn-primary">
              Set up sync
            </button>
          )}
          <p className="text-xs text-neutral-400">
            Prefer a direct Fitbit connection? That needs a free Fitbit developer app registered once; it can be added later.
          </p>
        </div>
      </details>
    </div>
  );
}

function addDaysLocal(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function clamp(n: number, lo: number, hi: number) {
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="card p-4">
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</p>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
    </div>
  );
}

/** Projected weight line with logged weights as dots. */
function WeightChart({ plan, weights, goal }: { plan: PlanDay[]; weights: { date: string; lb: number }[]; goal: number }) {
  if (!plan.length) return null;
  const W = 640;
  const H = 220;
  const pad = { l: 36, r: 10, t: 10, b: 24 };
  const first = plan[0].date;
  const dayIndex = (date: string) => Math.round((new Date(`${date}T12:00:00Z`).getTime() - new Date(`${first}T12:00:00Z`).getTime()) / 86400000);
  const pts = weights.filter((w) => dayIndex(w.date) >= -7 && dayIndex(w.date) <= plan.length + 7);
  const all = [...plan.map((d) => d.projectedLb), ...pts.map((w) => w.lb), goal];
  const lo = Math.floor(Math.min(...all) - 1);
  const hi = Math.ceil(Math.max(...all) + 1);
  const x = (i: number) => pad.l + ((i + 0.5) / plan.length) * (W - pad.l - pad.r);
  const y = (lb: number) => pad.t + ((hi - lb) / (hi - lo)) * (H - pad.t - pad.b);
  const line = plan.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.projectedLb).toFixed(1)}`).join(" ");
  const ticks = Array.from({ length: 5 }, (_, i) => Math.round(lo + ((hi - lo) * i) / 4));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Projected and actual weight">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="currentColor" className="text-neutral-100" />
          <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="fill-neutral-400 text-[10px]">
            {t}
          </text>
        </g>
      ))}
      <line x1={pad.l} x2={W - pad.r} y1={y(goal)} y2={y(goal)} strokeDasharray="4 4" className="stroke-green-500" />
      <text x={pad.l + 4} y={y(goal) - 4} textAnchor="start" className="fill-green-600 text-[10px]">
        goal {goal} lb
      </text>
      <path d={line} fill="none" strokeWidth={2} className="stroke-accent-600" />
      {pts.map((w) => (
        <circle key={w.date} cx={x(dayIndex(w.date))} cy={y(w.lb)} r={3.5} className="fill-orange-500">
          <title>{`${w.date}: ${w.lb} lb`}</title>
        </circle>
      ))}
      {[0, Math.floor(plan.length / 2), plan.length - 1].map((i) => (
        <text key={i} x={x(i)} y={H - 6} textAnchor="middle" className="fill-neutral-400 text-[10px]">
          {fmtDate(plan[i].date)}
        </text>
      ))}
    </svg>
  );
}
