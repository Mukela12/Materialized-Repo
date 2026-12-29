/**
 * The one sentence about how people are paid, used everywhere it is said.
 *
 * The UI review (28 Dec 2026) found the app saying three different things:
 * "paid to your bank through Stripe" on the payout banner, "paid to you
 * directly by the brand, not through Materialized" under the same screen's
 * stats (written 27 Jul, before commissions existed), and "monthly" on the
 * publisher's settings. What the server does (server/commissionHold.ts,
 * server/payouts.ts, server/scheduler.ts): a commission is held for
 * COMMISSION_HOLD_DAYS (30), then paid by Stripe transfer on the Monday run.
 */
export const DEFAULT_HOLD_DAYS = 30;

export function payoutSentence(holdDays: number = DEFAULT_HOLD_DAYS): string {
  return `Commission is paid to your bank through Stripe, ${holdDays} days after the sale, on the Monday payout run.`;
}
