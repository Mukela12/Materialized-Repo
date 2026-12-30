/**
 * The creator dashboard (client, 16 Nov 2026): averages for a period against
 * the period before, sales by where they came from, a chart, Paid vs Upcoming
 * earnings (after Airbnb's host Earnings screen) and a row per video.
 * Numbers come from GET /api/creator/dashboard (server/creatorDashboard.ts).
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DateRange } from "react-day-picker";
import { format } from "date-fns";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  ArrowDownRight, ArrowUpRight, CalendarDays, Clock, DollarSign, Eye, Gauge, Globe, MousePointerClick, Package, Percent, Repeat2,
  ShoppingBag, Store, Target, Users, Wallet,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { VIDEO_CATEGORY_OPTIONS } from "@shared/schema";
import {
  DASHBOARD_CURRENCIES, formatWatchDuration, pctChange,
  type CreatorDashboard as Dashboard, type DashboardAudience, type DashboardCurrency, type DashboardProduct, type DashboardSeriesPoint, type DashboardViewSource,
} from "@shared/creatorDashboard";
import { SampleTag } from "@/components/SampleTag";
import { PreviewVideoCell } from "@/components/HoverPreview";
import { payoutSentence } from "@/lib/payoutCopy";

const DAY = 86_400_000;
type Preset = "1d" | "7d" | "30d" | "custom";
const PRESETS: { id: Exclude<Preset, "custom">; label: string; days: number }[] = [
  { id: "1d", label: "1D", days: 1 },
  { id: "7d", label: "7D", days: 7 },
  { id: "30d", label: "30D", days: 30 },
];

/**
 * Sales sources. Categorical slots 1 to 3 of the reference palette, checked
 * with the palette validator in both themes; each is always shown with its
 * name and count beside it, never by colour alone.
 */
const SOURCES = [
  { key: "own", label: "Your audience", light: "#8b5cf6", dark: "#a78bfa" },
  { key: "publisher", label: "Publishers", light: "#ec4899", dark: "#f472b6" },
  { key: "brand", label: "Brand reposts", light: "#06b6d4", dark: "#22d3ee" },
] as const;

/**
 * Words that change with whose dashboard it is (18 Nov 2026). For a brand,
 * "own" sales came from where the video was first posted (its creator's
 * audience, or the brand's own post), and commission is what it pays out.
 */
const COPY: Record<DashboardAudience, { own: string; ownShort: string; ownAvg: string; commission: string; commissionHint: string; videos: string; empty: string }> = {
  creator: { own: "Your audience", ownShort: "your audience", ownAvg: "Avg. audience sales", commission: "Commission earned", commissionHint: "Before payout", videos: "videos", empty: "No videos in this period yet. Publish a video to see its numbers here." },
  brand: { own: "Original post", ownShort: "original post", ownAvg: "Avg. original post sales", commission: "Commission paid", commissionHint: "To creators and Publishers", videos: "videos with your products", empty: "No videos with your products in this period yet. Upload one or invite a creator to feature them." },
  publisher: { own: "Your pages", ownShort: "your pages", ownAvg: "Avg. sales", commission: "Commission earned", commissionHint: "Before payout", videos: "videos you reposted", empty: "No reposted videos in this period yet. Pick one from the library to put it on your site." },
};

/**
 * The dashboard's colours (client, 17 Nov 2026: "this should be a page that
 * brings the user joy ... rounded, joyful, like colorful dumplings"). Each stat
 * card takes one; its number is written in it, and on hover the card takes a
 * border and a wash of it. `l` is dark enough to read on white, `d` on the dark
 * card. The chart's capsule bars cycle through the same five.
 */
export const TONES = [
  { l: "#7c3aed", d: "#a78bfa", bar: "#8b5cf6" }, // violet
  { l: "#0891b2", d: "#22d3ee", bar: "#06b6d4" }, // cyan
  { l: "#db2777", d: "#f472b6", bar: "#ec4899" }, // pink
  { l: "#ea580c", d: "#fb923c", bar: "#f97316" }, // orange
  { l: "#059669", d: "#34d399", bar: "#10b981" }, // emerald
] as const;
type Tone = (typeof TONES)[number];

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(VIDEO_CATEGORY_OPTIONS.map((o) => [o.value, o.label]));

/** Money in the dashboard's currency: exact for figures, whole units for chart axes. */
export function moneyFormat(currency: string) {
  const whole = new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: 0 });
  const exact = new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() });
  // Short, for a chart axis: $1.5K. Full amounts did not fit the axis column
  // and were cut from the left, to ",000" and ",500" (UI review, 28 Dec 2026).
  const compact = new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase(), notation: "compact", maximumFractionDigits: 1 });
  return {
    exact: (cents: number) => exact.format((cents || 0) / 100),
    whole: (cents: number) => whole.format((cents || 0) / 100),
    compact: (cents: number) => compact.format((cents || 0) / 100),
  };
}

/** A count short enough for a chart axis: 950, 1.5K, 2M. */
const AXIS_COUNT = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
export const axisNum = (n: number) => AXIS_COUNT.format(n || 0);

export const num = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 1 }));

/**
 * The change against the period before, as a chip. The period itself is named
 * once, in the section's heading, not on every card.
 */
export function DeltaChip({ current, previous, label }: { current: number; previous: number; label: string }) {
  const change = pctChange(current, previous);
  if (change == null) {
    return current > 0 ? <span className="mz-delta" title={`Nothing in the ${label} to compare with`}>New</span> : null;
  }
  if (change === 0) return <span className="mz-delta" title={`Same as the ${label}`}>0%</span>;
  const up = change > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  // Nothing this period is one fact, not a fall in each figure: a column of red 100% chips said it twelve times.
  const tone = current === 0 ? "" : up ? "mz-delta--up" : "mz-delta--down";
  return (
    <span className={cn("mz-delta mz-delta--arrow", tone)} title={`${up ? "Up" : "Down"} ${Math.abs(change)}% on the ${label}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {Math.abs(change)}%
    </span>
  );
}

/**
 * The picture under a figure, by what is known about it:
 *  - `trend`, a value per day (or hour): a line, lightly smoothed, since it is
 *    there to show the direction and not to be read point by point;
 *  - `meter`, a share of a whole (0 to 100): a bar on a fixed scale, with a
 *    tick where it stood the period before;
 *  - neither: the period before is a tick at a fixed place and the bar is this
 *    period against it, so growth reads the same way on every card.
 */
function MetricVisual({ trend, meter, current, previous }: { trend?: number[]; meter?: { now: number; before: number }; current: number; previous: number }) {
  // A line needs enough days with something in them: two views in a month drew a box, not a trend.
  if (trend && trend.length > 2 && trend.filter((v) => v > 0).length >= Math.min(6, Math.ceil(trend.length / 2))) {
    const smooth = trend.map((_, i) => { const w = trend.slice(Math.max(0, i - 1), i + 2); return w.reduce((x, y) => x + y, 0) / w.length; });
    const max = Math.max(...smooth);
    if (max <= 0) return <span className="mz-bullet" aria-hidden="true" />;
    const W = 120, H = 26, pad = 2;
    const d = smooth.map((v, i) => `${i ? "L" : "M"}${((i / (smooth.length - 1)) * W).toFixed(1)} ${(H - pad - (v / max) * (H - pad * 2)).toFixed(1)}`).join(" ");
    return (
      <svg className="mz-trend" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <path d={d} fill="none" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }
  if (meter) {
    return (
      <span className="mz-bullet" aria-hidden="true">
        {meter.now > 0 && <i style={{ width: `${Math.min(100, meter.now)}%` }} />}
        {meter.before > 0 && <b style={{ left: `${Math.min(100, meter.before)}%` }} />}
      </span>
    );
  }
  if (current <= 0 && previous <= 0) return <span className="mz-bullet" aria-hidden="true" />;
  const BEFORE = 60;
  const now = previous > 0 ? Math.max(3, Math.min(100, (current / previous) * BEFORE)) : 100;
  return (
    <span className="mz-bullet" aria-hidden="true">
      {current > 0 && <i style={{ width: `${now}%` }} />}
      {previous > 0 && <b style={{ left: `${BEFORE}%` }} />}
    </span>
  );
}

/**
 * One figure. The label says what it is, the figure is the thing to read (in
 * the figure face, in ink, never in a colour), the picture shows how it moved
 * (see MetricVisual), and the chip puts a number on the change. The card's
 * colour lives in the icon and the picture only.
 */
export function Metric({
  icon: Icon, label, value, hint, current, previous, compare, testId, tone, trend, meter,
}: {
  icon: LucideIcon; label: string; value: string; hint?: string; current: number; previous: number; compare: string; testId: string;
  tone: Tone; trend?: number[]; meter?: { now: number; before: number };
}) {
  return (
    <Card
      style={{ ["--tl" as string]: tone.l, ["--td" as string]: tone.d }}
      className="mz-metric min-w-0 border"
      data-testid={`card-${testId}`}
    >
      <CardContent className="mz-metric__body p-3.5 md:p-5">
        <div className="mz-metric__head flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <Icon className="h-3.5 w-3.5 shrink-0 text-[color:var(--tl)] dark:text-[color:var(--td)]" aria-hidden="true" />
          <p className="truncate text-[12px] font-medium">{label}</p>
        </div>
        <p
          className={cn("mz-metric__value mz-figure mt-2.5 text-[clamp(1.5rem,5.4vw,2rem)]", current === 0 ? "text-foreground/40" : "text-foreground")}
          data-testid={testId}
        >
          {value}
        </p>
        <div className="mz-metric__change mt-3 flex items-center gap-2.5">
          <MetricVisual trend={trend} meter={meter} current={current} previous={previous} />
          <DeltaChip current={current} previous={previous} label={compare} />
        </div>
        {hint && <p className="mz-metric__hint mt-2 line-clamp-2 text-[11px] leading-snug text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function periodLabel(preset: Preset, range: { from: Date; to: Date }): string {
  if (preset === "1d") return "prior 24 hours";
  if (preset === "7d") return "prior 7 days";
  if (preset === "30d") return "prior 30 days";
  const days = Math.max(1, Math.round((range.to.getTime() - range.from.getTime()) / DAY));
  return `prior ${days} ${days === 1 ? "day" : "days"}`;
}

/** A bucket key ("YYYY-MM-DD" or "YYYY-MM-DDTHH", UTC) as a date, or null. */
function bucketDate(t: unknown, bucket: "hour" | "day"): Date | null {
  if (typeof t !== "string") return null;
  const d = new Date(bucket === "hour" ? `${t}:00:00Z` : `${t}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function tickLabel(t: unknown, bucket: "hour" | "day") {
  const d = bucketDate(t, bucket);
  return d ? format(d, bucket === "hour" ? "HH:mm" : "d MMM") : "";
}

function tooltipLabel(t: unknown, bucket: "hour" | "day") {
  const d = bucketDate(t, bucket);
  return d ? format(d, bucket === "hour" ? "d MMM, HH:mm" : "EEE d MMM") : "";
}

const SERIES_METRICS = [
  { key: "views", label: "Views" },
  { key: "clicks", label: "Clicks" },
  { key: "grossCents", label: "Sales value" },
] as const;
type SeriesMetric = (typeof SERIES_METRICS)[number]["key"];

/**
 * One bar of the trend chart, drawn as a rounded capsule ("colorful
 * dumplings"): fully rounded ends, a soft shadow in its own colour for depth, a
 * thin highlight down one side, and a springy grow from the baseline. Days
 * with nothing still show a faint dot, so the rhythm of the period reads.
 */
function CapsuleBar(props: any) {
  const { x, y, width, height, fill, index = 0, background } = props;
  if (!(width > 0)) return null;
  const w = width;
  const baseY = background ? background.y + background.height : y + height;
  if (!(height > 0)) {
    return <circle cx={x + w / 2} cy={baseY - w / 2} r={Math.min(w / 2, 4)} fill={fill} opacity={0.18} />;
  }
  const h = Math.max(height, w);
  const top = baseY - h;
  return (
    <g className="capsule-bar" style={{ animationDelay: `${Math.min(index, 40) * 18}ms`, filter: `drop-shadow(0 6px 8px ${fill}55)` }}>
      <rect x={x} y={top} width={w} height={h} rx={w / 2} fill={fill} />
      {h > w * 1.4 && (
        <rect x={x + w * 0.2} y={top + w * 0.35} width={Math.max(2, w * 0.18)} height={h - w * 0.9} rx={w * 0.09} fill="#fff" opacity={0.32} />
      )}
    </g>
  );
}

function TrendChart({ series, bucket, money, moneyAxis }: { series: DashboardSeriesPoint[]; bucket: "hour" | "day"; money: (c: number) => string; moneyAxis: (c: number) => string }) {
  const [metric, setMetric] = useState<SeriesMetric>("views");
  const total = series.reduce((n, p) => n + (p[metric] || 0), 0);
  const fmt = (v: number) => (metric === "grossCents" ? money(v) : num(v));
  const current = SERIES_METRICS.find((m) => m.key === metric)!;
  return (
    <Card className="min-w-0 lg:col-span-2">
      <CardContent className="p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[12px] font-medium text-muted-foreground">{current.label}</p>
            <p className="mz-figure mt-1 text-2xl" data-testid="text-trend-total">{fmt(total)}</p>
          </div>
          <div className="flex rounded-full bg-muted p-0.5" role="tablist" aria-label="Chart metric">
            {SERIES_METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={metric === m.key}
                onClick={() => setMetric(m.key)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                  metric === m.key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
                data-testid={`button-trend-${m.key}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4 h-56" data-testid="chart-dashboard-trend">
          {total === 0 ? (
            <div className="flex h-full items-center justify-center rounded-inner bg-muted/30 px-6 text-center text-sm text-muted-foreground">
              {metric === "grossCents" ? "No sales yet in this period." : metric === "clicks" ? "No product clicks yet in this period." : "No views yet in this period."}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 10, right: 4, left: 0, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border" />
                <XAxis
                  dataKey="t"
                  tickFormatter={(t: unknown) => tickLabel(t, bucket)}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  minTickGap={24}
                  className="fill-muted-foreground"
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  width={metric === "grossCents" ? 48 : 40}
                  allowDecimals={false}
                  tickFormatter={(v: number) => (metric === "grossCents" ? moneyAxis(v) : axisNum(v))}
                  className="fill-muted-foreground"
                />
                <Tooltip
                  cursor={{ fill: "hsl(var(--muted))", opacity: 0.5, radius: 10 } as any}
                  contentStyle={{ borderRadius: 12, border: "1px solid hsl(var(--border))", backgroundColor: "hsl(var(--card))", fontSize: 12 }}
                  labelFormatter={(t: unknown) => tooltipLabel(t, bucket)}
                  formatter={(v: number) => [fmt(v), current.label]}
                />
                <Bar dataKey={metric} maxBarSize={22} isAnimationActive={false} shape={<CapsuleBar />}>
                  {series.map((_, i) => <Cell key={i} fill={TONES[i % TONES.length].bar} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function SourcesDonut({ sales, prevTotal, compare, ownLabel }: { sales: Dashboard["current"]["sales"]; prevTotal: number; compare: string; ownLabel: string }) {
  const dark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
  const data = SOURCES.map((s) => ({ ...s, label: s.key === "own" ? ownLabel : s.label, value: sales[s.key], color: dark ? s.dark : s.light }));
  const share = (v: number) => (sales.total > 0 ? Math.round((v / sales.total) * 100) : 0);
  return (
    <Card className="min-w-0">
      <CardContent className="p-4 md:p-5">
        <p className="text-[12px] font-medium text-muted-foreground">Sales by source</p>
        <div className="mt-2.5 flex items-end justify-between gap-3">
          <p className={cn("mz-figure text-[clamp(1.5rem,5.4vw,2rem)]", sales.total === 0 && "text-foreground/40")}>
            <span data-testid="text-sales-total">{sales.total}</span>
            <span className="ml-1.5 font-sans text-xs font-normal text-muted-foreground" style={{ fontStretch: "normal" }}>{sales.total === 1 ? "sale" : "sales"}</span>
          </p>
          <DeltaChip current={sales.total} previous={prevTotal} label={compare} />
        </div>
        {/* One bar split three ways: a whole and its parts, readable at any width. */}
        <div className="mz-split mt-4" role="img" aria-label={data.map((d) => `${d.label} ${share(d.value)}%`).join(", ")} data-testid="chart-sales-sources">
          {sales.total > 0 && data.filter((d) => d.value > 0).map((d) => (
            <i key={d.key} style={{ flexGrow: d.value, backgroundColor: d.color }} />
          ))}
        </div>
        <ul className="mt-4 space-y-2.5">
          {data.map((d) => (
            <li key={d.key} className="flex items-center justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: d.color }} aria-hidden="true" />
                <span className="truncate text-muted-foreground">{d.label}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="font-medium">{d.value}</span>
                <span className="ml-2 inline-block w-9 text-right text-xs text-muted-foreground">{share(d.value)}%</span>
              </span>
            </li>
          ))}
        </ul>
        {sales.total === 0 && <p className="mt-3 text-xs text-muted-foreground">No sales yet in this period.</p>}
      </CardContent>
    </Card>
  );
}

function EarningsCard({ d, money }: { d: Dashboard; money: { exact: (c: number) => string } }) {
  const p = d.payouts;
  if (!p) return null;
  const paidShare = p.totalCents > 0 ? (p.paidCents / p.totalCents) * 100 : 0;
  return (
    <Card className="min-w-0">
      <CardContent className="grid gap-6 p-4 md:grid-cols-2 md:gap-10 md:p-5">
        <div>
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <Wallet className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
            <p className="text-[12px] font-medium">Earnings this period</p>
          </div>
          {d.category && <p className="mt-1 text-[11px] text-muted-foreground">All categories: payouts are for your whole account.</p>}
          <p className={cn("mz-figure mt-2 text-3xl", p.totalCents === 0 && "text-foreground/40")} data-testid="text-earnings-total">
            {money.exact(p.totalCents)}
          </p>
          <div className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            {p.paidCents > 0 && <div className="h-full rounded-full bg-foreground" style={{ width: `${paidShare}%` }} />}
            {p.upcomingCents > 0 && <div className="h-full rounded-full bg-primary" style={{ width: `${100 - paidShare}%` }} />}
          </div>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <dt className="flex items-center gap-2 text-muted-foreground"><span className="h-2.5 w-2.5 rounded-full bg-foreground" aria-hidden="true" />Paid</dt>
              <dd className="font-medium tabular-nums" data-testid="text-earnings-paid">{money.exact(p.paidCents)}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="flex items-center gap-2 text-muted-foreground"><span className="h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />Upcoming</dt>
              <dd className="font-medium tabular-nums" data-testid="text-earnings-upcoming">{money.exact(p.upcomingCents)}</dd>
            </div>
          </dl>
          {p.totalCents === 0 && <p className="mt-3 text-xs text-muted-foreground">No earnings in this period yet. Commission from your sales shows here.</p>}
          {p.bonusCents > 0 && (
            <p className="mt-2 text-[11px] text-muted-foreground">Includes {money.exact(p.bonusCents)} from brand subscription bonuses.</p>
          )}
          {p.hotelCents > 0 && (
            <p className="mt-2 text-[11px] text-muted-foreground" data-testid="text-earnings-hotels">
              Includes {money.exact(p.hotelCents)} from hotel stays booked from your videos, paid the Monday after the guest checks in.
            </p>
          )}
        </div>

        <div className="border-t pt-4 md:border-l md:border-t-0 md:pl-10 md:pt-0">
          <div className="flex items-baseline justify-between">
            <p className="text-[12px] font-medium text-muted-foreground">Upcoming payouts</p>
            {p.allUpcomingCents > 0 && <p className="text-[12px] font-medium tabular-nums">{money.exact(p.allUpcomingCents)}</p>}
          </div>
          {p.upcomingList.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nothing waiting to be paid.</p>
          ) : (
            <ul className="mt-1 divide-y" data-testid="list-upcoming-payouts">
              {p.upcomingList.slice(0, 6).map((u) => (
                <li key={u.date} className="flex items-center justify-between py-2 text-sm">
                  <span>{format(new Date(`${u.date}T12:00:00Z`), "EEE d MMM yyyy")}</span>
                  <span className="font-medium tabular-nums">{money.exact(u.amountCents)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            {payoutSentence(p.holdDays)} A refund in that time never reaches you.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

function TopProductsCard({ products, money }: { products: DashboardProduct[]; money: { exact: (c: number) => string } }) {
  const bySales = products.some((p) => p.sales > 0);
  return (
    <Card className="min-w-0">
      <CardContent className="p-4 md:p-5">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <Package className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          <p className="text-[12px] font-medium">{bySales || products.length === 0 ? "Top products by sales" : "Top products by clicks"}</p>
        </div>
        {products.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No product sales or clicks yet in this period.</p>
        ) : (
          <ol className="mt-2 divide-y" data-testid="list-top-products">
            {products.map((p, i) => (
              <li key={p.key} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-4 shrink-0 text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="shrink-0 text-right tabular-nums">
                  {bySales ? (
                    <>
                      <span className="font-medium">{p.sales} {p.sales === 1 ? "sale" : "sales"}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{money.exact(p.grossCents)}</span>
                    </>
                  ) : (
                    <span className="font-medium">{p.clicks} {p.clicks === 1 ? "click" : "clicks"}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

const regionNames = (() => {
  try { return new Intl.DisplayNames(undefined, { type: "region" }); } catch { return null; }
})();
const countryName = (code: string) => {
  try { return regionNames?.of(code.toUpperCase()) ?? code; } catch { return code; }
};

function SourceList({ rows, unknown, name, testId }: { rows: DashboardViewSource[]; unknown: string; name: (l: string) => string; testId: string }) {
  if (rows.length === 0) return <p className="mt-2 text-sm text-muted-foreground">No views yet in this period.</p>;
  return (
    <ol className="mt-2 space-y-2.5" data-testid={testId}>
      {rows.map((r) => (
        <li key={r.label ?? "unknown"} className="text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className={cn("min-w-0 truncate", r.label == null && "text-muted-foreground")}>{r.label == null ? unknown : name(r.label)}</span>
            <span className="shrink-0 tabular-nums">
              {r.views.toLocaleString()}
              <span className="ml-1.5 text-xs text-muted-foreground">{r.sharePct}%</span>
            </span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(2, r.sharePct)}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function ViewSourcesCard({ sources }: { sources: Dashboard["viewSources"] }) {
  return (
    <Card className="min-w-0">
      <CardContent className="p-4 md:p-5">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <Globe className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          <p className="text-[12px] font-medium">Where views come from</p>
        </div>
        <div className="mt-2 grid gap-5 sm:grid-cols-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Sites</p>
            <SourceList rows={sources.referrers} unknown="Direct or unknown" name={(l) => l} testId="list-view-referrers" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Countries</p>
            <SourceList rows={sources.countries} unknown="Unknown" name={countryName} testId="list-view-countries" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function VideoTable({ d, money }: { d: Dashboard; money: { exact: (c: number) => string } }) {
  const copy = COPY[d.audience ?? "creator"];
  const isPublisher = d.audience === "publisher";
  const showMaker = d.audience !== "creator";
  if (d.videos.length === 0) {
    return (
      <Card>
        <CardContent className="p-6 text-center text-sm text-muted-foreground">
          {d.category ? `No ${CATEGORY_LABEL[d.category] ?? d.category} videos in this period.` : copy.empty}
        </CardContent>
      </Card>
    );
  }
  // A Publisher's sales are all their own, so there is nothing to split.
  const salesCell = (s: Dashboard["videos"][number]["sales"]) =>
    s.total === 0 ? <span className="text-muted-foreground">0</span> : isPublisher ? <span>{s.total}</span> : (
      <span title={`${copy.own} ${s.own}, Publishers ${s.publisher}, brand reposts ${s.brand}`}>
        {s.total}
        <span className="ml-1 text-[11px] text-muted-foreground">({s.own}/{s.publisher}/{s.brand})</span>
      </span>
    );
  const sub = (v: Dashboard["videos"][number]) => {
    const cat = v.category ? CATEGORY_LABEL[v.category] ?? v.category : "No category";
    return showMaker && v.creatorName ? `${v.creatorName} · ${cat}` : cat;
  };
  return (
    <Card className="min-w-0">
      <CardContent className="p-0">
        <div className="flex items-baseline justify-between px-4 pt-4 md:px-5">
          <p className="text-[12px] font-medium text-muted-foreground">By video</p>
          {!isPublisher && <p className="text-[11px] text-muted-foreground">Sales: {copy.ownShort} / Publishers / brand reposts</p>}
        </div>
        {/* Phones: one card per video, stats two by two. */}
        <ul className="mt-3 divide-y md:hidden" data-testid="list-dashboard-videos">
          {d.videos.map((v) => (
            <li key={v.videoId} className="group/vid px-4 py-3">
              <PreviewVideoCell thumbnailUrl={v.thumbnailUrl} videoUrl={v.videoUrl} title={v.title} thumbClassName="h-10 w-10 rounded-md" className="flex items-center gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{v.title}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{sub(v)}</p>
                </div>
              </PreviewVideoCell>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                <div className="flex justify-between"><dt className="text-muted-foreground">Views</dt><dd className="tabular-nums">{num(v.views)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Clicks</dt><dd className="tabular-nums">{num(v.clicks)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Avg. view</dt><dd className="tabular-nums">{formatWatchDuration(v.avgViewSeconds)}</dd></div>
                {!isPublisher && <div className="flex justify-between"><dt className="text-muted-foreground">Reposts</dt><dd className="tabular-nums">{v.reposts}</dd></div>}
                <div className="flex justify-between"><dt className="text-muted-foreground">Sales</dt><dd className="tabular-nums">{salesCell(v.sales)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Sales value</dt><dd className="tabular-nums">{money.exact(v.grossCents)}</dd></div>
                <div className="col-span-2 flex justify-between"><dt className="text-muted-foreground">{d.audience === "brand" ? "Commission paid" : "Your commission"}</dt><dd className="tabular-nums">{money.exact(v.commissionCents)}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
        <div className="mt-3 hidden overflow-x-auto md:block">
          <table className="w-full text-sm" data-testid="table-dashboard-videos">
            <thead>
              <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="px-5 py-2 font-medium">Video</th>
                <th className="px-3 py-2 text-right font-medium">Views</th>
                <th className="px-3 py-2 text-right font-medium">Clicks</th>
                <th className="px-3 py-2 text-right font-medium">Avg. view</th>
                {!isPublisher && <th className="px-3 py-2 text-right font-medium">Reposts</th>}
                <th className="px-3 py-2 text-right font-medium">Sales</th>
                <th className="px-3 py-2 text-right font-medium">Sales value</th>
                <th className="px-5 py-2 text-right font-medium">{d.audience === "brand" ? "Commission paid" : "Commission"}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {d.videos.map((v) => (
                <tr key={v.videoId} className="group/vid hover:bg-muted/40">
                  <td className="max-w-[280px] px-5 py-2.5">
                    <PreviewVideoCell thumbnailUrl={v.thumbnailUrl} videoUrl={v.videoUrl} title={v.title} thumbClassName="h-9 w-9 rounded-md" className="flex items-center gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{v.title}</p>
                        <p className="truncate text-[11px] text-muted-foreground">{sub(v)}</p>
                      </div>
                    </PreviewVideoCell>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{num(v.views)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{num(v.clicks)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatWatchDuration(v.avgViewSeconds)}</td>
                  {!isPublisher && <td className="px-3 py-2.5 text-right tabular-nums">{v.reposts}</td>}
                  <td className="px-3 py-2.5 text-right tabular-nums">{salesCell(v.sales)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money.exact(v.grossCents)}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{money.exact(v.commissionCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function presetRange(days: number): { from: Date; to: Date } {
  const to = new Date();
  return { from: new Date(to.getTime() - days * DAY), to };
}

/** The creator's own dashboard (16 Nov 2026). */
export function CreatorDashboard() {
  return <PerformanceDashboard audience="creator" />;
}

/**
 * The dashboard for any account type (18 Nov 2026): creators and brands see
 * every repost's results on their videos; Publishers only their own.
 */
export function PerformanceDashboard({ audience }: { audience: DashboardAudience }) {
  const copy = COPY[audience];
  const [preset, setPreset] = useState<Preset>("30d");
  const [range, setRange] = useState(() => presetRange(30));
  const [picked, setPicked] = useState<DateRange | undefined>();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [category, setCategory] = useState("all");
  const [currency, setCurrency] = useState<DashboardCurrency>("usd");

  const url = `/api/dashboard/performance?${new URLSearchParams({
    as: audience, from: range.from.toISOString(), to: range.to.toISOString(), category, currency,
  }).toString()}`;
  const { data, isLoading, isError } = useQuery<Dashboard>({ queryKey: [url], placeholderData: (prev) => prev });
  // The server says which currency it used (US dollars if a rate was missing).
  const shownCurrency = data?.currency ?? currency;
  const fmt = useMemo(() => moneyFormat(shownCurrency), [shownCurrency]);
  const compare = periodLabel(preset, range);

  const choosePreset = (p: (typeof PRESETS)[number]) => {
    setPreset(p.id);
    setPicked(undefined);
    setRange(presetRange(p.days));
  };
  const applyCustom = (r: DateRange | undefined) => {
    setPicked(r);
    if (r?.from && r?.to) {
      const from = new Date(r.from.getFullYear(), r.from.getMonth(), r.from.getDate());
      const to = new Date(r.to.getFullYear(), r.to.getMonth(), r.to.getDate() + 1);
      setPreset("custom");
      setRange({ from, to });
      setCalendarOpen(false);
    }
  };

  const c = data?.current;
  const p = data?.previous;

  return (
    <section className="space-y-4" aria-labelledby="creator-dashboard-title" data-testid="section-creator-dashboard">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 id="creator-dashboard-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight">Performance{data?.sample && <SampleTag />}</h2>
          <p className="text-sm text-muted-foreground">
            {data ? `${format(new Date(data.period.from), "d MMM")} to ${format(new Date(new Date(data.period.to).getTime() - 1), "d MMM yyyy")}, per video across ${data.videoCount} ${data.videoCount === 1 ? copy.videos.replace(/^videos/, "video") : copy.videos}, against the ${compare}` : "Averages per video for the period you pick"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-full bg-muted p-0.5" role="group" aria-label="Period">
            {PRESETS.map((pr) => (
              <button
                key={pr.id}
                type="button"
                onClick={() => choosePreset(pr)}
                aria-pressed={preset === pr.id}
                className={cn(
                  "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                  preset === pr.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
                data-testid={`button-period-${pr.id}`}
              >
                {pr.label}
              </button>
            ))}
            <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-pressed={preset === "custom"}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                    preset === "custom" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                  data-testid="button-period-custom"
                >
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  {preset === "custom" ? `${format(range.from, "d MMM")} to ${format(new Date(range.to.getTime() - 1), "d MMM")}` : "Custom"}
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="end">
                <Calendar
                  mode="range"
                  selected={picked}
                  onSelect={applyCustom}
                  numberOfMonths={typeof window !== "undefined" && window.innerWidth >= 768 ? 2 : 1}
                  defaultMonth={new Date(Date.now() - 30 * DAY)}
                  disabled={{ after: new Date() }}
                />
                <p className="border-t px-3 py-2 text-[11px] text-muted-foreground">Pick a first and a last day.</p>
              </PopoverContent>
            </Popover>
          </div>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-8 w-[150px] text-xs" data-testid="select-dashboard-category" aria-label="Category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {VIDEO_CATEGORY_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex rounded-full bg-muted p-0.5" role="group" aria-label="Currency">
            {DASHBOARD_CURRENCIES.map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setCurrency(cur)}
                aria-pressed={currency === cur}
                className={cn(
                  "rounded-full px-2.5 py-1.5 text-xs font-semibold transition-colors",
                  currency === cur ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
                data-testid={`button-currency-${cur}`}
              >
                {cur.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      {isError && !data ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">The dashboard could not load. Try again in a moment.</CardContent></Card>
      ) : isLoading || !data || !c || !p ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[112px] rounded-panel" />)}
        </div>
      ) : (
        <>
          {data.fx.approximate && (
            <p className="text-[11px] text-muted-foreground">Some amounts could not be converted today, so they are shown as recorded.</p>
          )}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric icon={Eye} label="Views" value={num(c.views)}
              hint={`${num(c.watchSessions)} timed viewings`}
              current={c.views} previous={p.views} compare={compare} testId="stat-views" tone={TONES[0]} trend={data.series.map((d) => d.views)} />
            <Metric icon={Clock} label="Avg. view time" value={formatWatchDuration(c.avgViewSeconds)}
              hint={c.watchSessions > 0 ? `${c.avgCompletionPct}% of each video` : "No watch time yet"}
              current={c.avgViewSeconds} previous={p.avgViewSeconds} compare={compare} testId="stat-avg-view-duration" tone={TONES[1]} meter={{ now: c.avgCompletionPct, before: p.avgCompletionPct }} />
            <Metric icon={Gauge} label="Completion rate" value={`${c.completionRate}%`}
              hint="Watched to 90%"
              current={c.completionRate} previous={p.completionRate} compare={compare} testId="stat-completion-rate" tone={TONES[2]} meter={{ now: c.completionRate, before: p.completionRate }} />
            <Metric icon={Percent} label="Click-through rate" value={`${c.ctr}%`}
              hint="Clicks per view"
              current={c.ctr} previous={p.ctr} compare={compare} testId="stat-ctr" tone={TONES[3]} trend={data.series.map((d) => (d.views > 0 ? d.clicks / d.views : 0))} />
            <div className="mz-metric-list">
            <Metric icon={MousePointerClick} label="Avg. clicks" value={num(c.avg.clicksPerVideo)}
              hint={`${num(c.clicks)} clicks in total`}
              current={c.avg.clicksPerVideo} previous={p.avg.clicksPerVideo} compare={compare} testId="stat-avg-clicks" tone={TONES[4]} trend={data.series.map((d) => d.clicks)} />
            <Metric icon={Repeat2} label={audience === "publisher" ? "Videos reposted" : "Avg. reposts"} value={audience === "publisher" ? num(c.reposts) : num(c.avg.repostsPerVideo)}
              hint={audience === "publisher" ? "New this period" : `${num(c.repostsByBrand)} brand, ${num(c.repostsByPublisher)} Publisher`}
              current={audience === "publisher" ? c.reposts : c.avg.repostsPerVideo} previous={audience === "publisher" ? p.reposts : p.avg.repostsPerVideo} compare={compare} testId="stat-avg-reposts" tone={TONES[0]} />
            <Metric icon={Target} label="Conversion rate" value={`${c.conversionRate}%`}
              hint="Sales per click"
              current={c.conversionRate} previous={p.conversionRate} compare={compare} testId="stat-conversion-rate" tone={TONES[1]} trend={data.series.map((d) => (d.clicks > 0 ? d.sales / d.clicks : 0))} />
            <Metric icon={DollarSign} label="Avg. sales value" value={fmt.exact(c.avg.grossPerVideoCents)}
              hint={c.sales.total > 0 ? `Avg. order ${fmt.exact(c.avg.orderValueCents)}` : "No sales in this period"}
              current={c.avg.grossPerVideoCents} previous={p.avg.grossPerVideoCents} compare={compare} testId="stat-avg-gross" tone={TONES[2]} trend={data.series.map((d) => d.grossCents)} />
            {audience === "publisher" ? (
              <>
                <Metric icon={ShoppingBag} label="Sales" value={num(c.sales.total)} hint="Orders from your pages"
                  current={c.sales.total} previous={p.sales.total} compare={compare} testId="stat-sales" tone={TONES[3]} />
                <Metric icon={Store} label="Gross sales value" value={fmt.exact(c.grossCents)}
                  hint={c.sales.total > 0 ? `From ${c.sales.total} ${c.sales.total === 1 ? "sale" : "sales"}` : "No sales in this period"}
                  current={c.grossCents} previous={p.grossCents} compare={compare} testId="stat-gross" tone={TONES[4]} />
                <Metric icon={Package} label="Avg. order value" value={fmt.exact(c.avg.orderValueCents)} hint="Per sale"
                  current={c.avg.orderValueCents} previous={p.avg.orderValueCents} compare={compare} testId="stat-order-value" tone={TONES[0]} />
              </>
            ) : (
              <>
                <Metric icon={Users} label={copy.ownAvg} value={num(c.avg.ownSalesPerVideo)} hint={`${copy.own}, ${c.sales.own} in total`}
                  current={c.avg.ownSalesPerVideo} previous={p.avg.ownSalesPerVideo} compare={compare} testId="stat-avg-own-sales" tone={TONES[3]} />
                <Metric icon={ShoppingBag} label="Avg. Publisher sales" value={num(c.avg.publisherSalesPerVideo)} hint={`From Publishers, ${c.sales.publisher} in total`}
                  current={c.avg.publisherSalesPerVideo} previous={p.avg.publisherSalesPerVideo} compare={compare} testId="stat-avg-publisher-sales" tone={TONES[4]} />
                <Metric icon={Store} label="Avg. brand sales" value={num(c.avg.brandSalesPerVideo)} hint={`From brand reposts, ${c.sales.brand} in total`}
                  current={c.avg.brandSalesPerVideo} previous={p.avg.brandSalesPerVideo} compare={compare} testId="stat-avg-brand-sales" tone={TONES[0]} />
              </>
            )}
            <Metric icon={Wallet} label={copy.commission} value={fmt.exact(c.commissionCents)} hint={copy.commissionHint}
              current={c.commissionCents} previous={p.commissionCents} compare={compare} testId="stat-commission" tone={TONES[1]} />
            </div>
          </div>

          {audience === "publisher" ? (
            <>
              <div className="grid gap-3 lg:grid-cols-3">
                <TrendChart series={data.series} bucket={data.period.bucket} money={fmt.whole} moneyAxis={fmt.compact} />
                <TopProductsCard products={data.topProducts} money={fmt} />
              </div>
              <ViewSourcesCard sources={data.viewSources} />
            </>
          ) : (
            <>
              <div className="grid gap-3 lg:grid-cols-3">
                <TrendChart series={data.series} bucket={data.period.bucket} money={fmt.whole} moneyAxis={fmt.compact} />
                <SourcesDonut sales={c.sales} prevTotal={p.sales.total} compare={compare} ownLabel={copy.own} />
              </div>

              <div className="grid gap-3 lg:grid-cols-2">
                <TopProductsCard products={data.topProducts} money={fmt} />
                <ViewSourcesCard sources={data.viewSources} />
              </div>
            </>
          )}

          <EarningsCard d={data} money={fmt} />
          <VideoTable d={data} money={fmt} />
        </>
      )}
    </section>
  );
}
