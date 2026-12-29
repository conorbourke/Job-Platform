import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { snapshotTotal, monthLabel } from "@/lib/personal/finance";
import { actualsFrom, buildPlan, latestWeight } from "@/lib/personal/fitness";
import { eur, loadEverything } from "@/lib/personal/metrics";
import { columnCards, COLUMNS } from "@/lib/personal/todo";
import { accountStats } from "@/lib/personal/accounts";
import { defaultPrivacy, privacyStats, withDirectory, type PrivacyData } from "@/lib/personal/privacy";
import { loadStore } from "@/lib/personal/store";
import { HORIZONS, progress, VISION_AREAS } from "@/lib/personal/vision";

export const metadata = { title: "Home" };
export const dynamic = "force-dynamic";

function Card({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <section className="card flex flex-col p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        <Link href={href} className="text-xs font-medium text-accent-600 hover:underline">
          Open →
        </Link>
      </div>
      <div className="flex-1 text-sm">{children}</div>
    </section>
  );
}

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const all = await loadEverything(supabase, user.id, { live: true });
  const { today, todo, finance, fitness, vision, metrics } = all;
  const weekAhead = new Date(`${today}T00:00:00`);
  weekAhead.setDate(weekAhead.getDate() + 7);

  const [{ count: toApply }, { data: interviews }, privacy] = await Promise.all([
    supabase.from("applications").select("id", { count: "exact", head: true }).eq("status", "draft"),
    supabase
      .from("interviews")
      .select("id, scheduled_at, application_id, applications(job_title)")
      .gte("scheduled_at", new Date().toISOString())
      .lte("scheduled_at", weekAhead.toISOString())
      .order("scheduled_at")
      .limit(3),
    loadStore<PrivacyData>(supabase, user.id, "privacy", defaultPrivacy),
  ]);
  const priv = privacyStats(withDirectory(privacy), today);
  const acct = accountStats(privacy.accounts ?? []);

  // Finance: change vs the last finished month.
  const finished = finance.snapshots.filter((s) => s.month < today.slice(0, 7));
  const prev = finished.at(-1);
  const change = prev ? all.netWorth - snapshotTotal(prev) : null;

  // Fitness: today in the plan.
  const plan = buildPlan(fitness.profile, actualsFrom(fitness));
  const day = plan.days.find((d) => d.date === today);
  const weight = latestWeight(fitness.weights);

  const doing = columnCards(todo.cards, "doing").slice(0, 4);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Good {greeting()}, Conor</h1>
        <p className="mt-1 text-sm text-neutral-500">
          {new Date(`${today}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Today's plan" href="/fitness">
          {day ? (
            <>
              <p className="text-2xl font-semibold">
                {day.type === "fast" ? "Fast day" : day.type === "extended" ? "36h fast" : day.type === "holiday" ? "Holiday" : "Eat day"}
                <span className="ml-2 text-base font-normal text-neutral-500">{day.kcal.toLocaleString()} kcal</span>
              </p>
              <p className="mt-1 text-neutral-500">
                Day {day.day} of {plan.days.length} · on plan you&apos;d be {day.projectedLb} lb tonight
              </p>
            </>
          ) : (
            <p className="text-neutral-500">
              {today < fitness.profile.startDate ? `Plan starts ${fitness.profile.startDate}.` : "Plan finished. Set a new one in Fitness."}
            </p>
          )}
          <p className="mt-3 text-neutral-600">
            Weight: <strong>{weight ? `${weight.lb} lb` : "not logged yet"}</strong> · goal {fitness.profile.goalLb} lb
          </p>
        </Card>

        <Card title="Net worth" href="/finance">
          <p className="text-2xl font-semibold">{eur(all.netWorth)}</p>
          <p className="mt-1 text-neutral-500">
            {all.pricesLive ? "Live prices" : `As of ${monthLabel(finance.snapshots.at(-1)?.month ?? today.slice(0, 7))}`}
            {change !== null && prev && (
              <span className={change >= 0 ? "text-green-700" : "text-red-600"}>
                {" "}
                · {change >= 0 ? "+" : ""}
                {eur(change)} vs {monthLabel(prev.month)}
              </span>
            )}
          </p>
        </Card>

        <Card title="To do" href="/todo">
          <div className="mb-3 flex gap-3 text-xs text-neutral-500">
            {COLUMNS.map((c) => (
              <span key={c.key}>
                {c.label}: <strong className="text-neutral-800">{columnCards(todo.cards, c.key).length}</strong>
              </span>
            ))}
          </div>
          {doing.length ? (
            <ul className="space-y-1">
              {doing.map((c) => (
                <li key={c.id} className="truncate">
                  ▸ {c.title}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-neutral-500">Nothing in progress.</p>
          )}
        </Card>

        <Card title="Jobs" href="/dashboard">
          <p>
            <strong>{toApply ?? 0}</strong> to apply for · <strong>{metrics.applications_month ?? 0}</strong> sent this month
          </p>
          {(interviews ?? []).length > 0 ? (
            <ul className="mt-2 space-y-1">
              {(interviews as unknown as { id: string; scheduled_at: string; applications: { job_title: string } | null }[]).map((iv) => (
                <li key={iv.id}>
                  📅 {new Date(iv.scheduled_at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{" "}
                  · {iv.applications?.job_title ?? "Interview"}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-neutral-500">No interviews in the next 7 days.</p>
          )}
        </Card>

        <Card title="Vision" href="/vision">
          {vision.goals.length === 0 ? (
            <p className="text-neutral-500">Set your month, year and 5-year goals.</p>
          ) : (
            <ul className="space-y-2">
              {vision.goals
                .filter((g) => g.horizon !== "five")
                .slice(0, 5)
                .map((g) => {
                  const p = progress(g, metrics[g.metric]);
                  return (
                    <li key={g.id}>
                      <div className="flex justify-between gap-2 text-xs">
                        <span className="truncate">
                          {VISION_AREAS.find((a) => a.key === g.area)?.emoji} {g.title}
                        </span>
                        <span className="shrink-0 text-neutral-400">{HORIZONS.find((h) => h.key === g.horizon)?.label}</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-neutral-100">
                        <div className="h-1.5 rounded-full bg-accent-600" style={{ width: `${Math.round((p ?? 0) * 100)}%` }} />
                      </div>
                    </li>
                  );
                })}
            </ul>
          )}
        </Card>

        <Card title="Privacy" href="/privacy">
          <p>
            <strong>{priv.requested}</strong> of {priv.covered} brokers asked · <strong>{priv.removed}</strong> removed
          </p>
          <ul className="mt-2 space-y-1 text-xs">
            {priv.toSend + priv.resend > 0 && <li className="text-amber-700">✉ {priv.toSend + priv.resend} removal requests due</li>}
            {priv.followup > 0 && <li className="text-red-600">⚠ {priv.followup} brokers overdue: send a follow-up</li>}
            {priv.newFindings > 0 && <li className="text-amber-700">🔎 {priv.newFindings} new places showing your details</li>}
            {acct.total > 0 && (
              <li className={acct.deleted === acct.total ? "text-green-700" : "text-neutral-600"}>
                🗑 {acct.deleted} of {acct.total} old accounts deleted
              </li>
            )}
            {priv.toSend + priv.resend + priv.followup + priv.newFindings === 0 && <li className="text-green-700">✓ Nothing due right now</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function greeting() {
  const h = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Europe/London" }));
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}
