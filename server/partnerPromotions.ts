/**
 * Partner promotions: storage, who may enter, and the stats a partner and
 * admin see. The rules and dates are in shared/partnerPromotions.ts.
 *
 * A creator belongs to a promotion's partner when the first code they joined
 * with carries the partner's name (vouchers.partner, e.g. "Clipur" on
 * CLIPUR26), or credits the partner's account the way server/partners.ts
 * credits a sale: named to it, one of its program invites, or the invite of a
 * brand it owns or brought in. The name match lets a partner's creators count
 * before the partner has an account of their own.
 *
 * The tables (migration 0069) are deliberately NOT in the Drizzle schema:
 * entries go through enterPromotion, which checks the window, the owner and
 * the partner.
 */
import { sql } from "drizzle-orm";
import {
  countingWindow, dayEnd, dayStart, entriesOpenAt, promotionPhase, rankEntries,
  type CreatorPromotion, type PromotionInput, type PromotionReport,
} from "@shared/partnerPromotions";

type Db = { execute: (q: any) => Promise<{ rows: any[] }> };
async function db(): Promise<Db> {
  return (await import("./db")).db as unknown as Db;
}

interface Row {
  id: string; partner_label: string; partner_user_id: string | null; partner_name: string | null; title: string; prize: string;
  entries_open: string; entries_close: string; measure_from: string; measure_until: string; announce_on: string;
  min_creators: number; enabled: boolean;
}

/** node-postgres reads a date column as a local Date; keep the day as written. */
function dayOf(v: unknown): string {
  if (v instanceof Date) {
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, "0");
    const d = String(v.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(v).slice(0, 10);
}

function shape(r: any): Row {
  return {
    ...r,
    entries_open: dayOf(r.entries_open),
    entries_close: dayOf(r.entries_close),
    measure_from: dayOf(r.measure_from),
    measure_until: dayOf(r.measure_until),
    announce_on: dayOf(r.announce_on),
    min_creators: Number(r.min_creators),
  };
}

const dates = (r: Row) => ({
  entriesOpen: r.entries_open, entriesClose: r.entries_close, measureFrom: r.measure_from, measureUntil: r.measure_until, announceOn: r.announce_on,
});

const SELECT = sql`
  select p.*, coalesce(nullif(u.display_name, ''), u.username) as partner_name
  from partner_promotions p left join users u on u.id = p.partner_user_id`;

/**
 * The creators credited to a promotion's partner, as a CTE body returning
 * user_id. Mirrors server/partnerSales.ts referralRows, plus the name match.
 */
function creditedCreators(label: string, partnerUserId: string | null) {
  const pu = partnerUserId ?? "";
  return sql`
    with firsts as (
      select distinct on (r.user_id) r.user_id, v.partner, v.referrer_user_id, v.batch_id
      from voucher_redemptions r join vouchers v on v.id = r.voucher_id
      order by r.user_id, r.redeemed_at
    ),
    direct as (
      select f.user_id from firsts f
      where f.user_id <> ${pu} and (
        lower(trim(coalesce(f.partner, ''))) = lower(trim(${label}))
        or (${pu} <> '' and (
          f.referrer_user_id = ${pu}
          or (f.referrer_user_id is null and (f.batch_id = ${"program:" + pu} or f.batch_id like ${"program:" + pu + ":%"}))
          or (f.referrer_user_id is null and f.batch_id in (select 'invite:' || b.id from brands b where b.owner_id = ${pu}))
        ))
      )
    ),
    via as (
      select f.user_id from firsts f
      join brands b on f.batch_id = 'invite:' || b.id
      join direct d on d.user_id = b.owner_id
      where f.referrer_user_id is null and f.user_id <> ${pu}
    ),
    credited as (
      select c.user_id from (select user_id from direct union select user_id from via) c
      join users u on u.id = c.user_id
      where u.role = 'creator'
    )`;
}

async function isCredited(userId: string, r: Row): Promise<boolean> {
  const q = await (await db()).execute(sql`${creditedCreators(r.partner_label, r.partner_user_id)}
    select exists (select 1 from credited where user_id = ${userId}) as ok`);
  return !!q.rows[0]?.ok;
}

/**
 * The promotion a creator can enter right now, or null: switched on, taking
 * entries, and run by the partner that brought the creator in.
 */
export async function promotionForCreator(userId: string, now: Date = new Date()): Promise<CreatorPromotion | null> {
  const today = now.toISOString().slice(0, 10);
  const q = await (await db()).execute(sql`${SELECT}
    where p.enabled and p.entries_open <= ${today}::date and p.entries_close >= ${today}::date
    order by p.entries_close, p.created_at`);
  for (const raw of q.rows) {
    const r = shape(raw);
    if (!entriesOpenAt(dates(r), now)) continue;
    if (await isCredited(userId, r)) {
      return { id: r.id, title: r.title, prize: r.prize, entriesClose: r.entries_close, announceOn: r.announce_on };
    }
  }
  return null;
}

export type PromotionEntryResult = { ok: true } | { ok: false; status: number; error: string };

/** Enter one of the creator's own published videos in a promotion they belong to. */
export async function enterPromotion(promotionId: string, videoId: string, userId: string, now: Date = new Date()): Promise<PromotionEntryResult> {
  const d = await db();
  const v = (await d.execute(sql`select creator_id, status::text as status from videos where id = ${videoId}`)).rows[0];
  if (!v) return { ok: false, status: 404, error: "Video not found" };
  if (v.creator_id !== userId) return { ok: false, status: 403, error: "You can only enter your own videos" };
  if (v.status !== "published") return { ok: false, status: 409, error: "Publish the video first" };
  const raw = (await d.execute(sql`${SELECT} where p.id = ${promotionId}`)).rows[0];
  if (!raw) return { ok: false, status: 404, error: "Promotion not found" };
  const r = shape(raw);
  if (!r.enabled || !entriesOpenAt(dates(r), now)) return { ok: false, status: 409, error: "Entries for this promotion are closed" };
  if (!(await isCredited(userId, r))) return { ok: false, status: 403, error: "This promotion is for another partner's creators" };
  await d.execute(sql`
    insert into promotion_entries (promotion_id, video_id, creator_id) values (${r.id}, ${videoId}, ${userId})
    on conflict do nothing`);
  return { ok: true };
}

/**
 * The full picture for one promotion: creators joined, creators active since
 * entries opened (a published video or a tagged brand), and every entry with
 * its views, clicks and sales in the counting window. Sales are real orders,
 * counted the same way as the Creator Challenge (server/creatorToolkit.ts).
 */
async function report(r: Row, now: Date): Promise<PromotionReport> {
  const d = await db();
  const activeFrom = dayStart(r.entries_open);
  const end = dayEnd(r.measure_until);
  const activeTo = end.getTime() < now.getTime() ? end : now;
  const w = countingWindow(dates(r), now);
  // Before counting starts the numbers are not read; the entries still list.
  const from = w?.from ?? end;
  const to = w?.to ?? end;
  const [counts, entries] = await Promise.all([
    d.execute(sql`${creditedCreators(r.partner_label, r.partner_user_id)}
      select
        (select count(*) from credited)::int as joined,
        (select count(distinct c.user_id) from credited c join videos v on v.creator_id = c.user_id
          where v.created_at >= ${activeFrom} and v.created_at < ${activeTo}
            and (v.status = 'published' or exists (select 1 from video_brands vb where vb.video_id = v.id)))::int as active`),
    d.execute(sql`
      select e.video_id, e.entered_at, v.title, v.thumbnail_url, coalesce(nullif(u.display_name, ''), u.username) as creator,
        (select count(*) from analytics_events a where a.video_id = e.video_id and a.event_type = 'view' and a.created_at >= ${from} and a.created_at < ${to})::int as views,
        (select count(*) from analytics_events a where a.video_id = e.video_id and a.event_type = 'click' and a.created_at >= ${from} and a.created_at < ${to})::int as clicks,
        ((select count(*) from platform_fee_accruals f where f.video_id = e.video_id and f.attribution_state = 'attributed' and f.status <> 'void'
            and f.occurred_at >= ${from} and f.occurred_at < ${to})
         + (select count(*) from video_orders o where o.video_id = e.video_id and o.status = 'paid' and o.paid_at >= ${from} and o.paid_at < ${to}
            and not exists (select 1 from platform_fee_accruals f where f.store_connection_id is null and f.external_order_id = o.stripe_checkout_session_id)))::int as sales
      from promotion_entries e join videos v on v.id = e.video_id join users u on u.id = e.creator_id
      where e.promotion_id = ${r.id}`),
  ]);
  const c = counts.rows[0] ?? { joined: 0, active: 0 };
  const list = rankEntries((entries.rows as any[]).map((e) => ({
    videoId: e.video_id as string,
    title: (e.title as string) || "Untitled video",
    thumbnailUrl: (e.thumbnail_url as string | null) ?? null,
    creator: (e.creator as string) || "Creator",
    enteredAt: new Date(e.entered_at).toISOString(),
    views: Number(e.views),
    clicks: Number(e.clicks),
    sales: Number(e.sales),
  })));
  return {
    id: r.id,
    partnerLabel: r.partner_label,
    partnerUserId: r.partner_user_id,
    partnerName: r.partner_name,
    title: r.title,
    prize: r.prize,
    ...dates(r),
    minCreators: r.min_creators,
    enabled: r.enabled,
    phase: promotionPhase(dates(r), now),
    creatorsJoined: Number(c.joined),
    activeCreators: Number(c.active),
    valid: Number(c.active) >= r.min_creators,
    counting: !!w,
    entries: list,
  };
}

/**
 * A partner's own promotions: named to their account, or (before admin links
 * one) carrying the same name as their partner program.
 */
export async function promotionsForPartner(userId: string, now: Date = new Date()): Promise<PromotionReport[]> {
  const q = await (await db()).execute(sql`${SELECT}
    where p.enabled and (
      p.partner_user_id = ${userId}
      or (p.partner_user_id is null and exists (
        select 1 from program_senders ps where ps.user_id = ${userId} and lower(trim(ps.program_name)) = lower(trim(p.partner_label))))
    )
    order by p.entries_open desc`);
  return Promise.all(q.rows.map((r) => report(shape(r), now)));
}

export async function allPromotions(now: Date = new Date()): Promise<PromotionReport[]> {
  const q = await (await db()).execute(sql`${SELECT} order by p.entries_open desc, p.created_at desc limit 200`);
  return Promise.all(q.rows.map((r) => report(shape(r), now)));
}

export async function createPromotion(p: PromotionInput, by: string): Promise<string> {
  const q = await (await db()).execute(sql`
    insert into partner_promotions (partner_label, partner_user_id, title, prize, entries_open, entries_close, measure_from, measure_until, announce_on, min_creators, enabled, created_by)
    values (${p.partnerLabel}, ${p.partnerUserId || null}, ${p.title}, ${p.prize}, ${p.entriesOpen}::date, ${p.entriesClose}::date, ${p.measureFrom}::date,
      ${p.measureUntil}::date, ${p.announceOn}::date, ${p.minCreators}, ${p.enabled}, ${by})
    returning id`);
  return q.rows[0].id as string;
}

export async function updatePromotion(id: string, p: PromotionInput): Promise<boolean> {
  const q = await (await db()).execute(sql`
    update partner_promotions set partner_label = ${p.partnerLabel}, partner_user_id = ${p.partnerUserId || null}, title = ${p.title}, prize = ${p.prize},
      entries_open = ${p.entriesOpen}::date, entries_close = ${p.entriesClose}::date, measure_from = ${p.measureFrom}::date,
      measure_until = ${p.measureUntil}::date, announce_on = ${p.announceOn}::date, min_creators = ${p.minCreators}, enabled = ${p.enabled},
      updated_at = localtimestamp
    where id = ${id} returning id`);
  return q.rows.length > 0;
}

/** Names admin can pick from: partner names on codes, and partner accounts. */
export async function promotionChoices(): Promise<{ labels: string[]; partners: { userId: string; name: string; program: string }[] }> {
  const d = await db();
  const [labels, partners] = await Promise.all([
    d.execute(sql`select distinct trim(partner) as label from vouchers where partner is not null and trim(partner) <> '' order by 1 limit 500`),
    d.execute(sql`
      select ps.user_id, ps.program_name, coalesce(nullif(u.display_name, ''), u.username, u.email) as name
      from program_senders ps join users u on u.id = ps.user_id order by ps.program_name`),
  ]);
  return {
    labels: labels.rows.map((r) => r.label as string),
    partners: partners.rows.map((r) => ({ userId: r.user_id as string, name: r.name as string, program: r.program_name as string })),
  };
}
