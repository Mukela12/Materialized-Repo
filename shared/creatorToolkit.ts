/**
 * The Creator Toolkit on the creator homepage (client, 18 Nov 2026): two
 * cards promoting partner tools (a video explaining the tool, a tracked
 * sign-up link and an optional voucher code), the monthly Creator Challenge,
 * and a full-width banner for the Creator Film Awards. Admin edits all of it
 * (Admin > Homepage); server/creatorToolkit.ts stores and validates it.
 *
 * 24 Nov 2026 (client: "we definitely need some imagery"): every card takes
 * an uploaded image, a short line that shows over the image on hover, and an
 * announcement bar with running text sits above the cards. The new fields
 * have defaults, so content saved before them still reads instead of falling
 * back to DEFAULT_TOOLKIT.
 */
import { z } from "zod";

const text = (max: number) => z.string().trim().max(max);
/** The hover line on a card image: one short sentence. */
export const HOVER_MAX = 120;
/** The announcement bar: about one line on a laptop. */
export const ANNOUNCEMENT_MAX = 160;
/** Optional https link; blank is allowed and means "none". */
const link = z.string().trim().max(1000).refine((v) => v === "" || /^https:\/\/[^\s]+$/i.test(v), "Use a full https:// link");

export const toolCardSchema = z.object({
  enabled: z.boolean(),
  name: text(60),
  tagline: text(160),
  /** A video that explains the tool (mp4, or any https video link). */
  videoUrl: link,
  /** Shown before the video plays; optional. */
  posterUrl: link,
  /** Shown over the image or video cover on hover (always shown on touch screens). */
  hoverText: text(HOVER_MAX).default(""),
  ctaLabel: text(40),
  /** The partner's referral or sign-up link. Clicks go through MTRLZD so they are counted. */
  linkUrl: link,
  voucherCode: text(40),
});
export type ToolCard = z.infer<typeof toolCardSchema>;

export const challengeSchema = z.object({
  enabled: z.boolean(),
  title: text(80),
  prize: text(40),
  body: text(400),
  /** An image across the top of the card; optional. */
  imageUrl: link.default(""),
  hoverText: text(HOVER_MAX).default(""),
});
export type ChallengeCard = z.infer<typeof challengeSchema>;

export const awardsSchema = z.object({
  enabled: z.boolean(),
  title: text(80),
  place: text(80),
  dates: text(60),
  /** Short lines, one per highlight. */
  highlights: z.array(text(80)).max(6),
  videoUrl: link,
  posterUrl: link,
});
export type AwardsBanner = z.infer<typeof awardsSchema>;

/** A thin bar above the cards. With `scroll` on, the text runs across it. */
export const announcementSchema = z.object({
  enabled: z.boolean().default(false),
  text: text(ANNOUNCEMENT_MAX).default(""),
  /** Optional: the whole bar links here. */
  linkUrl: link.default(""),
  scroll: z.boolean().default(true),
});
export type Announcement = z.infer<typeof announcementSchema>;

export const EMPTY_ANNOUNCEMENT: Announcement = { enabled: false, text: "", linkUrl: "", scroll: true };

export const toolkitSchema = z.object({
  tools: z.array(toolCardSchema).length(2),
  challenge: challengeSchema,
  awards: awardsSchema,
  announcement: announcementSchema.default(EMPTY_ANNOUNCEMENT),
  /**
   * The partner tools are unlocked by paying or with a token (client, 1 Dec
   * 2026). On unless admin switches it off; content saved before it existed
   * reads as on.
   */
  lockTools: z.boolean().default(true),
});
export type CreatorToolkit = z.infer<typeof toolkitSchema>;

const emptyTool: ToolCard = { enabled: false, name: "", tagline: "", videoUrl: "", posterUrl: "", hoverText: "", ctaLabel: "Sign up", linkUrl: "", voucherCode: "" };

/** What shows before admin has edited anything: the challenge and the awards, no tools. */
export const DEFAULT_TOOLKIT: CreatorToolkit = {
  tools: [{ ...emptyTool }, { ...emptyTool }],
  challenge: {
    enabled: true,
    title: "Creator Challenge",
    prize: "$2,000",
    body: "Upload a video, tick Enter Creator Challenge, publish and share it with your audience. The most views, clicks, sales and reposts wins the cash prize.",
    imageUrl: "",
    hoverText: "",
  },
  awards: {
    enabled: true,
    title: "Creator Film Awards",
    place: "At the Cannes Film Festival",
    dates: "May 11 to 22, 2027",
    highlights: ["Over $125,000 in prizes", "International media", "Red carpet", "Private mansion party", "Interactive video entries"],
    videoUrl: "",
    posterUrl: "",
  },
  announcement: { ...EMPTY_ANNOUNCEMENT },
  lockTools: true,
};

// ─── Unlocking the partner tools ──────────────────────────────────────────────
//
// The client, 1 Dec 2026: "I'd also like to make them an Unlockable feature
// that Tokens can be used for access, to create more tags/b2b referrals on the
// platform ... a message prompt for $15 for one-month access, or to use tokens."
//
// The partner tool cards (the explainer video, the voucher code and the
// sign-up link) are what is locked. The Creator Challenge and the Film Awards
// stay open to every creator: they exist to bring uploads and registrations in.
// Admins and accounts on a paid plan have the tools without unlocking.

/** One month by card, in whole dollars. */
export const TOOLKIT_MONTH_USD = 15;
export const TOOLKIT_MONTH_DAYS = 30;
/** One wallet token ($49 of credit) buys three months, which is $45 by card. */
export const TOOLKIT_TOKENS = 1;
export const TOOLKIT_TOKEN_DAYS = 90;

/** Why a viewer has the tools, or null when they are locked for them. */
export type ToolkitAccessReason = "open" | "admin" | "plan" | "unlock";
export interface ToolkitAccess {
  unlocked: boolean;
  reason: ToolkitAccessReason | null;
  /** When a paid or token unlock runs out (ISO), for "Unlocked until 3 January". */
  until: string | null;
}

/** What the unlock prompt quotes: the same numbers the server charges. */
export const TOOLKIT_UNLOCK_OFFER = {
  priceUsd: TOOLKIT_MONTH_USD,
  days: TOOLKIT_MONTH_DAYS,
  tokens: TOOLKIT_TOKENS,
  tokenDays: TOOLKIT_TOKEN_DAYS,
} as const;

/** A tool card as a locked viewer gets it: enough to want it, nothing to use. */
export function lockedTool<T extends ToolCard>(t: T): T & { locked: true; hasVoucher: boolean } {
  return { ...t, videoUrl: "", linkUrl: "", voucherCode: "", locked: true, hasVoucher: t.voucherCode.trim() !== "" };
}

/** The bar shows once it is switched on and has text. */
export function announcementIsLive(a: Announcement): boolean {
  return a.enabled && a.text.trim() !== "";
}

/** A tool card is shown only when it is switched on and has a name and a link. */
export function toolIsLive(t: ToolCard): boolean {
  return t.enabled && t.name.trim() !== "" && t.linkUrl.trim() !== "";
}

// ─── The challenge calendar ───────────────────────────────────────────────────

/** Entries open on the 1st and close at the end of the 15th (UTC). */
export const ENTRY_LAST_DAY = 15;

/** "YYYY-MM" of an instant, in UTC. */
export function monthKey(at: Date): string {
  return at.toISOString().slice(0, 7);
}

/**
 * This month's challenge: whether entries are open now, when they close, and
 * when the winner is announced (the 15th of the following month, after 28
 * days of data).
 */
export function challengeStatus(now: Date = new Date()): { month: string; open: boolean; opensAt: string; closesAt: string; announceAt: string } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const opensAt = new Date(Date.UTC(y, m, 1));
  const closesAt = new Date(Date.UTC(y, m, ENTRY_LAST_DAY + 1));
  const announceAt = new Date(Date.UTC(y, m + 1, 15));
  const open = now.getTime() >= opensAt.getTime() && now.getTime() < closesAt.getTime();
  return { month: monthKey(now), open, opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString(), announceAt: announceAt.toISOString() };
}

/** The window a month's entries are judged on: the 1st of that month to the 15th of the next. */
export function judgingWindow(month: string): { from: Date; to: Date } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  if (mo < 0 || mo > 11) return null;
  return { from: new Date(Date.UTC(y, mo, 1)), to: new Date(Date.UTC(y, mo + 1, 15)) };
}

export const filmAwardRegistrationSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  handle: z.string().trim().min(1, "Add your handle").max(80).regex(/^@?[A-Za-z0-9._-]+$/, "Letters, numbers, dots, dashes and underscores only"),
});
