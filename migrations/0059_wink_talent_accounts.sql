-- Each creator gets their own WINK account, made by MTRLZD through WINK's API
-- (Beth, 29 Nov 2026: WINK pays MTRLZD and MTRLZD pays creators their 5%).
-- The account is what tells WINK which creator's video a booking came from:
-- that creator's customization id goes on their Book Now links.
ALTER TABLE users ADD COLUMN IF NOT EXISTS wink_entity_id text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS wink_customization_id text;
-- WINK's test and live sites have separate accounts, so a test-site id must
-- never go on a live booking link.
ALTER TABLE users ADD COLUMN IF NOT EXISTS wink_env text;
