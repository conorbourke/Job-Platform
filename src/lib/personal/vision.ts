/** Vision board: goals per area and time horizon, optionally tied to a live number. */

export type VisionArea = "work" | "finance" | "fitness";
export const VISION_AREAS: { key: VisionArea; label: string; emoji: string }[] = [
  { key: "work", label: "Work & career", emoji: "⚓" },
  { key: "finance", label: "Financial", emoji: "📈" },
  { key: "fitness", label: "Fitness", emoji: "💪" },
];

export type Horizon = "month" | "year" | "five";
export const HORIZONS: { key: Horizon; label: string }[] = [
  { key: "month", label: "This month" },
  { key: "year", label: "This year" },
  { key: "five", label: "5 years" },
];

/** Live numbers a goal can track. */
export type Metric = "none" | "net_worth" | "btc_value" | "weight_lb" | "applications_month" | "interviews_total" | "applied_total";
export const METRICS: { key: Metric; label: string; area: VisionArea | "any"; lowerIsBetter?: boolean; unit: string }[] = [
  { key: "none", label: "Just tick it off", area: "any", unit: "" },
  { key: "net_worth", label: "Net worth (live)", area: "finance", unit: "€" },
  { key: "btc_value", label: "Bitcoin value (live)", area: "finance", unit: "€" },
  { key: "weight_lb", label: "Body weight", area: "fitness", lowerIsBetter: true, unit: "lb" },
  { key: "applications_month", label: "Applications this month", area: "work", unit: "" },
  { key: "applied_total", label: "Applications sent (all time)", area: "work", unit: "" },
  { key: "interviews_total", label: "Interviews scheduled", area: "work", unit: "" },
];

export interface Goal {
  id: string;
  area: VisionArea;
  horizon: Horizon;
  title: string;
  metric: Metric;
  target?: number;
  start?: number; // baseline for progress (e.g. starting weight)
  done?: boolean;
}

export interface VisionData {
  goals: Goal[];
  why?: Partial<Record<VisionArea, string>>; // a line on why each area matters
}

export function defaultVision(): VisionData {
  return {
    goals: [
      { id: "fit-60", area: "fitness", horizon: "month", title: "Stick to the fasting plan: 177 lb by mid-January", metric: "weight_lb", target: 177, start: 185 },
      { id: "fit-yr", area: "fitness", horizon: "year", title: "Reach and hold 165 lb", metric: "weight_lb", target: 165, start: 185 },
      { id: "work-m", area: "work", horizon: "month", title: "Send 10 strong applications", metric: "applications_month", target: 10 },
    ],
  };
}

/** One-off: the starting weight became 185 lb; update the seeded weight goals if untouched. */
export function migrateVision(data: VisionData): { data: VisionData; changed: boolean } {
  let changed = false;
  const goals = data.goals.map((g) => {
    if (g.id === "fit-60" && g.start === 180 && g.target === 175) {
      changed = true;
      return { ...g, title: "Stick to the fasting plan: 177 lb by mid-January", target: 177, start: 185 };
    }
    if (g.id === "fit-yr" && g.start === 180) {
      changed = true;
      return { ...g, start: 185 };
    }
    return g;
  });
  return { data: changed ? { ...data, goals } : data, changed };
}

/** 0..1 progress towards a goal given the live value. */
export function progress(goal: Goal, value: number | null | undefined): number | null {
  if (goal.metric === "none") return goal.done ? 1 : 0;
  if (value === null || value === undefined || goal.target === undefined) return null;
  const meta = METRICS.find((m) => m.key === goal.metric);
  if (meta?.lowerIsBetter) {
    const start = goal.start ?? value;
    if (start <= goal.target) return value <= goal.target ? 1 : 0;
    return Math.max(0, Math.min(1, (start - value) / (start - goal.target)));
  }
  const start = goal.start ?? 0;
  if (goal.target <= start) return value >= goal.target ? 1 : 0;
  return Math.max(0, Math.min(1, (value - start) / (goal.target - start)));
}
