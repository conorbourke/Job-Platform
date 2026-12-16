"use client";

import { useState } from "react";
import Link from "next/link";
import { SaveBadge, useStore } from "@/components/use-store";
import { newId } from "@/lib/personal/finance";
import type { MetricValues } from "@/lib/personal/metrics";
import { HORIZONS, METRICS, progress, VISION_AREAS, type Goal, type Horizon, type Metric, type VisionArea, type VisionData } from "@/lib/personal/vision";

const fmt = (m: Metric, v: number | undefined) => {
  if (v === undefined || v === null) return "–";
  const unit = METRICS.find((x) => x.key === m)?.unit;
  if (unit === "€") return new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
  return `${v.toLocaleString()}${unit ? ` ${unit}` : ""}`;
};

/**
 * Vision board: for each area (work, finance, fitness) a goal for this month,
 * this year and five years out. Goals can follow a live number from the other
 * tabs, and to-dos can be linked to them, so the board shows real progress.
 */
export function VisionClient({
  initial,
  metrics,
  linked,
}: {
  initial: VisionData;
  metrics: MetricValues;
  linked: Record<string, { total: number; doing: number; done: number }>;
}) {
  const { value, update, state } = useStore<VisionData>("vision", initial);
  const [adding, setAdding] = useState<{ area: VisionArea; horizon: Horizon } | null>(null);
  const [editing, setEditing] = useState<Goal | null>(null);

  function saveGoal(g: Goal) {
    update((d) => ({ ...d, goals: d.goals.some((x) => x.id === g.id) ? d.goals.map((x) => (x.id === g.id ? g : x)) : [...d.goals, g] }));
    setAdding(null);
    setEditing(null);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Vision</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Month, year and 5-year goals. Each month should move the year forward, and each year the five. Link to-dos to a goal from the{" "}
            <Link href="/todo" className="underline">
              To do
            </Link>{" "}
            board.
          </p>
        </div>
        <SaveBadge state={state} />
      </div>

      {VISION_AREAS.map((area) => (
        <section key={area.key} className="card p-5">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold">
              {area.emoji} {area.label}
            </h2>
            <input
              className="min-w-[12rem] flex-1 border-b border-transparent bg-transparent text-sm italic text-neutral-500 outline-none placeholder:text-neutral-300 hover:border-neutral-200 focus:border-neutral-300"
              placeholder="Why this matters to me…"
              value={value.why?.[area.key] ?? ""}
              onChange={(e) => update((d) => ({ ...d, why: { ...d.why, [area.key]: e.target.value } }))}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {HORIZONS.map((h) => {
              const goals = value.goals.filter((g) => g.area === area.key && g.horizon === h.key);
              return (
                <div key={h.key} className="rounded-xl bg-neutral-50 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">{h.label}</p>
                  <ul className="space-y-2">
                    {goals.map((g) => {
                      const v = metrics[g.metric];
                      const p = progress(g, v);
                      const l = linked[g.id];
                      const complete = p === 1 || g.done;
                      return (
                        <li key={g.id} className={`rounded-lg border bg-white p-3 text-sm ${complete ? "border-green-200" : "border-neutral-200"}`}>
                          <div className="flex items-start gap-2">
                            {g.metric === "none" && (
                              <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 accent-green-600"
                                checked={!!g.done}
                                onChange={() => saveGoal({ ...g, done: !g.done })}
                              />
                            )}
                            <button onClick={() => setEditing(g)} className={`flex-1 text-left font-medium ${complete ? "text-green-800" : "text-neutral-900"}`}>
                              {g.title}
                            </button>
                          </div>
                          {g.metric !== "none" && (
                            <>
                              <div className="mt-2 h-2 rounded-full bg-neutral-100">
                                <div className={`h-2 rounded-full ${complete ? "bg-green-500" : "bg-accent-600"}`} style={{ width: `${Math.round((p ?? 0) * 100)}%` }} />
                              </div>
                              <p className="mt-1 text-xs text-neutral-500">
                                {fmt(g.metric, v)} of {fmt(g.metric, g.target)} · {Math.round((p ?? 0) * 100)}%
                              </p>
                            </>
                          )}
                          {l && (
                            <p className="mt-1 text-xs text-neutral-400">
                              🎯 {l.total} to-do{l.total === 1 ? "" : "s"} · {l.doing} in progress · {l.done} done
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <button onClick={() => setAdding({ area: area.key, horizon: h.key })} className="mt-2 text-xs font-medium text-accent-600 hover:underline">
                    + Add goal
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {(adding || editing) && (
        <GoalForm
          goal={
            editing ?? {
              id: newId(),
              area: adding!.area,
              horizon: adding!.horizon,
              title: "",
              metric: "none",
            }
          }
          metrics={metrics}
          onSave={saveGoal}
          onDelete={
            editing
              ? () => {
                  update((d) => ({ ...d, goals: d.goals.filter((x) => x.id !== editing.id) }));
                  setEditing(null);
                }
              : undefined
          }
          onClose={() => {
            setAdding(null);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function GoalForm({
  goal,
  metrics,
  onSave,
  onDelete,
  onClose,
}: {
  goal: Goal;
  metrics: MetricValues;
  onSave: (g: Goal) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [g, setG] = useState(goal);
  const options = METRICS.filter((m) => m.area === "any" || m.area === g.area);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (g.title.trim()) onSave({ ...g, title: g.title.trim() });
        }}
        className="w-full max-w-lg space-y-3 rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
      >
        <h2 className="font-semibold">
          {VISION_AREAS.find((a) => a.key === g.area)?.label} · {HORIZONS.find((h) => h.key === g.horizon)?.label}
        </h2>
        <input autoFocus className="input" placeholder="The goal, e.g. Land a skipper job in the BVI" value={g.title} onChange={(e) => setG({ ...g, title: e.target.value })} />
        <div>
          <label className="label">Track it with</label>
          <select
            className="input"
            value={g.metric}
            onChange={(e) => {
              const metric = e.target.value as Metric;
              setG({ ...g, metric, start: metric === "none" ? undefined : g.start ?? metrics[metric] });
            }}
          >
            {options.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
                {m.key !== "none" && metrics[m.key] !== undefined ? ` (now ${metrics[m.key]!.toLocaleString()})` : ""}
              </option>
            ))}
          </select>
        </div>
        {g.metric !== "none" && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Target</label>
              <input type="number" className="input" value={g.target ?? ""} onChange={(e) => setG({ ...g, target: e.target.value === "" ? undefined : Number(e.target.value) })} />
            </div>
            <div>
              <label className="label">Starting from</label>
              <input type="number" className="input" value={g.start ?? ""} onChange={(e) => setG({ ...g, start: e.target.value === "" ? undefined : Number(e.target.value) })} />
            </div>
          </div>
        )}
        <div className="flex items-center justify-between pt-1">
          {onDelete ? (
            <button type="button" onClick={onDelete} className="text-sm text-red-600 hover:underline">
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
