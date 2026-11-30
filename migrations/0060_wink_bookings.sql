-- Hotel stays booked through creators' WINK accounts, and the creator's 5%
-- share of each (Beth, 29 Nov 2026: WINK pays MTRLZD, MTRLZD pays creators).
-- WINK reports bookings by a webhook on each creator's WINK account; its
-- signing secret is stored encrypted on the user.
ALTER TABLE users ADD COLUMN IF NOT EXISTS wink_webhook_id text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS wink_webhook_secret text;

CREATE TABLE IF NOT EXISTS wink_bookings (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_identifier text NOT NULL,
  booking_code text,
  creator_id varchar NOT NULL REFERENCES users(id),
  wink_entity_id text NOT NULL,
  wink_env text NOT NULL,
  hotel_name text,
  check_in text,
  check_out text,
  wink_status text,
  total_minor integer NOT NULL,
  currency text NOT NULL,
  refunded_minor integer NOT NULL DEFAULT 0,
  rate_pct numeric(5,2) NOT NULL,
  funds_available_at timestamp,
  amount_cents integer,
  payout_currency text,
  fx_rate numeric(18,8),
  status commission_status NOT NULL DEFAULT 'pending',
  payout_id varchar REFERENCES affiliate_payouts(id),
  reversed_after_paid_at timestamp,
  last_event_id text,
  created_at timestamp DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS wink_bookings_booking_uniq ON wink_bookings (booking_identifier, wink_env);
CREATE INDEX IF NOT EXISTS wink_bookings_creator_status_idx ON wink_bookings (creator_id, status);
