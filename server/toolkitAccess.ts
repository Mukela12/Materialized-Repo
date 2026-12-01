/**
 * Who has the Creator Toolkit's partner tools, and how a creator unlocks them.
 *
 * The client, 1 Dec 2026: "I'd also like to make them an Unlockable feature
 * that Tokens can be used for access, to create more tags/b2b referrals on the
 * platform. A lock-barrel icon that jingles on-hover and a message prompt for
 * $15 for one-month access, or to use tokens."
 *
 * The rules:
 *   - Admins and accounts on a paid plan (active, or in its trial) have the
 *     tools without unlocking. So does everyone when admin switches the lock
 *     off in Admin > Homepage.
 *   - Everyone else unlocks for $15 by card (30 days) or one wallet token
 *     (90 days). A second purchase starts where the first one ends.
 *   - A locked viewer is never sent a tool's video, voucher code or link, and
 *     the tracked link refuses them, so the lock is the server's, not the page's.
 *
 * A card payment is granted only when Stripe says its Checkout session is paid,
 * from the return to the app or from the webhook, whichever comes first. A
 * token is spent through server/wallet.ts like every other token spend: this
 * file has no path to cash and adds none.
 */
import { sql } from "drizzle-orm";
import type Stripe from "stripe";
import {
  TOOLKIT_MONTH_DAYS, TOOLKIT_MONTH_USD, TOOLKIT_TOKENS, TOOLKIT_TOKEN_DAYS,
  type ToolkitAccess, type ToolkitAccessReason,
} from "@shared/creatorToolkit";

export const TOOLKIT_CHECKOUT_PURPOSE = "toolkit_unlock";
export const TOOLKIT_SPEND_REF_TYPE = "toolkit_unlock" as const;
export const TOOLKIT_MONTH_CENTS = TOOLKIT_MONTH_USD * 100;

// ── Rules, with no database ──────────────────────────────────────────────────

/** Why someone has the tools without buying an unlock, or null when they need one. */
export function includedReason(
  lockTools: boolean,
  user: { isAdmin?: boolean | null },
  sub: { status?: string | null } | null | undefined,
): Exclude<ToolkitAccessReason, "unlock"> | null {
  if (!lockTools) return "open";
  if (user.isAdmin) return "admin";
  if (sub && (sub.status === "active" || sub.status === "trialing")) return "plan";
  return null;
}

/** The access a viewer has, from what they are and what they have bought. */
export function accessOf(included: Exclude<ToolkitAccessReason, "unlock"> | null, untilMs: number | null, now: number = Date.now()): ToolkitAccess {
  const live = untilMs != null && untilMs > now;
  const until = live ? new Date(untilMs!).toISOString() : null;
  if (included) return { unlocked: true, reason: included, until };
  return live ? { unlocked: true, reason: "unlock", until } : { unlocked: false, reason: null, until: null };
}

export type ToolkitCheckoutCheck = { ok: true; userId: string } | { ok: false; reason: string };

/**
 * Whether `session` is a paid Checkout for a Toolkit month, for the full
 * price. The metadata is ours (set when the session was made); the amount and
 * the paid flag are Stripe's. `userId`, when given, must be the payer.
 */
export function checkToolkitCheckout(
  session: Pick<Stripe.Checkout.Session, "mode" | "metadata" | "payment_status" | "amount_total" | "currency">,
  expected: { amountCents: number; currency: string; userId?: string },
): ToolkitCheckoutCheck {
  if (session.mode !== "payment") return { ok: false, reason: "not a payment session" };
  if (session.metadata?.purpose !== TOOLKIT_CHECKOUT_PURPOSE) return { ok: false, reason: "not a toolkit checkout" };
  const userId = session.metadata?.userId;
  if (!userId) return { ok: false, reason: "no user on the session" };
  if (expected.userId && userId !== expected.userId) return { ok: false, reason: "session is for another user" };
  if (session.payment_status !== "paid") return { ok: false, reason: "payment not completed" };
  if (session.amount_total !== expected.amountCents) return { ok: false, reason: "amount does not match the price" };
  if ((session.currency ?? "").toLowerCase() !== expected.currency.toLowerCase()) return { ok: false, reason: "currency does not match the price" };
  return { ok: true, userId };
}

/**
 * What a token spend is keyed on: the user and where their last unlock ended
 * (or "new" for a first one). Two requests for the same purchase share the
 * key, so the ledger's unique index lets only one of them debit a token; the
 * next purchase, made after this one, has a different key.
 */
export function tokenSpendRef(userId: string, lastEndMs: number | null): string {
  return `${userId}:${lastEndMs ?? "new"}`;
}

// ── The database ─────────────────────────────────────────────────────────────

type Db = { execute: (q: any) => Promise<{ rows: any[]; rowCount?: number | null }> };
async function db(): Promise<Db> {
  return (await import("./db")).db as unknown as Db;
}
const ms = (v: unknown) => (v == null ? null : Number(v));

/** Postgres "relation does not exist": the code is live before migration 0062 has run. */
const tableMissing = (err: unknown) => (err as { code?: string } | null)?.code === "42P01";

/** When this user's unlock runs out (epoch ms), or null with none running. */
export async function unlockedUntil(userId: string): Promise<number | null> {
  try {
    const r = await (await db()).execute(sql`
      select (extract(epoch from max(ends_at)::timestamptz) * 1000)::bigint as until
      from toolkit_unlocks where user_id = ${userId} and ends_at > now()`);
    return ms(r.rows[0]?.until);
  } catch (err) {
    // Without the table nobody has bought an unlock, so nobody has one; the
    // Toolkit itself must still load.
    if (tableMissing(err)) return null;
    throw err;
  }
}

/** Where this user's most recent unlock ended or ends, running or not. */
async function lastUnlockEnd(userId: string): Promise<number | null> {
  const r = await (await db()).execute(sql`
    select (extract(epoch from max(ends_at)::timestamptz) * 1000)::bigint as until
    from toolkit_unlocks where user_id = ${userId}`);
  return ms(r.rows[0]?.until);
}

/**
 * Add a period for `ref`, starting now or where the running one ends. A ref
 * seen before adds nothing, so confirming a payment twice grants it once.
 * Returns when the user's access now runs out.
 */
export async function grantUnlock(g: {
  userId: string; source: "card" | "tokens" | "admin"; ref: string; days: number;
  amountCents?: number | null; currency?: string | null; tokens?: number | null;
}): Promise<number | null> {
  await (await db()).execute(sql`
    insert into toolkit_unlocks (user_id, source, ref, starts_at, ends_at, amount_cents, currency, tokens)
    select ${g.userId}, ${g.source}, ${g.ref}, s.start, s.start + make_interval(days => ${g.days}),
      ${g.amountCents ?? null}, ${g.currency ?? null}, ${g.tokens ?? null}
    from (select greatest(now()::timestamp,
      coalesce((select max(ends_at) from toolkit_unlocks where user_id = ${g.userId}), now()::timestamp)) as start) s
    on conflict (ref) do nothing`);
  return unlockedUntil(g.userId);
}

/** The viewer's access: included, unlocked until a date, or locked. */
export async function toolkitAccessFor(userId: string, lockTools: boolean): Promise<ToolkitAccess> {
  if (!lockTools) return accessOf("open", null);
  const { storage } = await import("./storage");
  const user = await storage.getUser(userId);
  if (!user) return accessOf(null, null);
  const included = includedReason(lockTools, user, user.isAdmin ? null : await storage.getBrandSubscription(userId));
  return accessOf(included, await unlockedUntil(userId));
}

/** A paid Checkout session becomes a month of access. Safe to call twice. */
export async function grantFromCheckout(sessionId: string, userId: string, currency: string): Promise<number | null> {
  return grantUnlock({ userId, source: "card", ref: sessionId, days: TOOLKIT_MONTH_DAYS, amountCents: TOOLKIT_MONTH_CENTS, currency });
}

export type TokenUnlockResult =
  | { ok: true; until: string | null; alreadyPaid: boolean }
  | { ok: false; status: number; error: string; balance?: number; required?: number; until?: string | null };

/**
 * Unlock with a wallet token. `seenUntil` is the access end the page was
 * showing when the button was pressed: if access has changed since (a second
 * press arriving after the first went through), nothing more is spent.
 */
export async function unlockWithTokens(userId: string, seenUntil: string | null): Promise<TokenUnlockResult> {
  const { storage } = await import("./storage");
  const { spendTokens, creditTokens, SPEND_REFUND_REF_TYPE } = await import("./wallet");
  const running = await unlockedUntil(userId);
  const seen = seenUntil ? Date.parse(seenUntil) : null;
  if ((running ?? null) !== (Number.isFinite(seen as number) ? seen : null)) {
    return { ok: false, status: 409, error: "Your Toolkit access has changed. Refresh and check before using another token.", until: running ? new Date(running).toISOString() : null };
  }
  const ref = tokenSpendRef(userId, await lastUnlockEnd(userId));
  const spend = await spendTokens(storage, {
    userId, tokens: TOOLKIT_TOKENS, reason: "spend_toolkit_access",
    spendRefType: TOOLKIT_SPEND_REF_TYPE, spendRefId: ref,
    description: `Creator Toolkit, ${TOOLKIT_TOKEN_DAYS} days`,
  });
  if (!spend.ok && spend.error === "insufficient_tokens") {
    return { ok: false, status: 402, error: "You don't have a token to use yet.", balance: spend.balance, required: spend.required };
  }
  if (!spend.ok && spend.error !== "duplicate_spend") return { ok: false, status: 400, error: "Couldn't use a token for this." };
  try {
    // Either the token was just spent, or an earlier attempt spent it and
    // stopped before the access was written: the same ref grants it once.
    const until = await grantUnlock({ userId, source: "tokens", ref: `tokens:${ref}`, days: TOOLKIT_TOKEN_DAYS, tokens: TOOLKIT_TOKENS });
    return { ok: true, until: until ? new Date(until).toISOString() : null, alreadyPaid: !spend.ok };
  } catch (err) {
    console.error(`[Toolkit] access not written after a token spend for ${userId}:`, err);
    if (spend.ok) {
      // Give the token back, once: the refund is keyed on the debit it reverses.
      await creditTokens(storage, {
        userId, tokens: TOOLKIT_TOKENS, reason: "spend_refund",
        spendRefType: SPEND_REFUND_REF_TYPE, spendRefId: spend.entry.id,
        usdValueCents: spend.entry.usdValueCents,
        description: "Refund: Creator Toolkit access could not be switched on",
      });
    }
    return { ok: false, status: 500, error: "Couldn't unlock the Toolkit. Your token was not used." };
  }
}

/** Admin's numbers: who has an unlock running, and what unlocks have brought in. */
export async function unlockReport() {
  const r = await (await db()).execute(sql`
    select
      count(distinct user_id) filter (where ends_at > now())::int as active,
      count(*) filter (where source = 'card')::int as card,
      coalesce(sum(amount_cents) filter (where source = 'card'), 0)::int as card_cents,
      count(*) filter (where source = 'tokens')::int as token_unlocks,
      coalesce(sum(tokens) filter (where source = 'tokens'), 0)::int as tokens
    from toolkit_unlocks`).catch((err) => { if (tableMissing(err)) return { rows: [] as any[] }; throw err; });
  const x = r.rows[0] ?? {};
  return {
    active: (x.active as number) ?? 0, cardUnlocks: (x.card as number) ?? 0, cardCents: (x.card_cents as number) ?? 0,
    tokenUnlocks: (x.token_unlocks as number) ?? 0, tokens: (x.tokens as number) ?? 0,
  };
}
