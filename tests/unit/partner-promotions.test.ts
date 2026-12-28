import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  defaultDates, promotionPhase, entriesOpenAt, countingWindow, rankEntries, promotionInputSchema, dayLabel,
} from '../../shared/partnerPromotions';

// Clipur's January promotion as Beth set it (20 Dec 2026).
const jan = { entriesOpen: '2027-01-01', entriesClose: '2027-01-13', measureFrom: '2027-01-14', measureUntil: '2027-02-12', announceOn: '2027-02-14' };

describe('partner promotion calendar', () => {
  it('a month defaults to entries 1-13, counted 14th to the 12th of the next month, winner on the 14th', () => {
    expect(defaultDates('2027-01')).toEqual(jan);
    expect(defaultDates('2026-12')!.measureUntil).toBe('2027-01-12');
    expect(defaultDates('2027-13')).toBeNull();
    expect(defaultDates('nope')).toBeNull();
  });

  it('entries are open from the start of the 1st to the end of the 13th, UTC', () => {
    expect(entriesOpenAt(jan, new Date('2026-12-31T23:59:59Z'))).toBe(false);
    expect(entriesOpenAt(jan, new Date('2027-01-01T00:00:00Z'))).toBe(true);
    expect(entriesOpenAt(jan, new Date('2027-01-13T23:59:59Z'))).toBe(true);
    expect(entriesOpenAt(jan, new Date('2027-01-14T00:00:00Z'))).toBe(false);
  });

  it('walks through each phase', () => {
    expect(promotionPhase(jan, new Date('2026-12-28T12:00:00Z'))).toBe('upcoming');
    expect(promotionPhase(jan, new Date('2027-01-05T12:00:00Z'))).toBe('open');
    expect(promotionPhase(jan, new Date('2027-01-20T12:00:00Z'))).toBe('counting');
    expect(promotionPhase(jan, new Date('2027-02-13T12:00:00Z'))).toBe('judging');
    expect(promotionPhase(jan, new Date('2027-02-14T00:00:00Z'))).toBe('announced');
    const gap = { ...jan, measureFrom: '2027-01-16' };
    expect(promotionPhase(gap, new Date('2027-01-15T12:00:00Z'))).toBe('between');
  });

  it('views, clicks and sales count only from the 14th, and stop at the end of the 12th', () => {
    expect(countingWindow(jan, new Date('2027-01-10T00:00:00Z'))).toBeNull();
    const mid = countingWindow(jan, new Date('2027-01-20T09:00:00Z'))!;
    expect(mid.from.toISOString()).toBe('2027-01-14T00:00:00.000Z');
    expect(mid.to.toISOString()).toBe('2027-01-20T09:00:00.000Z');
    const after = countingWindow(jan, new Date('2027-03-01T00:00:00Z'))!;
    expect(after.to.toISOString()).toBe('2027-02-13T00:00:00.000Z');
  });

  it('the most sales leads, then clicks, then views', () => {
    const ranked = rankEntries([
      { title: 'A', sales: 1, clicks: 50, views: 900 },
      { title: 'B', sales: 3, clicks: 2, views: 10 },
      { title: 'C', sales: 1, clicks: 60, views: 5 },
    ]);
    expect(ranked.map((r) => r.title)).toEqual(['B', 'C', 'A']);
  });

  it('labels a stored day without shifting it a day', () => {
    expect(dayLabel('2027-01-13')).toBe('13 January');
    expect(dayLabel('2027-02-14', true)).toBe('14 February 2027');
  });
});

describe('admin input', () => {
  const ok = { partnerLabel: 'Clipur', title: 'MTRLZD x Clipur', ...jan };
  it('fills the $2,000 prize and the 50 creators minimum', () => {
    const p = promotionInputSchema.parse(ok);
    expect(p.prize).toBe('$2,000');
    expect(p.minCreators).toBe(50);
    expect(p.enabled).toBe(true);
  });
  it('refuses dates out of order', () => {
    expect(promotionInputSchema.safeParse({ ...ok, entriesClose: '2026-12-31' }).success).toBe(false);
    expect(promotionInputSchema.safeParse({ ...ok, measureFrom: '2026-12-20' }).success).toBe(false);
    expect(promotionInputSchema.safeParse({ ...ok, measureUntil: '2027-01-10' }).success).toBe(false);
    expect(promotionInputSchema.safeParse({ ...ok, announceOn: '2027-02-01' }).success).toBe(false);
    expect(promotionInputSchema.safeParse({ ...ok, partnerLabel: ' ' }).success).toBe(false);
  });
});

describe('wiring', () => {
  const read = (p: string) => fs.readFileSync(path.join(__dirname, '../..', p), 'utf8');
  it('the promotion tables stay out of the Drizzle schema, so no generic PATCH can write them', () => {
    expect(read('shared/schema.ts')).not.toMatch(/partner_promotions|promotion_entries/);
  });
  it('an entry checks the owner, that the video is published, the window and the partner', () => {
    const src = read('server/partnerPromotions.ts');
    expect(src).toMatch(/v\.creator_id !== userId/);
    expect(src).toMatch(/v\.status !== "published"/);
    expect(src).toMatch(/!entriesOpenAt\(dates\(r\), now\)/);
    expect(src).toMatch(/!\(await isCredited\(userId, r\)\)/);
  });
  it('creators count by the partner name on their code, so a partner with no account still counts', () => {
    expect(read('server/partnerPromotions.ts')).toMatch(/lower\(trim\(coalesce\(f\.partner, ''\)\)\) = lower\(trim\(\$\{label\}\)\)/);
  });
  it('admin routes are admin-only and the partner route shows only their own promotions', () => {
    const routes = read('server/routes.ts');
    expect(routes).toMatch(/app\.get\("\/api\/admin\/promotions", requireAdmin/);
    expect(routes).toMatch(/app\.post\("\/api\/admin\/promotions", requireAdmin/);
    expect(routes).toMatch(/app\.patch\("\/api\/admin\/promotions\/:id", requireAdmin/);
    expect(routes).toMatch(/promotionsForPartner\(userId\)/);
  });
  it('the publish form swaps the site-wide challenge box for the partner promotion, never both', () => {
    const modal = read('client/src/components/VideoUploadModal.tsx');
    expect(modal).toMatch(/offerChallenge && !promotion && toolkit\?\.challenge\.enabled/);
    expect(modal).toMatch(/Enter the \{promotion\.prize\} Promotion/);
  });
});
