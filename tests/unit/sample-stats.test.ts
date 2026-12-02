/**
 * Sample figures for a demo account (server/sampleStats.ts).
 *
 * What must hold: the figures are fixed by the account and the calendar, every
 * card adds up to the same totals, the response says it is a sample, and the
 * account's own real figures never leak through underneath.
 */
import { describe, it, expect } from "vitest";
import type { CreatorDashboard, DashboardVideoRow } from "../../shared/creatorDashboard";
import { bucketKeys, bucketUnit, buildTotals, emptyFacts, previousWindow } from "../../server/creatorDashboard";
import { apportion, dayFigures, figuresBetween, hourFigures, sampleAllTime, sampleDashboard, unit } from "../../server/sampleStats";

const DAY = 86_400_000;
const NOW = new Date("2026-12-02T10:30:00Z");

function video(id: string, title: string): DashboardVideoRow {
  return {
    videoId: id, title, thumbnailUrl: `https://img.test/${id}.jpg`, creatorName: null, category: "travel",
    views: 3, clicks: 1, ctr: 33.3, avgViewSeconds: 4, reposts: 0,
    sales: { own: 0, publisher: 0, brand: 0, total: 0 }, grossCents: 0, commissionCents: 0,
  };
}

/** What the real dashboard returns for an account with almost nothing on it. */
function real(from: Date, to: Date, over: Partial<CreatorDashboard> = {}): CreatorDashboard {
  const prev = previousWindow(from, to);
  const bucket = bucketUnit(from, to);
  const totals = buildTotals([emptyFacts()], 3);
  return {
    audience: "creator",
    period: { from: from.toISOString(), to: to.toISOString(), previousFrom: prev.from.toISOString(), previousTo: prev.to.toISOString(), bucket },
    currency: "usd",
    fx: { date: null, approximate: true },
    category: null,
    videoCount: 3,
    current: totals,
    previous: totals,
    series: bucketKeys(from, to, bucket).map((t) => ({ t, views: 0, clicks: 0, sales: 0, grossCents: 0 })),
    videos: [video("a", "Lyon weekend"), video("b", "Chateau stay"), video("c", "Paris in a day")],
    payouts: { totalCents: 0, paidCents: 0, upcomingCents: 0, bonusCents: 0, hotelCents: 0, allUpcomingCents: 0, upcomingList: [], holdDays: 30 },
    topProducts: [],
    viewSources: { totalViews: 0, referrers: [], countries: [] },
    ...over,
  };
}

const monthToDate = () => real(new Date("2026-12-01T00:00:00Z"), NOW);
const last30 = () => real(new Date(NOW.getTime() - 30 * DAY), NOW);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("fixed numbers", () => {
  it("unit() is the same for the same key, in [0, 1), and differs between keys", () => {
    expect(unit("u1:creator:20424:v")).toBe(unit("u1:creator:20424:v"));
    const xs = Array.from({ length: 200 }, (_, i) => unit(`k${i}`));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(new Set(xs.map((x) => x.toFixed(6))).size).toBeGreaterThan(190);
  });

  it("apportion() splits a whole number exactly, and gives nothing to a zero weight", () => {
    expect(sum(apportion(101, [3, 2, 1]))).toBe(101);
    expect(apportion(7, [1, 0, 1])[1]).toBe(0);
    expect(apportion(0, [1, 2])).toEqual([0, 0]);
    expect(apportion(5, [0, 0])).toEqual([0, 0]);
    expect(apportion(10, [1, 1, 1])).toEqual([4, 3, 3]);
  });
});

describe("a day and its hours", () => {
  const seed = { userId: "u1", audience: "creator" as const, today: Math.floor(NOW.getTime() / DAY) };

  it("a day's 24 hours add up to the day, for every figure", () => {
    for (let d = seed.today - 40; d <= seed.today; d++) {
      const day = dayFigures(seed, d);
      const hours = hourFigures(seed, d);
      expect(hours).toHaveLength(24);
      expect(sum(hours.map((h) => h.views))).toBe(day.views);
      expect(sum(hours.map((h) => h.clicks))).toBe(day.clicks);
      expect(sum(hours.map((h) => h.sales))).toBe(day.sales);
      expect(sum(hours.map((h) => h.grossCents))).toBe(day.grossCents);
      expect(sum(hours.map((h) => h.commissionCents))).toBe(day.commissionCents);
    }
  });

  it("the figures are believable: clicks under views, sales under clicks, money only with a sale", () => {
    for (let d = seed.today - 60; d <= seed.today; d++) {
      const f = dayFigures(seed, d);
      expect(f.views).toBeGreaterThan(2000);
      expect(f.clicks).toBeLessThan(f.views * 0.06);
      expect(f.sales).toBeLessThan(f.clicks * 0.06);
      expect(f.grossCents).toBe(f.sales === 0 ? 0 : f.grossCents);
      expect(f.commissionCents).toBe(Math.round(f.grossCents * 0.12));
      for (const h of hourFigures(seed, d)) if (h.sales === 0) expect(h.grossCents + h.commissionCents).toBe(0);
    }
  });

  it("two windows side by side add up to the window that covers both", () => {
    const a = (seed.today - 9) * DAY + 5 * 3_600_000;
    const b = (seed.today - 4) * DAY + 13 * 3_600_000;
    const c = NOW.getTime();
    const whole = figuresBetween(seed, a, c);
    const left = figuresBetween(seed, a, b);
    const right = figuresBetween(seed, b, c);
    expect(left.views + right.views).toBe(whole.views);
    expect(left.sales + right.sales).toBe(whole.sales);
    expect(left.grossCents + right.grossCents).toBe(whole.grossCents);
  });

  it("an empty or backwards window is nothing", () => {
    expect(figuresBetween(seed, NOW.getTime(), NOW.getTime()).views).toBe(0);
    expect(figuresBetween(seed, NOW.getTime(), NOW.getTime() - DAY).views).toBe(0);
  });

  it("another account gets other numbers", () => {
    expect(dayFigures({ ...seed, userId: "u2" }, seed.today - 3).views).not.toBe(dayFigures(seed, seed.today - 3).views);
  });
});

describe("the sample dashboard", () => {
  it("says it is a sample, and keeps what is true about the account", () => {
    const r = last30();
    const d = sampleDashboard(r, "u1", [], NOW);
    expect(d.sample).toBe(true);
    expect(d.audience).toBe("creator");
    expect(d.period).toEqual(r.period);
    expect(d.currency).toBe("usd");
    expect(d.videos.map((v) => v.videoId).sort()).toEqual(["a", "b", "c"]);
    expect(d.videos.find((v) => v.videoId === "b")).toMatchObject({ title: "Chateau stay", thumbnailUrl: "https://img.test/b.jpg" });
  });

  it("none of the account's own figures come through", () => {
    const d = sampleDashboard(last30(), "u1", [], NOW);
    // The real rows had 3 views and 1 click each.
    expect(d.videos.every((v) => v.views !== 3)).toBe(true);
    expect(d.current.views).toBeGreaterThan(100_000);
  });

  it("is the same every time it is asked", () => {
    expect(sampleDashboard(last30(), "u1", ["Silk scarf"], NOW)).toEqual(sampleDashboard(last30(), "u1", ["Silk scarf"], NOW));
  });

  it("the chart, the totals and the video rows all add up to each other", () => {
    for (const r of [last30(), monthToDate(), real(new Date(NOW.getTime() - DAY), NOW)]) {
      const d = sampleDashboard(r, "u1", [], NOW);
      expect(sum(d.series.map((p) => p.views))).toBe(d.current.views);
      expect(sum(d.series.map((p) => p.clicks))).toBe(d.current.clicks);
      expect(sum(d.series.map((p) => p.sales))).toBe(d.current.sales.total);
      expect(sum(d.series.map((p) => p.grossCents))).toBe(d.current.grossCents);
      expect(sum(d.videos.map((v) => v.views))).toBe(d.current.views);
      expect(sum(d.videos.map((v) => v.clicks))).toBe(d.current.clicks);
      expect(sum(d.videos.map((v) => v.sales.total))).toBe(d.current.sales.total);
      expect(sum(d.videos.map((v) => v.grossCents))).toBe(d.current.grossCents);
      expect(sum(d.videos.map((v) => v.commissionCents))).toBe(d.current.commissionCents);
      expect(d.current.sales.own + d.current.sales.publisher + d.current.sales.brand).toBe(d.current.sales.total);
    }
  });

  it("no video has money without a sale, and the best seller is first", () => {
    const d = sampleDashboard(last30(), "u1", [], NOW);
    for (const v of d.videos) if (v.sales.total === 0) expect(v.grossCents + v.commissionCents).toBe(0);
    expect(d.videos[0].grossCents).toBeGreaterThanOrEqual(d.videos[1].grossCents);
  });

  it("the rates are ones a person would believe", () => {
    const d = sampleDashboard(last30(), "u1", [], NOW);
    expect(d.current.ctr).toBeGreaterThan(3);
    expect(d.current.ctr).toBeLessThan(5);
    expect(d.current.conversionRate).toBeGreaterThan(2);
    expect(d.current.conversionRate).toBeLessThan(5);
    expect(d.current.avg.orderValueCents).toBeGreaterThan(8000);
    expect(d.current.avg.orderValueCents).toBeLessThan(14000);
    expect(d.current.avgCompletionPct).toBeGreaterThan(40);
    expect(d.current.avgCompletionPct).toBeLessThanOrEqual(100);
  });

  it("every period shows steady growth on the one before, never a fall", () => {
    const periods = [last30(), monthToDate(), real(new Date(NOW.getTime() - DAY), NOW), real(new Date(NOW.getTime() - 7 * DAY), NOW), real(new Date("2026-12-02T00:00:00Z"), NOW)];
    for (const r of periods) {
      const d = sampleDashboard(r, "u1", [], NOW);
      for (const pick of [(t: typeof d.current) => t.views, (t: typeof d.current) => t.clicks, (t: typeof d.current) => t.grossCents, (t: typeof d.current) => t.commissionCents]) {
        expect(pick(d.current)).toBeGreaterThan(pick(d.previous));
        expect(pick(d.current)).toBeLessThan(pick(d.previous) * 1.45);
      }
      expect(d.current.ctr).toBeGreaterThanOrEqual(d.previous.ctr);
    }
  });

  it("this month so far is part of the last 30 days, not more than it", () => {
    const month = sampleDashboard(monthToDate(), "u1", [], NOW);
    const thirty = sampleDashboard(last30(), "u1", [], NOW);
    expect(month.current.views).toBeGreaterThan(0);
    expect(month.current.views).toBeLessThan(thirty.current.views);
  });

  it("a period that ends in the future stops at now", () => {
    const d = sampleDashboard(real(new Date("2026-12-01T00:00:00Z"), new Date("2026-12-05T00:00:00Z")), "u1", [], NOW);
    expect(d.series.filter((p) => p.t > "2026-12-02").every((p) => p.views === 0)).toBe(true);
    expect(d.current.views).toBe(sampleDashboard(monthToDate(), "u1", [], NOW).current.views);
  });

  it("payouts: paid plus upcoming is the total, with hotel stays a part of it", () => {
    const d = sampleDashboard(last30(), "u1", [], NOW);
    const p = d.payouts!;
    expect(p.paidCents + p.upcomingCents).toBe(p.totalCents);
    expect(p.totalCents).toBeGreaterThanOrEqual(d.current.commissionCents);
    expect(p.hotelCents).toBeLessThan(p.totalCents);
    expect(p.holdDays).toBe(30);
    expect(sum(p.upcomingList.map((u) => u.amountCents))).toBe(p.allUpcomingCents);
    expect(p.upcomingList.every((u) => u.date >= "2026-12-02")).toBe(true);
  });

  it("a brand has no payouts card, as on its real dashboard", () => {
    const d = sampleDashboard(real(new Date(NOW.getTime() - 30 * DAY), NOW, { audience: "brand", payouts: null }), "u1", [], NOW);
    expect(d.payouts).toBeNull();
    expect(d.sample).toBe(true);
  });

  it("a Publisher's sales are all through their own reposts, and they see no reposts", () => {
    const d = sampleDashboard(real(new Date(NOW.getTime() - 30 * DAY), NOW, { audience: "publisher" }), "u1", [], NOW);
    expect(d.current.sales.publisher).toBe(d.current.sales.total);
    expect(d.current.reposts).toBe(0);
  });

  it("best sellers carry the account's own product names, and add up to the sales", () => {
    const d = sampleDashboard(last30(), "u1", ["Silk scarf", "Silk scarf", " Weekend bag ", ""], NOW);
    expect(d.topProducts.map((p) => p.name)).toEqual(["Silk scarf", "Weekend bag"]);
    expect(sum(d.topProducts.map((p) => p.sales))).toBe(d.current.sales.total);
    expect(sampleDashboard(last30(), "u1", [], NOW).topProducts).toEqual([]);
  });

  it("where the views came from adds up to the views", () => {
    const d = sampleDashboard(last30(), "u1", [], NOW);
    expect(d.viewSources.totalViews).toBe(d.current.views);
    expect(sum(d.viewSources.referrers.map((r) => r.views))).toBe(d.current.views);
    expect(sum(d.viewSources.countries.map((r) => r.views))).toBe(d.current.views);
  });

  it("one category is a part of the whole", () => {
    const all = sampleDashboard(last30(), "u1", [], NOW);
    const travel = sampleDashboard(real(new Date(NOW.getTime() - 30 * DAY), NOW, { category: "travel" }), "u1", [], NOW);
    expect(travel.current.views).toBeLessThan(all.current.views * 0.6);
    expect(travel.current.views).toBeGreaterThan(all.current.views * 0.2);
    expect(sum(travel.series.map((p) => p.views))).toBe(travel.current.views);
  });

  it("an account with no videos still has totals, and an empty list", () => {
    const d = sampleDashboard(real(new Date(NOW.getTime() - 30 * DAY), NOW, { videos: [], videoCount: 0 }), "u1", [], NOW);
    expect(d.videos).toEqual([]);
    expect(d.current.views).toBeGreaterThan(100_000);
    expect(sum(d.series.map((p) => p.views))).toBe(d.current.views);
  });

  it("euros and pounds are converted, not just relabelled", () => {
    const usd = sampleDashboard(last30(), "u1", [], NOW);
    const eur = sampleDashboard(real(new Date(NOW.getTime() - 30 * DAY), NOW, { currency: "eur" }), "u1", [], NOW);
    expect(eur.current.grossCents).toBeLessThan(usd.current.grossCents);
    expect(eur.current.views).toBe(usd.current.views);
    expect(sum(eur.series.map((p) => p.grossCents))).toBe(eur.current.grossCents);
    expect(sum(eur.videos.map((v) => v.commissionCents))).toBe(eur.current.commissionCents);
  });
});

describe("the all-time block", () => {
  it("is labelled, adds up, and matches the dashboard's own figures", () => {
    const a = sampleAllTime("u1", "creator", NOW);
    expect(a.sample).toBe(true);
    expect(a.totalClicks).toBeLessThan(a.totalViews);
    expect(a.salesVolumeValue).toBe(a.totalRevenue);
    expect(a.viewsByDay).toHaveLength(90);
    expect(a.viewsByDay[89].date).toBe("2026-12-02");
    expect(a.viewsByHour).toHaveLength(24);
    expect(sum(a.topCountries.map((c) => c.views))).toBe(a.totalViews);
    expect(sum(a.deviceBreakdown.map((d) => d.percentage))).toBe(100);
    // All time covers more than the last 30 days of the same figures.
    expect(a.totalViews).toBeGreaterThan(sampleDashboard(last30(), "u1", [], NOW).current.views);
    expect(a.embedTraces).toEqual([]);
  });
});
