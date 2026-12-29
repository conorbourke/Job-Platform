import { describe, expect, it } from "vitest";
import {
  categorise,
  defaultFinance,
  estimateSnapshot,
  mergeTxns,
  parseRevolutCsv,
  snapshotTotal,
  spendingByMonth,
  totalsByKind,
  withLiveSnapshot,
  type Txn,
} from "./finance";
import { actualsFrom, buildPlan, dayLog, defaultFitness, migrateFitness, planSheetRows, PROTECTED_DAYS, stepsFor, upsertLog, upsertWeight } from "./fitness";
import { daysLeft, defaultPrivacy, emailBatches, erasureEmail, markRequested, mergeFindings, privacyStats, siteDue, withDirectory } from "./privacy";
import { isStoreName } from "./store";
import { columnCards, moveCard, type Card } from "./todo";
import { migrateVision, progress, type Goal } from "./vision";

describe("fitness plan", () => {
  const f = defaultFitness("2026-12-17");
  const plan = buildPlan(f.profile);
  // The original 180 lb profile, to test the plan maths where the goal is reachable.
  const p180 = { ...f.profile, startLb: 180, startDate: "2026-12-17" };
  const plan180 = buildPlan(p180);

  it("starts today at 185 lb with that weigh-in logged", () => {
    expect(f.profile).toMatchObject({ startLb: 185, goalLb: 165, startDate: "2026-12-17", days: 60 });
    expect(f.weights).toEqual([{ date: "2026-12-17", lb: 185, source: "manual" }]);
    expect(plan.days).toHaveLength(60);
    expect(plan.endDate).toBe("2027-02-14");
  });

  it("reaches the goal when it's reachable, without over-restricting", () => {
    expect(plan180.finalLb).toBeLessThanOrEqual(165);
    expect(plan180.finalLb).toBeGreaterThan(163);
    expect(plan180.extendedFasts).toBe(0);
  });

  it("adds weekly 36-hour fasts when the goal is a stretch, and is honest when still short", () => {
    expect(plan.extendedFasts).toBeGreaterThan(0);
    expect(plan.days.filter((d) => d.type === "extended").every((d) => d.kcal === 0)).toBe(true);
    expect(plan.eatKcal).toBe(1600);
    expect(plan.finalLb).toBeGreaterThan(165); // 20 lb in 60 days at desk activity isn't reachable safely
    const longer = buildPlan({ ...f.profile, days: 75 });
    expect(longer.finalLb).toBeLessThanOrEqual(165);
  });

  it("alternates fast/eat, never fasts on holidays, and keeps eat days sensible", () => {
    for (const d of plan180.days) {
      if (PROTECTED_DAYS.includes(d.date.slice(5))) expect(d.type).toBe("holiday");
    }
    const normal = plan180.days.filter((d) => d.type !== "holiday");
    for (let i = 1; i < normal.length; i++) {
      const prev = plan180.days.indexOf(normal[i - 1]);
      const cur = plan180.days.indexOf(normal[i]);
      if (cur === prev + 1) expect(normal[i].type).not.toBe(normal[i - 1].type);
    }
    expect(plan180.days.filter((d) => d.type === "fast").every((d) => d.kcal === 500)).toBe(true);
    expect(plan180.eatKcal).toBeGreaterThanOrEqual(1600);
    expect(plan180.eatKcal).toBeLessThanOrEqual(plan180.maintenanceAtStart);
  });

  it("keeps one weight per day", () => {
    const w = upsertWeight(upsertWeight([], { date: "2026-12-17", lb: 180 }), { date: "2026-12-17", lb: 179.6 });
    expect(w).toEqual([{ date: "2026-12-17", lb: 179.6 }]);
  });

  it("moves an untouched 180 lb setup to 185 lb from 17 Dec, once", () => {
    const old = { ...f, profile: { ...p180, startDate: "2026-12-18" }, weights: [], migrations: undefined };
    const m = migrateFitness(old);
    expect(m.changed).toBe(true);
    expect(m.data.profile).toMatchObject({ startLb: 185, startDate: "2026-12-17" });
    expect(m.data.weights).toEqual([{ date: "2026-12-17", lb: 185, source: "manual" }]);
    expect(m.data.profile.days).toBe(74); // and runs to 28 Feb
    expect(migrateFitness(m.data).changed).toBe(false);
    // Hand-edited settings are left alone.
    const edited = migrateFitness({ ...old, profile: { ...old.profile, startLb: 190 } });
    expect(edited.data.profile.startLb).toBe(190);
  });

  it("stretches an untouched 60-day plan from 17 Dec to end on 28 Feb", () => {
    const saved = { ...f, profile: { ...f.profile, days: 60 }, migrations: ["start-185-2026-12-17"] };
    const m = migrateFitness(saved);
    expect(m.changed).toBe(true);
    expect(m.data.profile.days).toBe(74);
    expect(buildPlan(m.data.profile).endDate).toBe("2027-02-28");
    expect(migrateFitness(m.data).changed).toBe(false);
    // A length you set yourself is left alone.
    const custom = migrateFitness({ ...saved, profile: { ...saved.profile, days: 90 } });
    expect(custom.data.profile.days).toBe(90);
  });

  it("updates the seeded weight goals", () => {
    const v = migrateVision({
      goals: [
        { id: "fit-60", area: "fitness", horizon: "month", title: "old", metric: "weight_lb", target: 175, start: 180 },
        { id: "fit-yr", area: "fitness", horizon: "year", title: "Reach and hold 165 lb", metric: "weight_lb", target: 165, start: 180 },
      ],
    });
    expect(v.changed).toBe(true);
    expect(v.data.goals[0]).toMatchObject({ target: 177, start: 185 });
    expect(v.data.goals[1].start).toBe(185);
    expect(migrateVision(v.data).changed).toBe(false);
  });
});

describe("logging actual days", () => {
  const f = defaultFitness("2026-12-17");

  it("moves the fast to the next day when you eat on a planned fast day", () => {
    const before = buildPlan(f.profile);
    expect(before.days.slice(0, 3).map((d) => d.type)).toEqual(["fast", "eat", "fast"]);
    const logs = upsertLog([], { date: "2026-12-17", type: "eat", meals: [] });
    const after = buildPlan(f.profile, actualsFrom({ logs }));
    expect(after.days.slice(0, 4).map((d) => [d.type, d.overridden])).toEqual([
      ["eat", true],
      ["fast", false],
      ["eat", false],
      ["fast", false],
    ]);
  });

  it("uses logged calories for the projection", () => {
    const logs = upsertLog([], {
      date: "2026-12-17",
      meals: [
        { id: "a", name: "Big lunch", kcal: 1500 },
        { id: "b", name: "Dinner", kcal: 1200 },
      ],
    });
    const plan = buildPlan(f.profile, actualsFrom({ logs }));
    const day1 = plan.days[0];
    expect(day1.eatenKcal).toBe(2700);
    expect(day1.projectedLb).toBeGreaterThan(185); // ate above maintenance
    expect(day1.kcal).toBe(500); // target unchanged
  });

  it("keeps logs tidy and finds steps from either source", () => {
    let logs = upsertLog([], { date: "2026-12-18", meals: [], steps: 9000 });
    expect(dayLog(logs, "2026-12-18").steps).toBe(9000);
    logs = upsertLog(logs, { date: "2026-12-18", meals: [] });
    expect(logs).toEqual([]);
    expect(stepsFor({ logs: [], daily: [{ date: "2026-12-18", steps: 4321 }] }, "2026-12-18")).toBe(4321);
    expect(stepsFor({ logs: [{ date: "2026-12-18", meals: [], steps: 10 }], daily: [{ date: "2026-12-18", steps: 4321 }] }, "2026-12-18")).toBe(10);
  });

  it("puts meals and steps in the spreadsheet", () => {
    const logs = upsertLog([], { date: "2026-12-17", type: "eat", meals: [{ id: "a", name: "Porridge", kcal: 300 }], steps: 7000 });
    const data = { ...f, logs };
    const rows = planSheetRows(buildPlan(f.profile, actualsFrom(data)), data);
    expect(rows[0]).toMatchObject({ Type: "Eat (changed)", "Eaten (kcal)": 300, Steps: 7000, "Meals eaten": "Porridge (300)" });
    expect(rows[1].Type).toBe("Fast (500 kcal)");
  });
});

describe("finance seed", () => {
  const f = defaultFinance();
  const total = (m: string) => snapshotTotal(f.snapshots.find((s) => s.month === m)!);

  it("matches the spreadsheet totals", () => {
    expect(total("2024-10")).toBe(213780);
    expect(total("2024-11")).toBe(256219);
    expect(total("2025-02")).toBe(210338);
    expect(total("2025-09")).toBe(246950);
    expect(total("2025-10")).toBe(231760);
    expect(total("2026-08")).toBe(150865);
    expect(total("2026-10")).toBe(145440);
    expect(f.snapshots).toHaveLength(25);
    expect(f.pending?.estimateMonth?.month).toBe("2026-11");
  });

  it("estimates a month from price moves, keeping cash", () => {
    const oct = f.snapshots.at(-1)!;
    const nov = estimateSnapshot(oct, "2026-11", { crypto: 1.1, equities: 0.9, gold: 1 });
    expect(nov).toMatchObject({ month: "2026-11", cash: 6300, crypto: 141570, equities: 8415, gold: 1090, estimate: true });
  });

  it("keeps the current month live but never overwrites a hand-typed month", () => {
    const totals = { cash: 100, crypto: 200, equity: 300, gold: 0 };
    const live = withLiveSnapshot(f.snapshots, "2026-12", totals);
    expect(live.at(-1)).toMatchObject({ month: "2026-12", cash: 100, crypto: 200, equities: 300, live: true });
    const typed = withLiveSnapshot(f.snapshots, "2026-10", totals);
    expect(typed.find((s) => s.month === "2026-10")?.cash).toBe(6300);
  });

  it("values holdings from prices, falling back to saved values", () => {
    const t = totalsByKind(
      [
        { id: "c", name: "Cash", kind: "cash", value: 50 },
        { id: "b", name: "BTC", kind: "crypto", quantity: 2, value: 1 },
        { id: "i", name: "IREN", kind: "equity", value: 70 },
      ],
      { b: 10 }
    );
    expect(t).toEqual({ cash: 50, crypto: 20, equity: 70, gold: 0 });
  });
});

describe("Revolut import", () => {
  const csv = `Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-11-02 10:00:00,2026-11-03 09:00:00,Tesco Stores,-42.50,0.00,EUR,COMPLETED,100
CARD_PAYMENT,Current,2026-11-04 10:00:00,2026-11-04 10:05:00,"Deliveroo, Belfast",-18.20,0.00,GBP,COMPLETED,80
TOPUP,Current,2026-11-05 10:00:00,2026-11-05 10:00:00,Top-Up by *1234,500.00,0.00,EUR,COMPLETED,580
CARD_PAYMENT,Current,2026-11-06 10:00:00,,Netflix,-12.99,0.00,EUR,PENDING,
TRANSFER,Current,2026-12-01 10:00:00,2026-12-01 10:00:00,To John,-50.00,0.00,EUR,COMPLETED,530`;

  it("parses completed rows, quoted fields and categories", () => {
    const r = parseRevolutCsv(csv);
    expect(r.skipped).toBe(1);
    expect(r.rows.map((x) => [x.date, x.description, x.originalAmount, x.category])).toEqual([
      ["2026-11-03", "Tesco Stores", -42.5, "Groceries"],
      ["2026-11-04", "Deliveroo, Belfast", -18.2, "Eating out"],
      ["2026-11-05", "Top-Up by *1234", 500, "Top-ups"],
      ["2026-12-01", "To John", -50, "Transfers"],
    ]);
    expect(() => parseRevolutCsv("a,b\n1,2")).toThrow(/Revolut/);
  });

  it("totals spending per month, ignoring money moves, and skips duplicates", () => {
    const txns: Txn[] = parseRevolutCsv(csv).rows.map((r, i) => ({ ...r, id: String(i), amount: r.originalAmount }));
    const by = spendingByMonth(txns);
    expect(Object.fromEntries(by.get("2026-11")!)).toEqual({ Groceries: 42.5, "Eating out": 18.2 });
    expect(by.has("2026-12")).toBe(false);
    const again = mergeTxns(txns, txns.map((t) => ({ ...t, id: `x${t.id}` })));
    expect(again.added).toBe(0);
    expect(categorise("UBER *TRIP", "CARD_PAYMENT")).toBe("Transport");
    expect(categorise("Uber Eats", "CARD_PAYMENT")).toBe("Eating out");
  });
});

describe("to do board", () => {
  const card = (id: string, column: Card["column"], order: number): Card => ({ id, title: id, column, area: "work", order, created_at: "" });
  const cards = [card("a", "todo", 0), card("b", "todo", 1), card("c", "doing", 0)];

  it("moves a card before another and renumbers", () => {
    const next = moveCard(cards, "c", "todo", "b", "now");
    expect(columnCards(next, "todo").map((c) => c.id)).toEqual(["a", "c", "b"]);
    expect(columnCards(next, "doing")).toEqual([]);
  });

  it("stamps completion and clears it when reopened", () => {
    const done = moveCard(cards, "a", "done", null, "2026-12-16T10:00:00Z");
    expect(done.find((c) => c.id === "a")?.done_at).toBe("2026-12-16T10:00:00Z");
    const reopened = moveCard(done, "a", "todo", null, "later");
    expect(reopened.find((c) => c.id === "a")?.done_at).toBeUndefined();
  });
});

describe("vision progress", () => {
  const g = (p: Partial<Goal>): Goal => ({ id: "g", area: "fitness", horizon: "year", title: "x", metric: "weight_lb", ...p });
  it("handles lower-is-better and higher-is-better goals", () => {
    expect(progress(g({ target: 165, start: 180 }), 172.5)).toBeCloseTo(0.5);
    expect(progress(g({ target: 165, start: 180 }), 164)).toBe(1);
    expect(progress(g({ metric: "net_worth", area: "finance", target: 200000, start: 100000 }), 150000)).toBeCloseTo(0.5);
    expect(progress(g({ metric: "none", done: true }), undefined)).toBe(1);
    expect(progress(g({ target: undefined }), 170)).toBeNull();
  });
});

describe("privacy", () => {
  it("tracks the one-month deadline and writes the GDPR request", () => {
    const site = { ...defaultPrivacy().sites[3], status: "requested" as const, requestedAt: "2026-11-01" };
    expect(daysLeft(site, "2026-11-21")).toBe(10);
    expect(daysLeft(site, "2026-12-05")).toBe(-4);
    const mail = erasureEmail(site, { fullName: "Jane Doe", emails: "a@x.com, b@y.com", location: "Belfast" });
    expect(mail.subject).toMatch(/Article 17/);
    expect(mail.body).toContain("Email address(es): a@x.com, b@y.com");
    expect(mail.body).toContain("within one month");
  });

  it("only allows known store names", () => {
    expect(isStoreName("finance")).toBe(true);
    expect(isStoreName("../secrets")).toBe(false);
  });
});

describe("privacy service", () => {
  const profile = { fullName: "Jane Doe", emails: "jane@example.com", address: "1 Main St, Belfast" };

  it("adds the broker directory and fills routes without losing your progress", () => {
    const old = {
      profile,
      sites: [
        { id: "zoominfo", name: "ZoomInfo (B2B contact data)", url: "https://www.zoominfo.com/", category: "marketing" as const, status: "requested" as const, requestedAt: "2026-12-01" },
        { id: "custom", name: "Old forum", url: "https://forum.example.com/u/jane", category: "other" as const, status: "found" as const },
      ],
    };
    const merged = withDirectory(old);
    const zi = merged.sites.find((s) => s.id === "zoominfo")!;
    expect(zi).toMatchObject({ status: "requested", requestedAt: "2026-12-01", privacyEmail: "privacy@zoominfo.com", category: "b2b", fromDirectory: true });
    expect(merged.sites.find((s) => s.id === "custom")?.status).toBe("found");
    expect(merged.sites.some((s) => s.id === "transunion-uk")).toBe(true);
    expect(withDirectory(merged).sites).toHaveLength(merged.sites.length); // idempotent
  });

  it("knows what's due: send, re-send after 60 days, follow-up after a month", () => {
    const base = { id: "x", name: "X", url: "https://x.com", category: "b2b" as const, privacyEmail: "p@x.com" };
    expect(siteDue({ ...base, status: "to_check" }, "2026-12-29")).toBe("send");
    expect(siteDue({ ...base, status: "requested", requestedAt: "2026-12-10" }, "2026-12-29")).toBeNull();
    expect(siteDue({ ...base, status: "requested", requestedAt: "2026-11-20" }, "2026-12-29")).toBe("followup");
    expect(siteDue({ ...base, status: "requested", requestedAt: "2026-11-20", followedUpAt: "2026-12-22" }, "2026-12-29")).toBeNull();
    expect(siteDue({ ...base, status: "removed", requestedAt: "2026-10-20" }, "2026-12-29")).toBe("resend");
    expect(siteDue({ ...base, status: "not_found" }, "2026-12-29")).toBeNull();
    expect(siteDue({ ...base, status: "removed", oneOff: true, requestedAt: "2026-01-01" }, "2026-12-29")).toBeNull();
  });

  it("batches brokers into BCC Gmail drafts addressed to you", () => {
    const sites = Array.from({ length: 20 }, (_, i) => ({
      id: `b${i}`,
      name: `B${i}`,
      url: `https://b${i}.com`,
      category: "b2b" as const,
      status: "to_check" as const,
      privacyEmail: `privacy@b${i}.com`,
    }));
    const batches = emailBatches(sites, profile, "erasure");
    expect(batches.map((b) => b.count)).toEqual([15, 5]);
    const q = new URL(batches[0].url).searchParams;
    expect(q.get("to")).toBe("jane@example.com");
    expect(q.get("bcc")?.split(",")).toHaveLength(15);
    expect(q.get("body")).toContain("Article 17");
    expect(q.get("body")).toContain("Address: 1 Main St, Belfast");
    const after = markRequested(sites, batches[0].ids, "2026-12-29");
    expect(after.filter((s) => s.status === "requested")).toHaveLength(15);
    expect(after[0].timesRequested).toBe(1);
  });

  it("merges scan findings: flags known sites, adds new ones once", () => {
    const data = withDirectory({ profile, sites: [] });
    const r = mergeFindings(
      data,
      [
        { name: "192.com", url: "https://www.192.com/people/jane-doe", what: "Name and address" },
        { name: "Some Directory", url: "https://dir.example.org/jane" },
        { name: "Bad", url: "not a url" },
      ],
      "2026-12-29"
    );
    expect(r.found).toBe(2);
    expect(r.added).toBe(1);
    expect(r.data.sites.find((s) => s.id === "192")).toMatchObject({ status: "found", foundAt: "2026-12-29", url: "https://www.192.com/" });
    expect(r.data.sites.find((s) => s.id === "found-dir.example.org")?.status).toBe("found");
    expect(r.data.lastScan).toBe("2026-12-29");
    const again = mergeFindings(r.data, [{ name: "Some Directory", url: "https://dir.example.org/jane" }], "2026-12-30");
    expect(again.added).toBe(0);
    const stats = privacyStats(again.data, "2026-12-30");
    expect(stats.newFindings).toBe(2);
    expect(stats.covered).toBeGreaterThan(15);
  });
});
