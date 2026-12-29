/**
 * The voucher that makes a brand's invitation true.
 *
 * ── The gap this closes ──────────────────────────────────────────────────────
 * The invitation email promised "subscription-free use until 31 October" and
 * linked to a bare /register. No code, no token. So a creator read the promise,
 * signed up, and met a $149 "choose your plan" prompt. Every brand using the
 * invite button sent that contradiction in writing to someone they were trying
 * to recruit.
 *
 * ── Why minting per invite, rather than a pool ───────────────────────────────
 * A pool means somebody tops it up, and the failure when it empties is an
 * invitation that silently stops granting anything — the same class of bug,
 * reintroduced. Minting per invite also makes attribution free: the voucher
 * carries the inviting brand, so a creator who joins is traceable to the brand
 * that brought them without a separate mechanism.
 *
 * ── Why there is a cap ───────────────────────────────────────────────────────
 * Free access is the product. Without a ceiling, any brand account can mint
 * unlimited free creator accounts by sending invitations, which undoes the
 * controlled distribution the client built the voucher system for in the first
 * place. The cap is deliberately generous and configurable rather than clever.
 */

/**
 * When invite vouchers stop working, matching the copy in the invitation.
 *
 * 05:00 UTC the following day is the same convention as the festival batches:
 * end of the stated day everywhere in the UK and US, rather than cutting New
 * York off at 20:00 on its last day.
 */
export function inviteOfferEnd(): Date {
  const configured = process.env.INVITE_OFFER_END;
  if (configured) {
    const d = new Date(configured);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date("2026-11-01T05:00:00Z");
}

/**
 * The end date an invitation should carry, following the inviting brand.
 *
 * A Liverpool brand's own offer runs to 30 November and a Brooklyn brand's to
 * 31 October, so one global date would tell half of them the wrong thing — in
 * writing, to creators they are recruiting. The brand's own voucher is the
 * source of truth; the default applies only to a brand that arrived without
 * one, which is the case the constant was written for.
 */
export function inviteOfferEndFor(ownVoucherExpiry: Date | null | undefined): Date {
  if (ownVoucherExpiry instanceof Date && !Number.isNaN(ownVoucherExpiry.getTime())) {
    return ownVoucherExpiry;
  }
  return inviteOfferEnd();
}

/** Days a brand's invitation stays open once every dated offer has passed. */
export const INVITE_OPEN_DAYS = 30;

/**
 * The date an invitation sent NOW should carry.
 *
 * inviteOfferEndFor answers "which offer is this brand on"; it does not ask
 * whether that offer is still running. From 1 November 2026 the default had
 * passed, so a brand without a pass of its own (or with one that had run out)
 * sent creators a code that was already expired, with a message promising free
 * use "until 31 October" (UI review, 28 Dec 2026). A date in the past is never
 * sent: the invitation then stays open for INVITE_OPEN_DAYS, ending at 05:00
 * UTC the morning after, the same end-of-day convention as above.
 */
export function liveInviteOfferEnd(ownVoucherExpiry: Date | null | undefined, now: Date = new Date()): Date {
  const end = inviteOfferEndFor(ownVoucherExpiry);
  if (end.getTime() > now.getTime()) return end;
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + INVITE_OPEN_DAYS + 1, 5));
  return d;
}

/**
 * That date, worded the way the invitation says it.
 *
 * The copy names a day — "until 31 October" — while the stored instant is
 * 05:00 the following morning, so that the last day is whole in every
 * timezone. Rendering the instant directly would advertise the wrong date.
 */
export function inviteOfferEndLabel(end: Date): string {
  const shown = new Date(end.getTime() - 6 * 60 * 60 * 1000);
  return shown.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}

/**
 * How many creator passes one brand may hand out (client offer, 26 Oct 2026):
 * 10 while it is starting out (setup fee paid, in its trial), 100 once it is on
 * the paid plan. Both configurable. A brand whose sign-up code set its own
 * limit (10 for Brooklyn) keeps that instead; see invitePasses in routes.ts.
 */
export function inviteCapPerBrand(paying = true): number {
  const raw = Number(paying ? process.env.INVITE_VOUCHER_CAP : process.env.INVITE_VOUCHER_CAP_STARTER);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : paying ? 100 : 10;
}

/**
 * On the paid plan: an active subscription whose trial is over. Stripe's
 * `trialing` is stored as 'active' (mapStripeStatus), so the trial is told
 * apart by its length from the day they subscribed.
 */
export function isPayingBrand(
  sub: { status: string; subscribedAt: Date | string | null } | null | undefined,
  trialDays: number,
  now: Date = new Date(),
): boolean {
  if (!sub || sub.status !== "active" || !sub.subscribedAt) return false;
  return new Date(sub.subscribedAt).getTime() + trialDays * 86_400_000 <= now.getTime();
}

/** Groups every voucher a brand minted through invitations, for counting and admin. */
export function inviteBatchId(brandId: string): string {
  return `invite:${brandId}`;
}

/**
 * The voucher an invitation carries.
 *
 * Single-use and creator-only: an invitation is for one named person, and a
 * code that opened a Brand or Publisher seat would hand out the paid tiers.
 */
export function inviteVoucherFields(args: {
  code: string;
  brandId: string;
  brandName: string;
  creatorEmail: string;
  invitedByUserId: string | null;
  /** The inviting brand's own offer end, when they came in on a voucher. */
  offerEnd?: Date | null;
  /** When the invitation is sent. Given, a date that has passed is never used. */
  now?: Date;
}) {
  return {
    code: args.code,
    label: `Invitation from ${args.brandName}`.slice(0, 200),
    grantType: "free_access" as const,
    brandUserId: null,
    roleRestriction: "creator",
    maxRedemptions: 1,
    activeFrom: null,
    expiresAt: args.now ? liveInviteOfferEnd(args.offerEnd, args.now) : inviteOfferEndFor(args.offerEnd),
    createdBy: args.invitedByUserId,
    batchId: inviteBatchId(args.brandId),
    assignedTo: args.creatorEmail.slice(0, 200),
    partner: args.brandName.slice(0, 200),
  };
}
