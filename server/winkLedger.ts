/**
 * Stores WINK bookings and turns each creator's 5% share into a payable row
 * for the payout engine. The rules live in integrations/wink/winkBookings.ts;
 * this file only reads and writes rows.
 */
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "./db";
import { users, winkBookings, type User, type WinkBooking } from "@shared/schema";
import {
  applyEvent,
  isDue,
  shareCents,
  CREATOR_SHARE_PCT,
  type BookingRowState,
  type ShareStatus,
  type WinkBookingEvent,
} from "./integrations/wink/winkBookings";
import { usdRate } from "./fx";
import { getPlatformCurrency } from "./feeConfig";

/**
 * One unit of `from` in `to`, through the ECB's dollar rates (server/fx.ts,
 * the same rates in-video checkout uses). Throws when either has no rate, so
 * the share waits rather than being paid at a guess.
 */
async function rateBetween(from: string, to: string): Promise<number> {
  if (from.toUpperCase() === to.toUpperCase()) return 1;
  const [f, t] = await Promise.all([usdRate(from), usdRate(to)]);
  if (!f || !t) throw new Error(`No exchange rate for ${from} to ${to}`);
  return f.rate / t.rate;
}

/** The creator whose WINK account this is, on this WINK site. */
export async function creatorForWinkAccount(entityId: string, env: string): Promise<User | null> {
  const [u] = await db
    .select()
    .from(users)
    .where(and(eq(users.winkEntityId, entityId), eq(users.winkEnv, env)))
    .limit(1);
  return u ?? null;
}

function stateOf(r: WinkBooking): BookingRowState {
  return {
    status: (r.status ?? "pending") as ShareStatus,
    totalMinor: r.totalMinor,
    refundedMinor: r.refundedMinor,
    fundsAvailableAt: r.fundsAvailableAt,
    amountCents: r.amountCents,
    reversedAfterPaidAt: r.reversedAfterPaidAt,
  };
}

/**
 * Record what a WINK event says about a booking. The row is locked while it is
 * changed, so two deliveries at once (WINK retries) cannot both apply.
 */
export async function recordBookingEvent(e: WinkBookingEvent, creator: User, env: string): Promise<WinkBooking> {
  return db.transaction(async (tx) => {
    // Make sure a row exists, then lock it.
    await tx
      .insert(winkBookings)
      .values({
        bookingIdentifier: e.bookingIdentifier,
        bookingCode: e.bookingCode,
        creatorId: creator.id,
        winkEntityId: e.ownerIdentifier,
        winkEnv: env,
        hotelName: e.hotelName,
        checkIn: e.checkIn,
        checkOut: e.checkOut,
        winkStatus: e.winkStatus,
        totalMinor: e.totalMinor,
        currency: e.currency,
        ratePct: String(CREATOR_SHARE_PCT),
        status: "pending",
      })
      .onConflictDoNothing();
    const [row] = await tx
      .select()
      .from(winkBookings)
      .where(and(eq(winkBookings.bookingIdentifier, e.bookingIdentifier), eq(winkBookings.winkEnv, env)))
      .for("update");
    if (row.lastEventId && e.eventId && row.lastEventId === e.eventId) return row;

    const next = applyEvent(stateOf(row), e, new Date());
    const [saved] = await tx
      .update(winkBookings)
      .set({
        status: next.status,
        refundedMinor: next.refundedMinor,
        fundsAvailableAt: next.fundsAvailableAt,
        amountCents: next.amountCents,
        reversedAfterPaidAt: next.reversedAfterPaidAt,
        winkStatus: e.winkStatus ?? row.winkStatus,
        checkIn: e.checkIn ?? row.checkIn,
        checkOut: e.checkOut ?? row.checkOut,
        hotelName: e.hotelName ?? row.hotelName,
        lastEventId: e.eventId ?? row.lastEventId,
        updatedAt: new Date(),
      })
      .where(eq(winkBookings.id, row.id))
      .returning();
    if (next.reversedAfterPaidAt && !row.reversedAfterPaidAt) {
      console.warn(`[wink] booking ${row.id} fell through after the creator was paid; recover it from their next payout`);
    }
    return saved;
  });
}

/**
 * Make shares payable once WINK's commission is available, converting each to
 * the payout currency at today's rate. A booking whose currency has no rate
 * stays pending, and is tried again on the next payout run.
 */
export async function approveDueWinkShares(now: Date = new Date()): Promise<number> {
  const pending = await db.select().from(winkBookings).where(eq(winkBookings.status, "pending"));
  const payout = getPlatformCurrency().toUpperCase();
  let approved = 0;
  for (const r of pending) {
    if (!isDue(r, now)) continue;
    let rate: number;
    try {
      rate = await rateBetween(r.currency, payout);
    } catch (err) {
      console.error(`[wink] no ${r.currency} rate for booking ${r.id}:`, (err as Error)?.message);
      continue;
    }
    const cents = shareCents(r.totalMinor, r.refundedMinor, r.currency, rate, Number(r.ratePct));
    const done = await db
      .update(winkBookings)
      .set({
        status: cents > 0 ? "approved" : "reversed",
        amountCents: cents,
        payoutCurrency: payout,
        fxRate: String(rate),
        updatedAt: new Date(),
      })
      // Only a row still pending: a cancellation that lands meanwhile wins.
      .where(and(eq(winkBookings.id, r.id), eq(winkBookings.status, "pending")))
      .returning({ id: winkBookings.id });
    if (done.length && cents > 0) approved++;
  }
  return approved;
}

/**
 * Shares the payout run pays. Only bookings on WINK's live site: a booking on
 * WINK's test site is paid with a test card, so WINK pays no commission on it
 * and MTRLZD must never pay a creator real money for it. Test bookings still
 * go through every other step, so the admin list shows the flow working.
 */
export async function getApprovedWinkShares(): Promise<WinkBooking[]> {
  return db
    .select()
    .from(winkBookings)
    .where(and(
      eq(winkBookings.status, "approved"),
      isNotNull(winkBookings.amountCents),
      eq(winkBookings.winkEnv, "production"),
    ));
}

export async function markWinkSharesPaid(ids: string[], payoutId: string): Promise<void> {
  if (ids.length === 0) return;
  // Only rows still approved, so a cancellation mid-run is never paid.
  await db
    .update(winkBookings)
    .set({ status: "paid", payoutId, updatedAt: new Date() })
    .where(and(inArray(winkBookings.id, ids), eq(winkBookings.status, "approved")));
}

/** The latest bookings for the admin Payouts screen, with the creator's name. */
export async function recentWinkBookings(limit = 100) {
  return db
    .select({
      id: winkBookings.id,
      bookingCode: winkBookings.bookingCode,
      hotelName: winkBookings.hotelName,
      checkIn: winkBookings.checkIn,
      checkOut: winkBookings.checkOut,
      winkStatus: winkBookings.winkStatus,
      totalMinor: winkBookings.totalMinor,
      currency: winkBookings.currency,
      status: winkBookings.status,
      amountCents: winkBookings.amountCents,
      payoutCurrency: winkBookings.payoutCurrency,
      fundsAvailableAt: winkBookings.fundsAvailableAt,
      reversedAfterPaidAt: winkBookings.reversedAfterPaidAt,
      winkEnv: winkBookings.winkEnv,
      createdAt: winkBookings.createdAt,
      creatorId: winkBookings.creatorId,
      creatorName: users.displayName,
    })
    .from(winkBookings)
    .leftJoin(users, eq(users.id, winkBookings.creatorId))
    .orderBy(desc(winkBookings.createdAt))
    .limit(limit);
}
