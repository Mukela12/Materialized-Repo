-- Creator Toolkit unlocks (client, 1 Dec 2026): "I'd also like to make them an
-- Unlockable feature that Tokens can be used for access ... a message prompt for
-- $15 for one-month access, or to use tokens."
--
-- One row per purchase: a card payment (30 days) or a wallet token (90 days).
-- A creator has the partner tools while a row's ends_at is in the future; a
-- second purchase starts where the first ends. `ref` is the Stripe Checkout
-- session or the token spend it came from, and is unique, so a payment that is
-- confirmed twice (the return page and the webhook) still grants one period.
--
-- Read and written only by server/toolkitAccess.ts, so not in the Drizzle schema.
CREATE TABLE IF NOT EXISTS toolkit_unlocks (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id varchar NOT NULL REFERENCES users(id),
  source text NOT NULL CHECK (source IN ('card', 'tokens', 'admin')),
  ref text NOT NULL,
  starts_at timestamp NOT NULL,
  ends_at timestamp NOT NULL,
  amount_cents integer,
  currency text,
  tokens integer,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS toolkit_unlocks_ref_uniq ON toolkit_unlocks (ref);
CREATE INDEX IF NOT EXISTS toolkit_unlocks_user_idx ON toolkit_unlocks (user_id, ends_at);
