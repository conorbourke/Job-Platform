"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { SaveBadge, useStore } from "@/components/use-store";
import {
  ACTIVITY_LABELS,
  actualsFrom,
  buildPlan,
  dayLog,
  daysBetween,
  DEFAULT_MEALS,
  latestWeight,
  LB_PER_KG,
  planSheetRows,
  stepsFor,
  upsertLog,
  upsertWeight,
  type Activity,
  type DayLog,
  type FitnessData,
  type FitnessProfile,
  type Meal,
  type PlanDay,
} from "@/lib/personal/fitness";

const uid = () => Math.random().toString(36).slice(2, 10);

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
  const logs = value.logs;
  const plan = useMemo(() => buildPlan(p, actualsFrom({ logs })), [p, logs]);
  const meals = value.meals ?? DEFAULT_MEALS;
  const [openDay, setOpenDay] = useState<string | null>(null);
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
    const ws = XLSX.utils.json_to_sheet(planSheetRows(plan, value));
    ws["!cols"] = [5, 11, 8, 22, 12, 12, 11, 9, 20, 18, 80].map((w) => ({ wch: w }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `${p.days}-day plan`);
    XLSX.writeFile(wb, `Fasting plan ${p.startDate}.xlsx`);
  }

  function saveLog(log: DayLog) {
    update((d) => ({ ...d, logs: upsertLog(d.logs, log) }));
  }

  function setDayType(date: string, type: "fast" | "eat" | undefined) {
    update((d) => {
      const log = dayLog(d.logs, date);
      return { ...d, logs: upsertLog(d.logs, { ...log, type }) };
    });
  }

  function saveMeals(next: Meal[]) {
    update((d) => ({ ...d, meals: next }));
  }

  function setWeightFor(date: string, lb: number | null) {
    update((d) => ({
      ...d,
      weights: lb ? upsertWeight(d.weights, { date, lb, source: "manual" }) : d.weights.filter((w) => w.date !== date),
    }));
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
              <p className="mt-1 text-xs text-neutral-500">
                Day {todayRow.day} · {todayRow.proteinG ? `${todayRow.proteinG}g protein` : "water, tea, black coffee"}
                {todayRow.eatenKcal !== undefined && ` · eaten ${todayRow.eatenKcal.toLocaleString()} kcal`}
              </p>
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
        <p className="mb-3 text-xs text-neutral-500">
          Tap a day to log what you ate and your steps. If a day went differently, change its type: the days after it re-alternate from there.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-left text-xs uppercase tracking-wide text-neutral-500">
                <th className="py-2 pr-3">Day</th>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3 text-right">Target</th>
                <th className="py-2 pr-3 text-right">Eaten</th>
                <th className="py-2 pr-3 text-right">Protein</th>
                <th className="py-2 pr-3 text-right">Steps</th>
                <th className="py-2 pr-3 text-right">Projected</th>
                <th className="py-2 pr-3 text-right">Weight</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const actual = value.weights.find((w) => w.date === d.date);
                const steps = stepsFor(value, d.date);
                const open = openDay === d.date;
                const over = d.eatenKcal !== undefined && d.eatenKcal > d.kcal + 50;
                return (
                  <Fragment key={d.day}>
                    <tr
                      onClick={() => setOpenDay(open ? null : d.date)}
                      className={`cursor-pointer border-b border-neutral-100 hover:bg-neutral-50 ${d.date === today ? "bg-accent-50 font-medium" : ""} ${open ? "bg-neutral-50" : ""}`}
                    >
                      <td className="py-2 pr-3">{d.day}</td>
                      <td className="whitespace-nowrap py-2 pr-3">
                        {d.weekday} {fmtDate(d.date)}
                      </td>
                      <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={d.overridden ? d.type : "plan"}
                          onChange={(e) => setDayType(d.date, e.target.value === "plan" ? undefined : (e.target.value as "fast" | "eat"))}
                          className={`cursor-pointer rounded-full border-0 py-0.5 pl-2 pr-6 text-xs font-semibold ${TYPE_STYLE[d.type].cls} ${d.overridden ? "ring-1 ring-neutral-400" : ""}`}
                          title={d.overridden ? "You changed this day" : "Planned"}
                        >
                          <option value="plan">{d.overridden ? "↺ Back to plan" : TYPE_STYLE[d.type].label}</option>
                          <option value="fast">Fast</option>
                          <option value="eat">Eat</option>
                        </select>
                      </td>
                      <td className="py-2 pr-3 text-right">{d.kcal.toLocaleString()}</td>
                      <td className={`py-2 pr-3 text-right ${over ? "font-semibold text-red-600" : ""}`}>
                        {d.eatenKcal !== undefined ? d.eatenKcal.toLocaleString() : ""}
                      </td>
                      <td className="py-2 pr-3 text-right">{d.proteinG ? `${d.proteinG}g` : "–"}</td>
                      <td className="py-2 pr-3 text-right">{steps !== undefined ? steps.toLocaleString() : ""}</td>
                      <td className="py-2 pr-3 text-right">{d.projectedLb}</td>
                      <td className="py-2 pr-3 text-right">{actual ? actual.lb : ""}</td>
                      <td className="py-2 text-right text-xs text-accent-600">{open ? "Close" : "Log"}</td>
                    </tr>
                    {open && (
                      <tr className="border-b border-neutral-100 bg-neutral-50">
                        <td colSpan={10} className="px-2 pb-4 pt-1">
                          <DayEditor
                            day={d}
                            log={dayLog(value.logs, d.date)}
                            steps={steps}
                            weight={actual?.lb}
                            meals={meals}
                            previous={[...(value.logs ?? [])].reverse().find((l) => l.date < d.date && l.meals.length)}
                            onLog={saveLog}
                            onWeight={(lb) => setWeightFor(d.date, lb)}
                            onNewMeal={(m) => saveMeals([...meals, m])}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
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

      <MealLibrary meals={meals} onChange={saveMeals} />

      {/* Settings */}
      <details className="card p-5">
        <summary className="cursor-pointer font-semibold">Plan settings</summary>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Start date">
            <input type="date" className="input" value={p.startDate} onChange={(e) => e.target.value && setProfile({ startDate: e.target.value })} />
          </Field>
          <Field label="End date">
            <input
              type="date"
              className="input"
              min={addDaysLocal(p.startDate, 13)}
              max={addDaysLocal(p.startDate, 179)}
              value={plan.endDate}
              onChange={(e) => e.target.value && setProfile({ days: clamp(daysBetween(p.startDate, e.target.value) + 1, 14, 180) })}
            />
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

/* ------------------------------ day logging ------------------------------ */

function DayEditor({
  day,
  log,
  steps,
  weight,
  meals,
  previous,
  onLog,
  onWeight,
  onNewMeal,
}: {
  day: PlanDay;
  log: DayLog;
  steps: number | undefined;
  weight: number | undefined;
  meals: Meal[];
  previous: DayLog | undefined;
  onLog: (log: DayLog) => void;
  onWeight: (lb: number | null) => void;
  onNewMeal: (meal: Meal) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [kcal, setKcal] = useState("");
  const [keep, setKeep] = useState(true);
  const total = log.meals.reduce((n, m) => n + (m.kcal || 0), 0);
  const left = day.kcal - total;

  function addMeal(m: Meal) {
    onLog({ ...log, meals: [...log.meals, { id: uid(), mealId: m.id, name: m.name, kcal: m.kcal }] });
  }

  function addNew(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(kcal);
    if (!name.trim() || !Number.isFinite(n) || n < 0) return;
    const meal: Meal = { id: `m-${uid()}`, name: name.trim(), kcal: Math.round(n) };
    if (keep) onNewMeal(meal);
    addMeal(meal);
    setName("");
    setKcal("");
    setAdding(false);
  }

  return (
    <div className="grid gap-4 rounded-lg border border-neutral-200 bg-white p-4 md:grid-cols-[1fr_14rem]">
      <div>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <p className="text-sm font-semibold text-neutral-800">What you ate</p>
          <p className={`text-sm font-semibold ${left < -50 ? "text-red-600" : "text-neutral-700"}`}>
            {total.toLocaleString()} / {day.kcal.toLocaleString()} kcal
            <span className="ml-1 text-xs font-normal text-neutral-500">
              {left >= 0 ? `${left.toLocaleString()} left` : `${(-left).toLocaleString()} over`}
            </span>
          </p>
        </div>
        {log.meals.length > 0 ? (
          <ul className="mb-3 divide-y divide-neutral-100 rounded-lg border border-neutral-100 text-sm">
            {log.meals.map((m) => (
              <li key={m.id} className="flex items-center gap-2 px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                <span className="text-neutral-500">{m.kcal} kcal</span>
                <button
                  onClick={() => onLog({ ...log, meals: log.meals.filter((x) => x.id !== m.id) })}
                  className="text-xs text-neutral-300 hover:text-red-600"
                  aria-label={`Remove ${m.name}`}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-3 text-xs text-neutral-400">Nothing logged yet.</p>
        )}

        <div className="flex flex-wrap gap-2">
          <select
            className="input max-w-xs py-1.5 text-sm"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__new") setAdding(true);
              else {
                const m = meals.find((x) => x.id === v);
                if (m) addMeal(m);
              }
            }}
          >
            <option value="">+ Add a meal…</option>
            {meals.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.kcal} kcal
              </option>
            ))}
            <option value="__new">+ Something else…</option>
          </select>
          {previous && log.meals.length === 0 && (
            <button
              onClick={() => onLog({ ...log, meals: previous.meals.map((m) => ({ ...m, id: uid() })) })}
              className="btn-secondary px-3 py-1.5 text-xs"
              title={`Copy the meals from ${previous.date}`}
            >
              Same as {fmtDate(previous.date)}
            </button>
          )}
        </div>

        {adding && (
          <form onSubmit={addNew} className="mt-2 flex flex-wrap items-center gap-2">
            <input autoFocus className="input min-w-[10rem] flex-1 py-1.5 text-sm" placeholder="Meal" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="input w-24 py-1.5 text-sm" inputMode="numeric" placeholder="kcal" value={kcal} onChange={(e) => setKcal(e.target.value)} />
            <label className="flex items-center gap-1 text-xs text-neutral-600">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Save to my meals
            </label>
            <button type="submit" className="btn-primary px-3 py-1.5 text-xs">
              Add
            </button>
            <button type="button" onClick={() => setAdding(false)} className="btn-ghost px-2 py-1.5 text-xs">
              Cancel
            </button>
          </form>
        )}
      </div>

      <div className="space-y-3">
        <NumberField
          label="Steps"
          value={steps}
          placeholder="e.g. 8500"
          onSave={(n) => onLog({ ...log, steps: n ?? undefined })}
        />
        <NumberField label="Weight (lb)" value={weight} placeholder="e.g. 183.4" decimal onSave={(n) => onWeight(n)} />
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  placeholder,
  decimal,
  onSave,
}: {
  label: string;
  value: number | undefined;
  placeholder: string;
  decimal?: boolean;
  onSave: (n: number | null) => void;
}) {
  const [text, setText] = useState(value !== undefined ? String(value) : "");
  useEffect(() => setText(value !== undefined ? String(value) : ""), [value]);
  const commit = () => {
    const t = text.trim().replace(/,/g, decimal ? "." : "");
    if (!t) return value !== undefined && onSave(null);
    const n = Number(t);
    if (Number.isFinite(n) && n > 0 && n !== value) onSave(decimal ? Math.round(n * 10) / 10 : Math.round(n));
  };
  return (
    <div>
      <label className="label">{label}</label>
      <input
        className="input py-1.5"
        inputMode={decimal ? "decimal" : "numeric"}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
    </div>
  );
}

function MealLibrary({ meals, onChange }: { meals: Meal[]; onChange: (m: Meal[]) => void }) {
  const [name, setName] = useState("");
  const [kcal, setKcal] = useState("");
  return (
    <details className="card p-5">
      <summary className="cursor-pointer font-semibold">My meals ({meals.length})</summary>
      <p className="mt-2 text-xs text-neutral-500">These appear in the meal dropdown when you log a day. Click a name or number to change it.</p>
      <ul className="mt-3 divide-y divide-neutral-100 text-sm">
        {meals.map((m) => (
          <li key={m.id} className="flex items-center gap-2 py-1.5">
            <input
              className="min-w-0 flex-1 rounded border border-transparent px-1 py-0.5 hover:border-neutral-200 focus:border-neutral-300 focus:outline-none"
              defaultValue={m.name}
              onBlur={(e) => e.target.value.trim() && e.target.value !== m.name && onChange(meals.map((x) => (x.id === m.id ? { ...x, name: e.target.value.trim() } : x)))}
            />
            <input
              className="w-20 rounded border border-transparent px-1 py-0.5 text-right hover:border-neutral-200 focus:border-neutral-300 focus:outline-none"
              inputMode="numeric"
              defaultValue={m.kcal}
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n >= 0 && n !== m.kcal) onChange(meals.map((x) => (x.id === m.id ? { ...x, kcal: Math.round(n) } : x)));
              }}
            />
            <span className="text-xs text-neutral-400">kcal</span>
            <button onClick={() => onChange(meals.filter((x) => x.id !== m.id))} className="text-xs text-neutral-300 hover:text-red-600" aria-label={`Delete ${m.name}`}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(kcal);
          if (!name.trim() || !Number.isFinite(n) || n < 0) return;
          onChange([...meals, { id: `m-${uid()}`, name: name.trim(), kcal: Math.round(n) }]);
          setName("");
          setKcal("");
        }}
      >
        <input className="input min-w-[12rem] flex-1 py-1.5 text-sm" placeholder="New meal, e.g. Salmon, rice and greens" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input w-24 py-1.5 text-sm" inputMode="numeric" placeholder="kcal" value={kcal} onChange={(e) => setKcal(e.target.value)} />
        <button type="submit" className="btn-secondary px-3 py-1.5 text-sm">
          Add meal
        </button>
      </form>
    </details>
  );
}
