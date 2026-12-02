/**
 * Sample figures for a demo account.
 *
 * The client, 2 Dec 2026: "Can you also add some hypothetical stats to the
 * Creator account that I use, for demos? Views, CTR, transactions, commission
 * value etc."
 *
 * An account with users.sample_stats switched on (Admin > Users) is shown
 * made-up numbers on its dashboard and Analytics page, over its own real
 * videos, so a demo does not open on a page of zeros. The rules:
 *
 *   - Nothing here is written anywhere. No event, order, commission, ledger or
 *     payout row is made, so the money pages (wallet, payouts, admin reports,
 *     the payout run) never see a sample figure. Only the two read-only
 *     dashboard endpoints call this file, and only for the signed-in account.
 *   - Every response made here says `sample: true`, and the pages label it.
 *   - The figures are fixed by the account and the calendar: the same account
 *     sees the same numbers on every card, page and refresh, with today's
 *     growing through the day. They come from one integer figure per hour,
 *     and every total is a sum of those, so the cards always add up.
 *
 * No database and no clock of its own: the callers pass `now`, and the tests
 * pin it.
 */
import type { CreatorDashboard, DashboardAudience, DashboardProduct, DashboardSeriesPoint, SalesBySource } from "@shared/creatorDashboard";
import {
  buildPayouts, buildTotals, emptyFacts, sortVideoRows, topSources,
  type PayoutRow, type VideoFacts,
} from "./creatorDashboard";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ── Fixed "random" numbers ───────────────────────────────────────────────────

/** A number in [0, 1) fixed by its key (FNV-1a, then a mix so near keys differ). */
export function unit(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * Split a whole number across weights, as whole numbers that add up to it
 * (largest remainder). Zero or negative weights get nothing.
 */
export function apportion(total: number, weights: number[]): number[] {
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sum = w.reduce((a, b) => a + b, 0);
  const whole = Math.max(0, Math.round(total));
  if (sum <= 0 || whole === 0) return w.map(() => 0);
  const exact = w.map((x) => (whole * x) / sum);
  const out = exact.map(Math.floor);
  let left = whole - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k].i] += 1;
  return out;
}

// ── One account's figures, hour by hour ──────────────────────────────────────

export interface Figures { views: number; clicks: number; sales: number; grossCents: number; commissionCents: number }
const zero = (): Figures => ({ views: 0, clicks: 0, sales: 0, grossCents: 0, commissionCents: 0 });
const add = (a: Figures, b: Figures) => {
  a.views += b.views; a.clicks += b.clicks; a.sales += b.sales; a.grossCents += b.grossCents; a.commissionCents += b.commissionCents;
};

/** Share of the order value that is commission, by whose dashboard it is. */
const COMMISSION: Record<DashboardAudience, number> = { creator: 0.12, publisher: 0.1, brand: 0.15 };
/** Sunday to Saturday: weekends run a little busier. */
const WEEK = [1.14, 0.94, 0.92, 0.95, 1.0, 1.07, 1.16];
/** How a day's activity falls across its 24 hours (UTC): quiet nights, a busy evening. */
const HOUR_SHAPE = [2, 1.5, 1.2, 1, 1, 1.3, 2, 3, 4, 4.6, 5, 5.4, 6, 5.8, 5.4, 5.2, 5.6, 6.4, 7.4, 8, 7.6, 6.4, 4.6, 3];

/** What sets one account's figures apart from another's. */
export interface SampleSeed { userId: string; audience: DashboardAudience; today: number }

/** A whole day's figures: about 220,000 views a month, a little higher each day. */
export function dayFigures(seed: SampleSeed, day: number): Figures {
  const k = `${seed.userId}:${seed.audience}:${day}`;
  const growth = Math.pow(1.0045, Math.max(-400, day - seed.today));
  const dow = new Date(day * DAY).getUTCDay();
  const views = Math.round(7400 * growth * WEEK[dow] * (0.86 + 0.28 * unit(`${k}:v`)));
  const clicks = Math.round(views * (0.036 + 0.01 * unit(`${k}:c`)));
  const sales = Math.round(clicks * (0.028 + 0.012 * unit(`${k}:s`)));
  // The day's average order, to the nearest 5 cents: about $88 to $132.
  const order = Math.round((8800 + 4400 * unit(`${k}:g`)) / 5) * 5;
  const grossCents = sales * order;
  return { views, clicks, sales, grossCents, commissionCents: Math.round(grossCents * COMMISSION[seed.audience]) };
}

const dayCache = new WeakMap<SampleSeed, Map<number, Figures[]>>();

/** A day's figures split over its 24 hours, adding up to the day exactly. */
export function hourFigures(seed: SampleSeed, day: number): Figures[] {
  let cache = dayCache.get(seed);
  if (!cache) { cache = new Map(); dayCache.set(seed, cache); }
  const hit = cache.get(day);
  if (hit) return hit;
  const d = dayFigures(seed, day);
  const jitter = HOUR_SHAPE.map((s, h) => s * (0.8 + 0.4 * unit(`${seed.userId}:${day}:${h}`)));
  const views = apportion(d.views, jitter);
  const clicks = apportion(d.clicks, views.map((v, h) => v * (0.8 + 0.4 * unit(`${seed.userId}:${day}:${h}:c`))));
  const sales = apportion(d.sales, clicks.map((c, h) => c * (0.6 + 0.8 * unit(`${seed.userId}:${day}:${h}:s`))));
  const order = d.sales > 0 ? d.grossCents / d.sales : 0;
  const commission = apportion(d.commissionCents, sales);
  const out = views.map((v, h) => ({ views: v, clicks: clicks[h], sales: sales[h], grossCents: sales[h] * order, commissionCents: commission[h] }));
  cache.set(day, out);
  return out;
}

/** The figures for every whole hour that starts in [from, to). */
export function figuresBetween(seed: SampleSeed, from: number, to: number): Figures {
  const total = zero();
  if (!(to > from)) return total;
  const firstHour = Math.ceil(from / HOUR);
  const lastHour = Math.ceil(to / HOUR) - 1; // the last hour that starts before `to`
  for (let day = Math.floor((firstHour * HOUR) / DAY); day * DAY <= lastHour * HOUR; day++) {
    const start = day * 24;
    if (firstHour <= start && lastHour >= start + 23) { add(total, dayFigures(seed, day)); continue; }
    const hours = hourFigures(seed, day);
    for (let h = Math.max(0, firstHour - start); h <= Math.min(23, lastHour - start); h++) add(total, hours[h]);
  }
  return total;
}

// ── The dashboard ────────────────────────────────────────────────────────────

/** Rough conversions, only so a sample account looks right in each currency. */
const PER_USD: Record<string, number> = { usd: 1, eur: 0.92, gbp: 0.79 };

const SOURCES: Record<DashboardAudience, [number, number, number]> = {
  creator: [0.58, 0.3, 0.12],
  brand: [0.46, 0.38, 0.16],
  // A Publisher's dashboard only counts what their own reposts did.
  publisher: [0, 1, 0],
};

function bySource(total: number, audience: DashboardAudience): SalesBySource {
  const [own, publisher, brand] = apportion(total, SOURCES[audience]);
  return { own, publisher, brand, total: own + publisher + brand };
}

/** One set of facts from a window's figures, for the totals when there are no videos to split over. */
function factsFor(f: Figures, k: string, audience: DashboardAudience, reposts: number, money: (c: number) => number): VideoFacts {
  const watchSessions = Math.round(f.views * (0.78 + 0.06 * unit(`${k}:ws`)));
  const watchSeconds = Math.round(watchSessions * (36 + 20 * unit(`${k}:sec`)));
  const [repostsByPublisher, repostsByBrand] = audience === "publisher" ? [0, 0] : apportion(reposts, [0.65, 0.35]);
  return {
    views: f.views,
    clicks: f.clicks,
    watchSessions,
    watchCompleted: Math.round(watchSessions * (0.28 + 0.12 * unit(`${k}:done`))),
    watchSeconds,
    watchVideoSeconds: Math.round(watchSeconds / (0.52 + 0.16 * unit(`${k}:len`))),
    repostsByBrand,
    repostsByPublisher,
    sales: bySource(f.sales, audience),
    grossCents: money(f.grossCents),
    commissionCents: money(f.commissionCents),
  };
}

/**
 * The same dashboard with sample figures in place of the account's own.
 * `real` supplies everything that is true (whose it is, the period, the
 * currency, the account's videos with their titles and pictures); `products`
 * are names from the account's own carousels, for the best-sellers card.
 */
export function sampleDashboard(real: CreatorDashboard, userId: string, products: string[] = [], now: Date = new Date()): CreatorDashboard {
  const audience = real.audience;
  const seed: SampleSeed = { userId, audience, today: Math.floor(now.getTime() / DAY) };
  const rate = PER_USD[real.currency] ?? 1;
  const money = (cents: number) => Math.round(cents * rate);
  // One category is a slice of the account: between a quarter and a half.
  const slice = real.category ? 0.25 + 0.3 * unit(`${userId}:cat:${real.category}`) : 1;
  const scaled = (f: Figures): Figures => {
    if (slice === 1) return f;
    const sales = Math.round(f.sales * slice);
    const order = f.sales > 0 ? f.grossCents / f.sales : 0;
    const gross = Math.round(sales * order);
    return { views: Math.round(f.views * slice), clicks: Math.round(f.clicks * slice), sales, grossCents: gross, commissionCents: Math.round(gross * COMMISSION[audience]) };
  };

  const from = Date.parse(real.period.from);
  const to = Math.min(Date.parse(real.period.to), now.getTime());
  const step = real.period.bucket === "hour" ? HOUR : DAY;

  // The chart: one point per bucket the real dashboard has, clipped to the
  // period. The period's totals are the chart added up, money included, so
  // the two can never disagree in any currency.
  const cur = zero();
  const series: DashboardSeriesPoint[] = real.series.map((p) => {
    const start = Date.parse(p.t.length === 10 ? `${p.t}T00:00:00Z` : `${p.t}:00:00Z`);
    const f = scaled(figuresBetween(seed, Math.max(start, from), Math.min(start + step, to)));
    const point = { t: p.t, views: f.views, clicks: f.clicks, sales: f.sales, grossCents: money(f.grossCents) };
    add(cur, { ...f, grossCents: point.grossCents, commissionCents: money(f.commissionCents) });
    return point;
  });
  /** `cur` is already in the dashboard's currency; earlier figures still need converting. */
  const asIs = (cents: number) => cents;
  // The period before: the same figures, a little lower, so every card shows
  // steady growth whatever the period. Taken from the real hours before, a
  // month that is two days old would be compared with a weekend and read as a
  // fall, which is not what a demo account is for.
  const kp = `${userId}:${audience}:prev`;
  // Each step down is a little steeper than the last, so the rates (clicks
  // per view, sales per click) rise with the totals instead of against them.
  const gViews = 0.09 + 0.09 * unit(`${kp}:v`);
  const gClicks = gViews + 0.01 + 0.04 * unit(`${kp}:c`);
  const gSales = gClicks + 0.01 + 0.04 * unit(`${kp}:s`);
  const prevSales = Math.round(cur.sales / (1 + gSales));
  const prevOrder = cur.sales > 0 ? (cur.grossCents / cur.sales) * (0.96 + 0.03 * unit(`${kp}:o`)) : 0;
  const prevGross = Math.round(prevSales * prevOrder);
  const prev: Figures = {
    views: Math.round(cur.views / (1 + gViews)),
    clicks: Math.round(cur.clicks / (1 + gClicks)),
    sales: prevSales,
    grossCents: prevGross,
    commissionCents: Math.round(prevGross * COMMISSION[audience]),
  };

  const days = Math.max(1, (to - from) / DAY);
  const k = `${userId}:${audience}:${real.period.from.slice(0, 10)}:${real.category ?? ""}`;
  const reposts = audience === "publisher" ? 0 : Math.round(days * (0.4 + 0.3 * unit(`${k}:rp`)) * slice);
  const prevReposts = Math.floor(reposts * 0.85);

  // Split the period over the account's videos: a few carry most of it.
  const order = [...real.videos].sort((a, b) => unit(`${userId}:rank:${a.videoId}`) - unit(`${userId}:rank:${b.videoId}`));
  const base = order.map((_, i) => 1 / Math.pow(i + 1, 1.1));
  const wiggle = (v: { videoId: string }, tag: string, lo: number, span: number) => lo + span * unit(`${userId}:${tag}:${v.videoId}`);
  const views = apportion(cur.views, base);
  const clicks = apportion(cur.clicks, order.map((v, i) => views[i] * wiggle(v, "c", 0.75, 0.5)));
  const sales = apportion(cur.sales, order.map((v, i) => clicks[i] * wiggle(v, "s", 0.6, 0.8)));
  const gross = apportion(cur.grossCents, order.map((v, i) => sales[i] * wiggle(v, "g", 0.85, 0.3)));
  const commission = apportion(cur.commissionCents, gross);
  const repostSplit = apportion(reposts, order.map((_, i) => (i < 6 ? 1 / (i + 1) : 0)));

  const facts: VideoFacts[] = order.map((v, i) => {
    const kv = `${userId}:${v.videoId}`;
    const f = factsFor({ views: views[i], clicks: clicks[i], sales: sales[i], grossCents: 0, commissionCents: 0 }, kv, audience, repostSplit[i], money);
    return { ...f, grossCents: gross[i], commissionCents: commission[i] };
  });
  const videoCount = order.length;
  const current = videoCount > 0
    ? buildTotals(facts, videoCount)
    : buildTotals([factsFor(cur, k, audience, reposts, asIs)], real.videoCount);
  const before = buildTotals([factsFor(prev, `${k}:prev`, audience, prevReposts, asIs)], Math.max(videoCount, real.videoCount));
  // How long people watched, a touch lower than now, like everything else.
  const prevAvgView = Math.max(0, Math.round(current.avgViewSeconds * 0.96));
  const previous = {
    ...before,
    avgViewSeconds: prevAvgView,
    watchSeconds: before.watchSessions * prevAvgView,
    avgCompletionPct: Math.max(0, current.avgCompletionPct - 2),
    completionRate: Math.max(0, Math.round((current.completionRate - 0.9) * 10) / 10),
  };

  const rows = sortVideoRows(order.map((v, i) => {
    const f = facts[i];
    return {
      ...v,
      views: f.views,
      clicks: f.clicks,
      ctr: f.views > 0 ? Math.round((f.clicks / f.views) * 1000) / 10 : 0,
      avgViewSeconds: f.watchSessions > 0 ? Math.round(f.watchSeconds / f.watchSessions) : 0,
      reposts: f.repostsByBrand + f.repostsByPublisher,
      sales: f.sales,
      grossCents: f.grossCents,
      commissionCents: f.commissionCents,
    };
  }));

  const names = Array.from(new Set(products.map((n) => n.trim()).filter(Boolean))).slice(0, 5);
  const share = [0.34, 0.24, 0.18, 0.14, 0.1].slice(0, names.length);
  const pSales = apportion(current.sales.total, share);
  const pGross = apportion(current.grossCents, share.map((s, i) => s * (0.85 + 0.3 * unit(`${userId}:pg:${i}`))));
  const pClicks = apportion(Math.round(current.clicks * 0.82), share.map((s, i) => s * (0.8 + 0.4 * unit(`${userId}:pc:${i}`))));
  const topProducts: DashboardProduct[] = names.map((name, i) => ({ key: `sample:${i}`, name, sales: pSales[i], grossCents: pSales[i] > 0 ? pGross[i] : 0, clicks: pClicks[i] }));

  const totalViews = current.views;
  const split = (labels: (string | null)[], weights: number[]) =>
    apportion(totalViews, weights).map((n, i) => ({ label: labels[i], n }));

  return {
    ...real,
    sample: true,
    fx: { date: real.fx.date, approximate: false },
    videoCount: Math.max(videoCount, real.videoCount),
    current,
    previous,
    series,
    videos: rows,
    payouts: real.payouts ? samplePayouts(seed, { from, to }, now, real.payouts.holdDays, money, slice === 1) : null,
    topProducts,
    viewSources: {
      totalViews,
      referrers: topSources(split(["instagram.com", "tiktok.com", null, "youtube.com", "pinterest.com"], [0.34, 0.27, 0.18, 0.12, 0.09]), totalViews),
      countries: topSources(split(["US", "GB", "FR", "DE", "AU"], [0.41, 0.19, 0.16, 0.13, 0.11]), totalViews),
    },
  };
}

/**
 * Paid and upcoming, from the same hourly figures: one line per hour that had
 * a sale, paid once it is past the hold and a week's payout run, and for a
 * creator a hotel stay every week or so that waits for its check-in.
 */
function samplePayouts(
  seed: SampleSeed, window: { from: number; to: number }, now: Date, holdDays: number,
  money: (c: number) => number, hotels: boolean,
) {
  const rows: PayoutRow[] = [];
  const paidBefore = now.getTime() - (holdDays + 7) * DAY;
  const firstDay = Math.floor(Math.min(window.from, now.getTime() - (holdDays + 14) * DAY) / DAY);
  for (let day = firstDay; day * DAY < now.getTime(); day++) {
    hourFigures(seed, day).forEach((f, h) => {
      const at = day * DAY + h * HOUR;
      if (f.commissionCents <= 0 || at >= now.getTime()) return;
      rows.push({ created_at: new Date(at), status: at < paidBefore ? "paid" : "pending", cents: f.commissionCents, currency: "usd", bonus: false });
    });
    if (hotels && seed.audience === "creator" && unit(`${seed.userId}:hotel:${day}`) < 0.16) {
      const at = day * DAY + 15 * HOUR;
      if (at >= now.getTime()) continue;
      const stay = 40_000 + Math.round(120_000 * unit(`${seed.userId}:stay:${day}`));
      const checkIn = at + Math.round(10 + 30 * unit(`${seed.userId}:in:${day}`)) * DAY;
      rows.push({
        created_at: new Date(at), status: checkIn + 7 * DAY < now.getTime() ? "paid" : "pending",
        cents: Math.round(stay * 0.05), currency: "usd", bonus: false, hotel: true, payableAt: new Date(checkIn),
      });
    }
  }
  return buildPayouts(rows, { from: new Date(window.from), to: new Date(window.to) }, now, (cents) => money(cents), holdDays);
}

// ── The Analytics page's "All time" block ────────────────────────────────────

export interface SampleAllTime {
  sample: true;
  totalViews: number; totalClicks: number; totalRevenue: number; averageCTR: number;
  topCountries: { country: string; views: number; avgSpend: number }[];
  deviceBreakdown: { device: string; percentage: number }[];
  viewsByDay: { date: string; views: number }[];
  viewsByHour: { hour: number; views: number }[];
  averageSpend: number; salesConversionRate: number; salesVolumeUnits: number; salesVolumeValue: number;
  embedTraces: never[];
}

/** All-time figures: the last 180 days of the same hourly figures, in US dollars. */
export function sampleAllTime(userId: string, audience: DashboardAudience, now: Date = new Date()): SampleAllTime {
  const today = Math.floor(now.getTime() / DAY);
  const seed: SampleSeed = { userId, audience, today };
  const all = figuresBetween(seed, (today - 180) * DAY, now.getTime());
  const viewsByDay = Array.from({ length: 90 }, (_, i) => {
    const day = today - 89 + i;
    return { date: new Date(day * DAY).toISOString().slice(0, 10), views: figuresBetween(seed, day * DAY, Math.min((day + 1) * DAY, now.getTime())).views };
  });
  const byHour = Array.from({ length: 24 }, () => 0);
  for (let day = today - 30; day < today; day++) hourFigures(seed, day).forEach((f, h) => { byHour[h] += f.views; });
  const dollars = (cents: number) => Math.round(cents) / 100;
  const spend = all.sales > 0 ? dollars(all.grossCents / all.sales) : 0;
  const countries = apportion(all.views, [0.41, 0.19, 0.16, 0.13, 0.11]);
  return {
    sample: true,
    totalViews: all.views,
    totalClicks: all.clicks,
    totalRevenue: dollars(all.grossCents),
    averageCTR: all.views > 0 ? (all.clicks / all.views) * 100 : 0,
    topCountries: ["United States", "United Kingdom", "France", "Germany", "Australia"].map((country, i) => ({
      country, views: countries[i], avgSpend: Math.round(spend * (0.9 + 0.25 * unit(`${userId}:spend:${i}`)) * 100) / 100,
    })),
    deviceBreakdown: [{ device: "Mobile", percentage: 68 }, { device: "Desktop", percentage: 24 }, { device: "Tablet", percentage: 8 }],
    viewsByDay,
    viewsByHour: byHour.map((views, hour) => ({ hour, views })),
    averageSpend: spend,
    salesConversionRate: all.clicks > 0 ? Math.round((all.sales / all.clicks) * 1000) / 10 : 0,
    salesVolumeUnits: all.sales,
    salesVolumeValue: dollars(all.grossCents),
    embedTraces: [],
  };
}
