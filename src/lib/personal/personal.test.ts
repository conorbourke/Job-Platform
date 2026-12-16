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
import { buildPlan, defaultFitness, PROTECTED_DAYS, upsertWeight } from "./fitness";
import { daysLeft, defaultPrivacy, erasureEmail } from "./privacy";
import { isStoreName } from "./store";
import { columnCards, moveCard, type Card } from "./todo";
import { progress, type Goal } from "./vision";

describe("fitness plan", () => {
  const f = defaultFitness("2026-12-16");
  const plan = buildPlan(f.profile);

  it("is 60 days from tomorrow and reaches the goal", () => {
    expect(plan.days).toHaveLength(60);
    expect(plan.days[0].date).toBe("2026-12-17");
    expect(plan.endDate).toBe("2027-02-14");
    expect(plan.finalLb).toBeLessThanOrEqual(165);
    expect(plan.finalLb).toBeGreaterThan(163); // doesn't over-restrict
  });

  it("alternates fast/eat, never fasts on holidays, and keeps eat days sensible", () => {
    for (const d of plan.days) {
      if (PROTECTED_DAYS.includes(d.date.slice(5))) expect(d.type).toBe("holiday");
    }
    const normal = plan.days.filter((d) => d.type !== "holiday");
    for (let i = 1; i < normal.length; i++) {
      const prev = plan.days.indexOf(normal[i - 1]);
      const cur = plan.days.indexOf(normal[i]);
      if (cur === prev + 1) expect(normal[i].type).not.toBe(normal[i - 1].type);
    }
    expect(plan.days.filter((d) => d.type === "fast").every((d) => d.kcal === 500)).toBe(true);
    expect(plan.eatKcal).toBeGreaterThanOrEqual(1600);
    expect(plan.eatKcal).toBeLessThanOrEqual(plan.maintenanceAtStart);
  });

  it("adds 36-hour fasts only when the goal is otherwise out of reach", () => {
    expect(plan.extendedFasts).toBe(0);
    const hard = buildPlan({ ...f.profile, goalLb: 158 });
    expect(hard.extendedFasts).toBeGreaterThan(0);
    expect(hard.days.filter((d) => d.type === "extended").every((d) => d.kcal === 0)).toBe(true);
  });

  it("keeps one weight per day", () => {
    const w = upsertWeight(upsertWeight([], { date: "2026-12-17", lb: 180 }), { date: "2026-12-17", lb: 179.6 });
    expect(w).toEqual([{ date: "2026-12-17", lb: 179.6 }]);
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
