/**
 * Unlocking the Creator Toolkit's partner tools (client, 1 Dec 2026): $15 for
 * a month by card, or a wallet token, with admins and paid plans included.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  DEFAULT_TOOLKIT, TOOLKIT_MONTH_DAYS, TOOLKIT_MONTH_USD, TOOLKIT_TOKENS, TOOLKIT_TOKEN_DAYS, TOOLKIT_UNLOCK_OFFER, lockedTool, toolkitSchema,
} from '../../shared/creatorToolkit';
import { TOKEN_USD } from '../../shared/pricing';
import {
  TOOLKIT_CHECKOUT_PURPOSE, TOOLKIT_MONTH_CENTS, accessOf, checkToolkitCheckout, includedReason, tokenSpendRef,
} from '../../server/toolkitAccess';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '../..', p), 'utf8');

describe('the offer', () => {
  it('is $15 for 30 days, or one token for 90', () => {
    expect(TOOLKIT_UNLOCK_OFFER).toEqual({ priceUsd: 15, days: 30, tokens: 1, tokenDays: 90 });
    expect(TOOLKIT_MONTH_CENTS).toBe(1500);
  });

  it('a token never buys less time than its value would by card', () => {
    const cardValueOfTokenPeriod = (TOOLKIT_TOKEN_DAYS / TOOLKIT_MONTH_DAYS) * TOOLKIT_MONTH_USD;
    expect(cardValueOfTokenPeriod).toBeLessThanOrEqual(TOKEN_USD * TOOLKIT_TOKENS);
    expect(cardValueOfTokenPeriod).toBeGreaterThan(TOOLKIT_MONTH_USD);
  });
});

describe('who has the tools without unlocking', () => {
  it('admins, paid plans and everyone when the lock is off', () => {
    expect(includedReason(true, { isAdmin: true }, null)).toBe('admin');
    expect(includedReason(true, { isAdmin: false }, { status: 'active' })).toBe('plan');
    expect(includedReason(true, {}, { status: 'trialing' })).toBe('plan');
    expect(includedReason(false, {}, null)).toBe('open');
  });

  it('a free account, a lapsed plan and a cancelled one need an unlock', () => {
    expect(includedReason(true, {}, null)).toBeNull();
    expect(includedReason(true, {}, undefined)).toBeNull();
    expect(includedReason(true, {}, { status: 'canceled' })).toBeNull();
    expect(includedReason(true, {}, { status: 'past_due' })).toBeNull();
  });
});

describe('access', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');

  it('is locked with nothing bought, and with an unlock that has run out', () => {
    expect(accessOf(null, null, now)).toEqual({ unlocked: false, reason: null, until: null });
    expect(accessOf(null, now - 1, now)).toEqual({ unlocked: false, reason: null, until: null });
  });

  it('a running unlock gives access until its end', () => {
    const end = Date.parse('2026-12-31T12:00:00Z');
    expect(accessOf(null, end, now)).toEqual({ unlocked: true, reason: 'unlock', until: '2026-12-31T12:00:00.000Z' });
  });

  it('an included account stays included, whatever it has bought', () => {
    expect(accessOf('plan', null, now)).toEqual({ unlocked: true, reason: 'plan', until: null });
    expect(accessOf('admin', now + 1000, now).reason).toBe('admin');
  });
});

describe('a locked card', () => {
  it('carries its name and picture, and nothing that could be used', () => {
    const tool = { ...DEFAULT_TOOLKIT.tools[0], enabled: true, name: 'Shooting Draft', tagline: 'Plan a shoot', posterUrl: 'https://x.com/p.jpg',
      videoUrl: 'https://x.com/v.mp4', linkUrl: 'https://partner.com/?ref=mtrlzd', voucherCode: 'MTRLZD20', slot: 0 };
    const l = lockedTool(tool);
    expect(l).toMatchObject({ name: 'Shooting Draft', tagline: 'Plan a shoot', posterUrl: 'https://x.com/p.jpg', slot: 0, locked: true, hasVoucher: true });
    expect(l.videoUrl).toBe('');
    expect(l.linkUrl).toBe('');
    expect(l.voucherCode).toBe('');
    expect(JSON.stringify(l)).not.toMatch(/MTRLZD20|partner\.com|v\.mp4/);
    expect(lockedTool({ ...tool, voucherCode: '  ' }).hasVoucher).toBe(false);
  });

  it('the lock is on unless admin switches it off, including for content saved before it existed', () => {
    const { lockTools: _dropped, ...saved } = DEFAULT_TOOLKIT;
    expect(toolkitSchema.parse(saved).lockTools).toBe(true);
    expect(toolkitSchema.parse({ ...DEFAULT_TOOLKIT, lockTools: false }).lockTools).toBe(false);
  });
});

describe('a card payment', () => {
  const paid = {
    mode: 'payment' as const, payment_status: 'paid' as const, amount_total: 1500, currency: 'usd',
    metadata: { purpose: TOOLKIT_CHECKOUT_PURPOSE, userId: 'u1' },
  };
  const expected = { amountCents: 1500, currency: 'usd', userId: 'u1' };

  it('counts when Stripe says it is paid in full, for this user', () => {
    expect(checkToolkitCheckout(paid as any, expected)).toEqual({ ok: true, userId: 'u1' });
    // The webhook has no signed-in user: the payer is the one on the session.
    expect(checkToolkitCheckout(paid as any, { amountCents: 1500, currency: 'USD' })).toEqual({ ok: true, userId: 'u1' });
  });

  it('never counts unpaid, underpaid, in another currency, for someone else or for something else', () => {
    const no = (s: object) => expect(checkToolkitCheckout({ ...paid, ...s } as any, expected).ok).toBe(false);
    no({ payment_status: 'unpaid' });
    no({ amount_total: 100 });
    no({ currency: 'eur' });
    no({ mode: 'subscription' });
    no({ metadata: { purpose: TOOLKIT_CHECKOUT_PURPOSE, userId: 'someone-else' } });
    no({ metadata: { purpose: 'library_listing', userId: 'u1' } });
    no({ metadata: { purpose: TOOLKIT_CHECKOUT_PURPOSE } });
  });
});

describe('a token', () => {
  it('is keyed on where the last unlock ended, so one purchase debits once and the next one can', () => {
    expect(tokenSpendRef('u1', null)).toBe('u1:new');
    expect(tokenSpendRef('u1', 1800000000000)).toBe('u1:1800000000000');
    expect(tokenSpendRef('u1', null)).toBe(tokenSpendRef('u1', null));
    expect(tokenSpendRef('u1', 1)).not.toBe(tokenSpendRef('u1', 2));
    expect(tokenSpendRef('u1', null)).not.toBe(tokenSpendRef('u2', null));
  });

  it('is spent through the wallet, and given back once if access cannot be written', () => {
    const src = read('server/toolkitAccess.ts');
    expect(src).toMatch(/reason: "spend_toolkit_access"/);
    expect(src).toMatch(/reason: "spend_refund",\s*spendRefType: SPEND_REFUND_REF_TYPE, spendRefId: spend\.entry\.id/);
    // No path to cash from here.
    expect(src).not.toMatch(/payouts|commissions|createTransfer|transfers\.create/);
  });
});

describe('the server keeps the lock', () => {
  const toolkit = read('server/creatorToolkit.ts');
  const routes = read('server/routes.ts');

  it('a locked viewer is sent locked cards, and the tracked link refuses them', () => {
    expect(toolkit).toContain('access.unlocked ? live.map(');
    expect(toolkit).toContain(': live.map(lockedTool)');
    expect(toolkit).toContain('if (t.lockTools && !(userId && (await toolkitAccessFor(userId, true)).unlocked)) return "locked";');
    expect(routes).toContain('if (to === "locked") return res.redirect(302, `${publicOrigin(req)}/creator`);');
  });

  it('the price is never read from the request, and the wallet debited is the signed-in user\'s', () => {
    const block = routes.slice(routes.indexOf('app.post("/api/toolkit/unlock/checkout"'), routes.indexOf('app.post("/api/videos/:id/challenge"'));
    expect(block).toContain('amountCents: TOOLKIT_MONTH_CENTS');
    expect(block).not.toMatch(/req\.body\??\.(amount|price|days|tokens|userId)/);
    expect(block).toContain('unlockWithTokens(sessionUserId, seenUntil)');
    expect(block).toContain('checkToolkitCheckout(session, { amountCents: TOOLKIT_MONTH_CENTS, currency, userId: sessionUserId })');
  });

  it('the webhook grants the same payment the return page does, once', () => {
    const hooks = read('server/webhookHandlers.ts');
    expect(hooks).toContain("session.metadata?.purpose === TOOLKIT_CHECKOUT_PURPOSE");
    expect(hooks).toContain('await grantFromCheckout(session.id, check.userId, currency);');
    expect(read('migrations/0062_toolkit_unlocks.sql')).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS toolkit_unlocks_ref_uniq ON toolkit_unlocks \(ref\)/);
    expect(read('server/toolkitAccess.ts')).toContain('on conflict (ref) do nothing');
  });
});

describe('the scan galaxy', () => {
  it('is the same galaxy every time, sized for the panel', async () => {
    const { makeGalaxy, starCount } = await import('../../client/src/components/ScanGalaxy');
    expect(starCount(320, 340)).toBe(1813);
    expect(starCount(100, 100)).toBe(1400);
    expect(starCount(2000, 1200)).toBe(3600);
    const a = makeGalaxy(500), b = makeGalaxy(500);
    expect(a).toEqual(b);
    expect(a).toHaveLength(500);
    expect(a.every((s) => s.r > 0 && s.r < 1.4 && s.size > 0 && s.b > 0 && s.b <= 1 && s.c >= 0 && s.c <= 4)).toBe(true);
  });

  it('stands in for the old spinner in the upload scan, and stops with reduced motion or a hidden tab', () => {
    const modal = read('client/src/components/VideoUploadModal.tsx');
    expect(modal).toContain('<ScanGalaxy');
    expect(modal).not.toContain('animate-ping');
    const galaxy = read('client/src/components/ScanGalaxy.tsx');
    expect(galaxy).toContain('prefers-reduced-motion: reduce');
    expect(galaxy).toContain('document.addEventListener("visibilitychange"');
  });
});
