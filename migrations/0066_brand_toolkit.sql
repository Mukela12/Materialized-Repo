-- The Brand Toolkit on the brand homepage (client, 3 Dec 2026). Its content is
-- one more site_content row ('brand_toolkit'), so it needs no table. Clicks on
-- its cards share toolkit_clicks, told apart by which homepage the card was on:
-- a tool can sit in both toolkits, and each report counts its own.
ALTER TABLE toolkit_clicks ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'creator';
CREATE INDEX IF NOT EXISTS toolkit_clicks_audience_idx ON toolkit_clicks (audience, tool_name, created_at);
