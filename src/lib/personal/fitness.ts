/**
 * Fitness: profile, weight log and an alternate-day-fasting (ADF) plan.
 *
 * Plan maths (estimates, not medical advice):
 *  - BMR by Mifflin-St Jeor, × activity factor = daily burn (TDEE), recalculated
 *    every day from the projected weight so the plan doesn't over-promise.
 *  - ~3,500 kcal deficit ≈ 1 lb of fat.
 *  - Fast days eat `fastKcal` (modified ADF, ~500 kcal); eat days are set to
 *    whatever lands on the goal weight on the last day, within safe limits.
 *  - Fasts never fall on the listed holidays; the pattern shifts by a day.
 *  - If the goal can't be reached with a sensible eat-day amount, some fast
 *    days become 36-hour water fasts (0 kcal), never more than one a week.
 */

export type Activity = "sedentary" | "light" | "moderate" | "active";

export const ACTIVITY_FACTORS: Record<Activity, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
};

export const ACTIVITY_LABELS: Record<Activity, string> = {
  sedentary: "Mostly desk",
  light: "Lightly active",
  moderate: "Moderately active",
  active: "Very active",
};

export interface FitnessProfile {
  sex: "male" | "female";
  age: number;
  heightCm: number;
  startLb: number;
  goalLb: number;
  activity: Activity;
  fastKcal: number;
  startDate: string; // YYYY-MM-DD
  days: number;
}

export interface WeightEntry {
  date: string; // YYYY-MM-DD
  lb: number;
  source?: "manual" | "shortcut" | "fitbit";
}

export interface DailyStats {
  date: string;
  steps?: number;
  caloriesOut?: number;
}

export interface FitnessData {
  profile: FitnessProfile;
  weights: WeightEntry[];
  daily: DailyStats[];
  ingestToken?: string;
  /** One-off data fixes already applied (see migrateFitness). */
  migrations?: string[];
}

export const LB_PER_KG = 2.20462;
const KCAL_PER_LB = 3500;
const MIN_EAT_KCAL = 1600; // don't plan eat days below this (male)
/** No fasts on these days (MM-DD). */
export const PROTECTED_DAYS = ["12-24", "12-25", "12-26", "12-31", "01-01"];

export function defaultFitness(today: string): FitnessData {
  return {
    profile: {
      sex: "male",
      age: 32,
      heightCm: 173,
      startLb: 185,
      goalLb: 165,
      activity: "sedentary",
      fastKcal: 500,
      startDate: today,
      days: 60,
    },
    weights: [{ date: today, lb: 185, source: "manual" }],
    daily: [],
    migrations: [START_185],
  };
}

const START_185 = "start-185-2026-12-17";

/**
 * One-off fix: the starting weight is 185 lb, weighed on 17 Dec 2026 (the
 * first version assumed 180 lb from 17 Dec). Applied once to saved data that
 * still has the untouched original start; anything changed by hand is left.
 */
export function migrateFitness(data: FitnessData): { data: FitnessData; changed: boolean } {
  if (data.migrations?.includes(START_185)) return { data, changed: false };
  const p = data.profile;
  const untouched = p.startLb === 180 && p.startDate >= "2026-12-16" && p.startDate <= "2026-12-18";
  const next: FitnessData = { ...data, migrations: [...(data.migrations ?? []), START_185] };
  if (untouched) {
    next.profile = { ...p, startLb: 185, startDate: "2026-12-17" };
    if (!data.weights.some((w) => w.date === "2026-12-17")) {
      next.weights = upsertWeight(data.weights, { date: "2026-12-17", lb: 185, source: "manual" });
    }
  }
  return { data: next, changed: true };
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function bmr(p: Pick<FitnessProfile, "sex" | "age" | "heightCm">, lb: number): number {
  const kg = lb / LB_PER_KG;
  return 10 * kg + 6.25 * p.heightCm - 5 * p.age + (p.sex === "male" ? 5 : -161);
}

export function tdee(p: FitnessProfile, lb: number): number {
  return bmr(p, lb) * ACTIVITY_FACTORS[p.activity];
}

export type DayType = "fast" | "extended" | "eat" | "holiday";

export interface PlanDay {
  day: number;
  date: string;
  weekday: string;
  type: DayType;
  kcal: number;
  proteinG: number;
  burn: number; // estimated daily burn
  deficit: number;
  projectedLb: number; // projected weight at the END of the day
  note: string;
}

export interface Plan {
  days: PlanDay[];
  eatKcal: number;
  finalLb: number;
  avgDeficit: number;
  extendedFasts: number;
  fastDays: number;
  endDate: string;
  maintenanceAtStart: number;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Which days are fasts: alternate, never on a protected day. */
function dayTypes(p: FitnessProfile): ("fast" | "eat" | "holiday")[] {
  const out: ("fast" | "eat" | "holiday")[] = [];
  let fastNext = true;
  for (let i = 0; i < p.days; i++) {
    const date = addDays(p.startDate, i);
    const holiday = PROTECTED_DAYS.includes(date.slice(5));
    if (holiday) {
      out.push("holiday");
      continue; // a skipped fast moves to the next normal day
    }
    out.push(fastNext ? "fast" : "eat");
    fastNext = !fastNext;
  }
  return out;
}

function simulate(p: FitnessProfile, eatKcal: number, extended: Set<number>): Plan {
  const types = dayTypes(p);
  let lb = p.startLb;
  let total = 0;
  const days: PlanDay[] = [];
  const proteinEat = Math.round(((p.goalLb / LB_PER_KG) * 1.6) / 5) * 5;
  types.forEach((t, i) => {
    const date = addDays(p.startDate, i);
    const burn = tdee(p, lb);
    const type: DayType = t === "fast" && extended.has(i) ? "extended" : t;
    const kcal =
      type === "extended" ? 0 : type === "fast" ? p.fastKcal : type === "holiday" ? Math.round(burn / 50) * 50 : eatKcal;
    const deficit = burn - kcal;
    total += deficit;
    lb -= deficit / KCAL_PER_LB;
    const note =
      type === "extended"
        ? "36-hour fast: water, black coffee, tea, electrolytes. Break it gently tomorrow."
        : type === "fast"
          ? `One ~${p.fastKcal} kcal high-protein meal (e.g. chicken/fish + veg). Water, black coffee, tea.`
          : type === "holiday"
            ? "Holiday: eat at maintenance, no fast. Back on plan tomorrow."
            : "Normal day: protein at every meal, lots of veg, aim for 7,000+ steps.";
    days.push({
      day: i + 1,
      date,
      weekday: WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()],
      type,
      kcal,
      proteinG: type === "fast" ? 60 : type === "extended" ? 0 : proteinEat,
      burn: Math.round(burn),
      deficit: Math.round(deficit),
      projectedLb: Math.round(lb * 10) / 10,
      note: i === 0 ? `Weigh in first thing each morning. ${note}` : note,
    });
  });
  return {
    days,
    eatKcal,
    finalLb: Math.round(lb * 10) / 10,
    avgDeficit: Math.round(total / Math.max(1, days.length)),
    extendedFasts: extended.size,
    fastDays: days.filter((d) => d.type === "fast" || d.type === "extended").length,
    endDate: addDays(p.startDate, p.days - 1),
    maintenanceAtStart: Math.round(tdee(p, p.startLb) / 10) * 10,
  };
}

/** Build the plan: the most food on eat days that still reaches the goal. */
export function buildPlan(p: FitnessProfile): Plan {
  const maxEat = Math.round(tdee(p, p.startLb) / 50) * 50;
  const extended = new Set<number>();
  const types = dayTypes(p);
  const fastIdx = types.map((t, i) => (t === "fast" ? i : -1)).filter((i) => i >= 0);

  for (;;) {
    // Highest eat-day kcal (step 50) whose projection reaches the goal.
    for (let eat = maxEat; eat >= MIN_EAT_KCAL; eat -= 50) {
      const plan = simulate(p, eat, extended);
      if (plan.finalLb <= p.goalLb) return plan;
    }
    // Not reachable: turn one more fast day into a 36-hour fast, spaced
    // at least a week apart, latest-first so the start is gentle.
    const next = [...fastIdx]
      .reverse()
      .find((i) => !extended.has(i) && [...extended].every((e) => Math.abs(e - i) >= 7) && i >= 6);
    if (next === undefined) return simulate(p, MIN_EAT_KCAL, extended);
    extended.add(next);
  }
}

/** Latest logged weight (by date). */
export function latestWeight(weights: WeightEntry[]): WeightEntry | null {
  return [...weights].sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

/** Add or replace the entry for a date. */
export function upsertWeight(weights: WeightEntry[], entry: WeightEntry): WeightEntry[] {
  return [...weights.filter((w) => w.date !== entry.date), entry].sort((a, b) => a.date.localeCompare(b.date));
}

/** Rows for the downloadable spreadsheet. */
export function planSheetRows(plan: Plan, weights: WeightEntry[]) {
  const byDate = new Map(weights.map((w) => [w.date, w.lb]));
  return plan.days.map((d) => ({
    Day: d.day,
    Date: d.date,
    Weekday: d.weekday,
    Type: { fast: "Fast (500 kcal)", extended: "36h fast", eat: "Eat", holiday: "Holiday (maintenance)" }[d.type],
    "Calories (kcal)": d.kcal,
    "Protein (g)": d.proteinG,
    "Est. burn (kcal)": d.burn,
    "Deficit (kcal)": d.deficit,
    "Projected weight (lb)": d.projectedLb,
    "Actual weight (lb)": byDate.get(d.date) ?? "",
    Notes: d.note,
  }));
}
