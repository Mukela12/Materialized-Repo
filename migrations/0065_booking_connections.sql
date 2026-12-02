-- A hotel's booking platform (client, 2 Dec 2026: "the Hotel (Brand) dashboard
-- where they enter their Booking API (connect their booking platform) and hit
-- Save").
--
-- A preview, open to admin accounts only: it records which booking platform a
-- hotel uses, its property id and its API key, so the connection can be set up
-- with that platform. It does not book anything by itself. Hotels bookable in
-- video today come through WINK (server/integrations/wink).
--
-- One row per account. `api_key` is encrypted with server/crypto.ts and is
-- never sent back to the browser. Read and written only by
-- server/bookingConnection.ts, so not in the Drizzle schema.
CREATE TABLE IF NOT EXISTS booking_connections (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id varchar NOT NULL REFERENCES users(id),
  platform text NOT NULL,
  property_name text NOT NULL,
  property_id text NOT NULL,
  api_key text NOT NULL,
  booking_url text,
  status text NOT NULL DEFAULT 'saved' CHECK (status IN ('saved', 'connected')),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS booking_connections_user_uniq ON booking_connections (user_id);
