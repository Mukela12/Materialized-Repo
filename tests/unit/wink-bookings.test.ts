import { describe, it, expect } from 'vitest';
import { createHmac } from 'crypto';
import {
  verifyWinkSignature, readBookingEvent, applyEvent, isDue, shareCents, toMinor, currencyExponent,
  CREATOR_SHARE_PCT, FALLBACK_DAYS_AFTER_CHECK_IN, type WinkBookingEvent,
} from '../../server/integrations/wink/winkBookings';
import { sanitizeUser } from '../../server/serializers';
import { WINK_ID_PREFIX, BONUS_ID_PREFIX } from '../../server/payouts';

const secret = 'whsec_test_secret';
const sign = (body: string, t: number, key = secret) =>
  `t=${t},v1=${createHmac('sha256', key).update(`${t}.${body}`).digest('hex')}`;

describe('WINK webhook signature', () => {
  const body = '{"type":"booking.create"}';
  const now = 1_800_000_000;

  it('accepts WINK\'s signature over t.rawBody', () => {
    expect(verifyWinkSignature(Buffer.from(body), sign(body, now), secret, now)).toBe(true);
  });

  it('accepts either signature during a secret rotation', () => {
    const header = `t=${now},v1=${'0'.repeat(64)},v1=${sign(body, now).split('v1=')[1]}`;
    expect(verifyWinkSignature(body, header, secret, now)).toBe(true);
  });

  it('rejects a changed body, a wrong secret, an old delivery and junk', () => {
    expect(verifyWinkSignature(body + ' ', sign(body, now), secret, now)).toBe(false);
    expect(verifyWinkSignature(body, sign(body, now, 'whsec_other'), secret, now)).toBe(false);
    expect(verifyWinkSignature(body, sign(body, now - 301), secret, now)).toBe(false);
    expect(verifyWinkSignature(body, undefined, secret, now)).toBe(false);
    expect(verifyWinkSignature(body, 'v1=abc', secret, now)).toBe(false);
    expect(verifyWinkSignature(undefined, sign(body, now), secret, now)).toBe(false);
  });
});

const created = {
  id: 'evt_1', type: 'booking.create', ownerIdentifier: 'acct-1',
  object: {
    bookingIdentifier: 'bk-1', bookingCode: 'WX12', status: 'PAYMENT_SUCCEEDED',
    hotel: { name: 'Hotel Wink', currencyCode: 'THB' },
    stay: { checkIn: '2026-12-20', checkOut: '2026-12-22', nights: 2 },
    total: { amount: 9000.5, currency: 'THB' }, refundState: 'NONE',
    booker: { email: 'guest@example.com' },
  },
};

describe('reading a booking event', () => {
  it('keeps what the share needs and nothing about the guest', () => {
    const e = readBookingEvent(created)!;
    expect(e).toMatchObject({
      type: 'booking.create', ownerIdentifier: 'acct-1', bookingIdentifier: 'bk-1', hotelName: 'Hotel Wink',
      checkIn: '2026-12-20', checkOut: '2026-12-22', totalMinor: 900050, currency: 'THB', refundedMinor: 0,
    });
    expect(JSON.stringify(e)).not.toContain('guest@example.com');
  });

  it('ignores events it does not act on and bookings without a total', () => {
    expect(readBookingEvent({ ...created, type: 'booking.review.created' })).toBeNull();
    expect(readBookingEvent({ ...created, object: { ...created.object, total: { currency: 'THB' } } })).toBeNull();
    expect(readBookingEvent({ ...created, ownerIdentifier: undefined })).toBeNull();
  });

  it('counts a refund only once it has gone through', () => {
    const refund = (status: string) => readBookingEvent({ ...created, type: 'booking.refund.partial',
      object: { ...created.object, refund: { status, amount: { amount: 1000, currency: 'THB' } } } })!;
    expect(refund('PENDING').refundedMinor).toBe(0);
    expect(refund('SUCCEEDED').refundedMinor).toBe(100000);
  });

  it('knows each currency\'s minor units', () => {
    expect(currencyExponent('USD')).toBe(2);
    expect(currencyExponent('JPY')).toBe(0);
    expect(currencyExponent('KWD')).toBe(3);
    expect(toMinor('450.50', 'USD')).toBe(45050);
    expect(toMinor(-1, 'USD')).toBeNull();
  });
});

describe('what an event does to the creator\'s share', () => {
  const e = readBookingEvent(created)!;
  const now = new Date('2026-12-01T00:00:00Z');
  const ev = (type: string, extra: Partial<WinkBookingEvent> = {}) => ({ ...e, type, ...extra } as WinkBookingEvent);

  it('a new booking is pending, not payable', () => {
    expect(applyEvent(null, e, now)).toMatchObject({ status: 'pending', amountCents: null, fundsAvailableAt: null });
  });

  it('funds available marks it ready to pay', () => {
    const s = applyEvent(applyEvent(null, e, now), ev('booking.funds.available'), now);
    expect(s.fundsAvailableAt).toEqual(now);
    expect(s.status).toBe('pending');
  });

  it('a cancellation, failure, full refund or no-show ends it before payment', () => {
    for (const t of ['booking.cancelled', 'booking.failed', 'booking.refund.full']) {
      expect(applyEvent(applyEvent(null, e, now), ev(t), now).status).toBe('reversed');
    }
    expect(applyEvent(null, ev('booking.create', { winkStatus: 'CANCELLED' }), now).status).toBe('reversed');
  });

  it('a stay that falls through after payment is flagged, never silently un-paid', () => {
    const paid = { status: 'paid' as const, totalMinor: 900050, refundedMinor: 0, fundsAvailableAt: now, amountCents: 1326, reversedAfterPaidAt: null };
    const s = applyEvent(paid, ev('booking.cancelled'), now);
    expect(s.status).toBe('paid');
    expect(s.reversedAfterPaidAt).toEqual(now);
  });

  it('a partial refund shrinks an approved share that has not been paid', () => {
    const approved = { status: 'approved' as const, totalMinor: 100000, refundedMinor: 0, fundsAvailableAt: now, amountCents: 1000, reversedAfterPaidAt: null };
    const s = applyEvent(approved, ev('booking.refund.partial', { totalMinor: 100000, refundedMinor: 25000 }), now);
    expect(s).toMatchObject({ status: 'approved', amountCents: 750, refundedMinor: 25000 });
  });

  it('a late create never reopens a cancelled booking', () => {
    const reversed = applyEvent(applyEvent(null, e, now), ev('booking.cancelled'), now);
    expect(applyEvent(reversed, e, now).status).toBe('reversed');
    expect(applyEvent(reversed, ev('booking.funds.available'), now).status).toBe('reversed');
  });
});

describe('when a share becomes payable', () => {
  const now = new Date('2026-12-30T00:00:00Z');
  it('as soon as WINK says the funds are available', () => {
    expect(isDue({ status: 'pending', fundsAvailableAt: now, checkIn: '2027-01-10' }, now)).toBe(true);
  });
  it(`otherwise ${FALLBACK_DAYS_AFTER_CHECK_IN} days after check-in`, () => {
    expect(isDue({ status: 'pending', fundsAvailableAt: null, checkIn: '2026-12-23' }, now)).toBe(true);
    expect(isDue({ status: 'pending', fundsAvailableAt: null, checkIn: '2026-12-24' }, now)).toBe(false);
    expect(isDue({ status: 'pending', fundsAvailableAt: null, checkIn: null }, now)).toBe(false);
  });
  it('never once reversed or already approved', () => {
    expect(isDue({ status: 'reversed', fundsAvailableAt: now, checkIn: '2026-12-01' }, now)).toBe(false);
    expect(isDue({ status: 'approved', fundsAvailableAt: now, checkIn: '2026-12-01' }, now)).toBe(false);
  });
});

describe('the creator\'s share in dollars', () => {
  it(`is ${CREATOR_SHARE_PCT}% of the stay, converted and rounded down`, () => {
    expect(shareCents(45000, 0, 'USD', 1)).toBe(2250);               // $450 -> $22.50
    expect(shareCents(900050, 0, 'THB', 0.029473)).toBe(1326);       // 9,000.50 THB -> $265.27 -> $13.26
    expect(shareCents(100000, 25000, 'USD', 1)).toBe(3750);          // refund taken off first
    expect(shareCents(5000, 0, 'JPY', 0.0066)).toBe(165);            // yen has no minor units
    expect(shareCents(100, 200, 'USD', 1)).toBe(0);
  });
});

describe('payout routing and privacy', () => {
  it('hotel shares have their own id prefix', () => {
    expect(WINK_ID_PREFIX).not.toBe(BONUS_ID_PREFIX);
    expect(WINK_ID_PREFIX.startsWith(BONUS_ID_PREFIX)).toBe(false);
  });
  it('the webhook secret never leaves the server', () => {
    const safe = sanitizeUser({ id: 'u', password: 'x', winkWebhookSecret: 'enc:abc' } as any);
    expect('winkWebhookSecret' in safe).toBe(false);
  });
});

describe('test-site bookings are never paid', () => {
  const read = (f: string) => require('fs').readFileSync(require('path').join(__dirname, '../../server', f), 'utf8');
  it('the payout run only takes shares from WINK\'s live site', () => {
    const ledger = read('winkLedger.ts');
    const fn = ledger.slice(ledger.indexOf('export async function getApprovedWinkShares'));
    expect(fn.slice(0, fn.indexOf('\n}\n'))).toMatch(/eq\(winkBookings\.winkEnv, "production"\)/);
  });
  it('the creator dashboard only counts shares from WINK\'s live site', () => {
    expect(read('creatorDashboard.ts')).toMatch(/from wink_bookings\s+where creator_id = \$\{me\} and wink_env = 'production'/);
  });
});
