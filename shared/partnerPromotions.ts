/**
 * Partner promotions (client, 20-28 Dec 2026): "#MTRLZD x {Partner} Cash Prize
 * $2,000, Most Engaged Shoppable Video", exclusive to that partner's creators.
 * Entries 1-13 of the month, measured over the following weeks, winner
 * announced on a set day. MTRLZD pays the prize. It is valid only when at
 * least 50 of the partner's creators are active (1 video published, or 1 brand
 * tagged), "no alternatives"; below that the partner still earns its partner
 * share on every sale.
 *
 * Dates are whole UTC days ("YYYY-MM-DD"), each inclusive. Stored by
 * server/partnerPromotions.ts.
 */
import { z } from "zod";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const day = z.string().regex(DAY_RE, "Use a date");

export const promotionInputSchema = z.object({
  partnerLabel: z.string().trim().min(1, "Name the partner").max(80),
  partnerUserId: z.string().trim().max(80).nullable().optional(),
  title: z.string().trim().min(1, "Add a title").max(80),
  prize: z.string().trim().min(1).max(40).default("$2,000"),
  entriesOpen: day,
  entriesClose: day,
  measureFrom: day,
  measureUntil: day,
  announceOn: day,
  minCreators: z.coerce.number().int().min(1).max(100_000).default(50),
  enabled: z.boolean().default(true),
}).superRefine((p, ctx) => {
  if (p.entriesClose < p.entriesOpen) ctx.addIssue({ code: "custom", path: ["entriesClose"], message: "Entries must close on or after they open" });
  if (p.measureFrom < p.entriesOpen) ctx.addIssue({ code: "custom", path: ["measureFrom"], message: "Counting can't start before entries open" });
  if (p.measureUntil < p.measureFrom) ctx.addIssue({ code: "custom", path: ["measureUntil"], message: "Counting must end on or after it starts" });
  if (p.announceOn < p.measureUntil) ctx.addIssue({ code: "custom", path: ["announceOn"], message: "Announce on or after counting ends" });
});
export type PromotionInput = z.infer<typeof promotionInputSchema>;

export interface PromotionDates {
  entriesOpen: string;
  entriesClose: string;
  measureFrom: string;
  measureUntil: string;
  announceOn: string;
}

/** Start of a UTC day. */
export function dayStart(d: string): Date {
  return new Date(`${d}T00:00:00.000Z`);
}
/** Start of the day after: the end of an inclusive day. */
export function dayEnd(d: string): Date {
  return new Date(dayStart(d).getTime() + 86_400_000);
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The calendar Beth set for January (20 Dec): entries on the 1st to the 13th,
 * counted from the 14th to the 12th of the next month, winner on the 14th.
 * Used as the admin form's starting values; every date can be changed.
 */
export function defaultDates(month: string): PromotionDates | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  if (mo < 0 || mo > 11) return null;
  return {
    entriesOpen: iso(new Date(Date.UTC(y, mo, 1))),
    entriesClose: iso(new Date(Date.UTC(y, mo, 13))),
    measureFrom: iso(new Date(Date.UTC(y, mo, 14))),
    measureUntil: iso(new Date(Date.UTC(y, mo + 1, 12))),
    announceOn: iso(new Date(Date.UTC(y, mo + 1, 14))),
  };
}

export type PromotionPhase = "upcoming" | "open" | "between" | "counting" | "judging" | "announced";

/**
 * Where a promotion is at `now`: before entries, taking entries, between
 * entries closing and counting starting (only when there is a gap), counting,
 * waiting for the announcement, announced.
 */
export function promotionPhase(p: PromotionDates, now: Date = new Date()): PromotionPhase {
  const t = now.getTime();
  if (t < dayStart(p.entriesOpen).getTime()) return "upcoming";
  if (t < dayEnd(p.entriesClose).getTime()) return "open";
  if (t < dayStart(p.measureFrom).getTime()) return "between";
  if (t < dayEnd(p.measureUntil).getTime()) return "counting";
  if (t < dayStart(p.announceOn).getTime()) return "judging";
  return "announced";
}

export function entriesOpenAt(p: PromotionDates, now: Date = new Date()): boolean {
  return promotionPhase(p, now) === "open";
}

/**
 * The window views, clicks and sales are counted in, cut at `now`. Null
 * before counting starts (Beth: "28 days of analysis between Jan 14-Feb 12").
 */
export function countingWindow(p: PromotionDates, now: Date = new Date()): { from: Date; to: Date } | null {
  const from = dayStart(p.measureFrom);
  if (now.getTime() < from.getTime()) return null;
  const end = dayEnd(p.measureUntil);
  return { from, to: end.getTime() < now.getTime() ? end : now };
}

/**
 * Who leads: most sales, then clicks, then views (client, 3 Nov 2026: the
 * most engaged video is the one with the most sales from its buttons).
 */
export function rankEntries<T extends { sales: number; clicks: number; views: number; title: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.sales - a.sales || b.clicks - a.clicks || b.views - a.views || a.title.localeCompare(b.title));
}

/** "13 January" for a stored day, read in UTC so it never shifts a day. */
export function dayLabel(d: string, withYear = false): string {
  return dayStart(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
}

export const PHASE_LABEL: Record<PromotionPhase, string> = {
  upcoming: "Starts soon",
  open: "Entries open",
  between: "Entries closed",
  counting: "Counting",
  judging: "Judging",
  announced: "Finished",
};

/** What a creator credited to the partner sees at publish time. */
export interface CreatorPromotion {
  id: string;
  title: string;
  prize: string;
  entriesClose: string;
  announceOn: string;
}

export interface PromotionEntryStats {
  videoId: string;
  title: string;
  thumbnailUrl: string | null;
  creator: string;
  enteredAt: string;
  views: number;
  clicks: number;
  sales: number;
}

export interface PromotionReport extends PromotionDates {
  id: string;
  partnerLabel: string;
  partnerUserId: string | null;
  partnerName: string | null;
  title: string;
  prize: string;
  minCreators: number;
  enabled: boolean;
  phase: PromotionPhase;
  /** Creators credited to the partner, all time. */
  creatorsJoined: number;
  /** Of those, the ones with a published video or a tagged brand since entries opened. */
  activeCreators: number;
  /** activeCreators has reached minCreators. */
  valid: boolean;
  counting: boolean;
  entries: PromotionEntryStats[];
}
