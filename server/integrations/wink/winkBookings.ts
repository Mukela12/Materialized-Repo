/**
 * WINK booking webhooks: the parts with no network or database in them.
 *
 * Each creator's WINK account has a webhook that tells MTRLZD about the stays
 * booked through it (winkAccounts.ts registers it). This file checks WINK's
 * signature, reads the booking out of an event, and works out what the event
 * does to the creator's 5% share. server/winkLedger.ts stores it.
 *
 * WINK's terms (Demand Partner Payment Terms 1.1, clauses 3.1 and 4.1): its
 * commission becomes available within 24 hours of check-in, and is reversed
 * when a booking is cancelled, refunded or a no-show. So a share stays pending
 * until WINK says the money is available, and is reversed if the stay falls
 * through first.
 */
import { createHmac, timingSafeEqual } from "crypto";

/** The creator's share of each stay booked from their videos (Beth, 27 Nov 2026). */
export const CREATOR_SHARE_PCT = 5;

/**
 * When WINK's funds.available event never arrives, a share still becomes
 * payable this many days after check-in if the booking has not been cancelled
 * by then. WINK's commission is available within a day of check-in; the extra
 * days leave time for a no-show cancellation to reach us first.
 */
export const FALLBACK_DAYS_AFTER_CHECK_IN = 7;

/** The events registered on each creator's WINK account. */
export const WINK_BOOKING_EVENTS = [
  "booking.create",
  "booking.cancelled",
  "booking.failed",
  "booking.refund.partial",
  "booking.refund.full",
  "booking.funds.available",
] as const;

/** WINK rejects deliveries older than this, and so do we (its own guidance). */
const SIGNATURE_TOLERANCE_SEC = 300;

/**
 * WINK-Signature: t=<unix seconds>,v1=<hex>. v1 is the lowercase hex
 * HMAC-SHA256 of `${t}.${rawBody}`, keyed with the webhook's whsec_ secret as
 * it is. During a secret rotation the header can carry two v1 values.
 */
export function verifyWinkSignature(
  rawBody: Buffer | string | undefined,
  header: string | undefined,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!rawBody || !header || !secret) return false;
  let t: number | null = null;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && /^\d+$/.test(v ?? "")) t = Number(v);
    else if (k === "v1" && /^[0-9a-f]{64}$/i.test(v ?? "")) sigs.push(v.toLowerCase());
  }
  if (t == null || sigs.length === 0) return false;
  if (Math.abs(nowSec - t) > SIGNATURE_TOLERANCE_SEC) return false;
  const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${body}`).digest("hex"));
  return sigs.some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** Digits after the decimal point for a currency: 2 for USD, 0 for JPY, 3 for KWD. */
export function currencyExponent(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** WINK sends money as a decimal ("450.50"); rows keep whole minor units. */
export function toMinor(amount: unknown, currency: string): number | null {
  const n = typeof amount === "string" ? Number(amount) : typeof amount === "number" ? amount : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10 ** currencyExponent(currency));
}

export type WinkBookingEventType = (typeof WINK_BOOKING_EVENTS)[number];

export interface WinkBookingEvent {
  eventId: string | null;
  type: WinkBookingEventType;
  /** The WINK account the delivery is for: the creator's account. */
  ownerIdentifier: string;
  bookingIdentifier: string;
  bookingCode: string | null;
  hotelName: string | null;
  checkIn: string | null;
  checkOut: string | null;
  winkStatus: string | null;
  totalMinor: number;
  currency: string;
  refundedMinor: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

/** A booking event as WINK sends it, or null if it is not one we act on. */
export function readBookingEvent(body: any, headerEventId?: string | null): WinkBookingEvent | null {
  const type = body?.type;
  if (!(WINK_BOOKING_EVENTS as readonly string[]).includes(type)) return null;
  const b = body?.object;
  const owner = body?.ownerIdentifier;
  if (!b || typeof owner !== "string" || typeof b.bookingIdentifier !== "string") return null;
  const currency = String(b.total?.currency ?? b.hotel?.currencyCode ?? "").toUpperCase();
  if (!CURRENCY.test(currency)) return null;
  const totalMinor = toMinor(b.total?.amount, currency);
  if (totalMinor == null) return null;
  const refundCurrency = String(b.refund?.amount?.currency ?? currency).toUpperCase();
  const refunded =
    b.refund?.status === "SUCCEEDED" && refundCurrency === currency ? toMinor(b.refund?.amount?.amount, currency) ?? 0 : 0;
  const date = (v: unknown) => (typeof v === "string" && ISO_DATE.test(v.slice(0, 10)) ? v.slice(0, 10) : null);
  return {
    eventId: typeof body.id === "string" ? body.id : headerEventId ?? null,
    type,
    ownerIdentifier: owner,
    bookingIdentifier: b.bookingIdentifier.slice(0, 100),
    bookingCode: typeof b.bookingCode === "string" ? b.bookingCode.slice(0, 64) : null,
    hotelName: typeof b.hotel?.name === "string" ? b.hotel.name.slice(0, 200) : null,
    checkIn: date(b.stay?.checkIn),
    checkOut: date(b.stay?.checkOut),
    winkStatus: typeof b.status === "string" ? b.status : null,
    totalMinor,
    currency,
    refundedMinor: Math.min(refunded, totalMinor),
  };
}

/** WINK statuses after which no commission will be paid. */
const DEAD_STATUSES = new Set(["CANCELLED", "FULLY_REFUNDED", "FAILED", "PAYMENT_FAILED"]);

export function fellThrough(e: Pick<WinkBookingEvent, "type" | "winkStatus" | "totalMinor" | "refundedMinor">): boolean {
  if (e.type === "booking.cancelled" || e.type === "booking.failed" || e.type === "booking.refund.full") return true;
  if (e.winkStatus && DEAD_STATUSES.has(e.winkStatus)) return true;
  return e.totalMinor > 0 && e.refundedMinor >= e.totalMinor;
}

export type ShareStatus = "pending" | "approved" | "paid" | "reversed" | "rejected";

export interface BookingRowState {
  status: ShareStatus;
  totalMinor: number;
  refundedMinor: number;
  fundsAvailableAt: Date | null;
  amountCents: number | null;
  reversedAfterPaidAt: Date | null;
}

/**
 * What an event does to a booking's row. A cancellation or full refund ends
 * it; if the creator was already paid it is flagged for an admin, because the
 * payout engine never claws money back on its own. A partial refund shrinks a
 * share that has not been paid yet.
 */
export function applyEvent(row: BookingRowState | null, e: WinkBookingEvent, now: Date): BookingRowState {
  const base: BookingRowState = row ?? {
    status: "pending",
    totalMinor: e.totalMinor,
    refundedMinor: 0,
    fundsAvailableAt: null,
    amountCents: null,
    reversedAfterPaidAt: null,
  };
  const next: BookingRowState = { ...base, refundedMinor: Math.max(base.refundedMinor, e.refundedMinor) };

  if (fellThrough({ ...e, refundedMinor: next.refundedMinor })) {
    if (next.status === "paid") {
      next.reversedAfterPaidAt = next.reversedAfterPaidAt ?? now;
    } else if (next.status !== "reversed") {
      next.status = "reversed";
    }
    return next;
  }
  if (e.type === "booking.funds.available" && next.status === "pending") {
    next.fundsAvailableAt = next.fundsAvailableAt ?? now;
  }
  // A partial refund after the share was set: scale the unpaid share down.
  if (next.status === "approved" && next.amountCents != null && next.refundedMinor > base.refundedMinor && next.totalMinor > 0) {
    next.amountCents = Math.floor((next.amountCents * (next.totalMinor - next.refundedMinor)) / (next.totalMinor - base.refundedMinor));
  }
  return next;
}

/** Whether a pending share can become payable now. */
export function isDue(
  row: { status: string; fundsAvailableAt: Date | null; checkIn: string | null },
  now: Date,
): boolean {
  if (row.status !== "pending") return false;
  if (row.fundsAvailableAt) return true;
  if (!row.checkIn || !ISO_DATE.test(row.checkIn)) return false;
  const due = new Date(`${row.checkIn}T00:00:00Z`).getTime() + FALLBACK_DAYS_AFTER_CHECK_IN * 86_400_000;
  return now.getTime() >= due;
}

/**
 * The creator's share in the payout currency, in cents. `rate` is one unit of
 * the hotel's currency in the payout currency. Rounded down: a creator is
 * never paid a fraction of a cent more than they earned.
 */
export function shareCents(
  totalMinor: number,
  refundedMinor: number,
  currency: string,
  rate: number,
  ratePct: number = CREATOR_SHARE_PCT,
): number {
  const kept = Math.max(0, totalMinor - refundedMinor);
  const major = kept / 10 ** currencyExponent(currency);
  return Math.max(0, Math.floor(major * rate * ratePct + 1e-9));
}
