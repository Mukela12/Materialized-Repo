-- Creator Film Awards entries and brand enquiries from the public page (client,
-- 5 Dec 2026: "Everything should point to Creator Film Awards in the database
-- for entries and enquiry submissions"). They join the signed-in registrations
-- from the Creator Toolkit banner in the same table, so admin reads one list.
-- Additive only: existing rows read as toolkit entries.
ALTER TABLE film_award_registrations ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE film_award_registrations ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'entry';      -- entry | enquiry
ALTER TABLE film_award_registrations ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'toolkit';  -- toolkit | awards-page
ALTER TABLE film_award_registrations ADD COLUMN IF NOT EXISTS full_name text;
ALTER TABLE film_award_registrations ADD COLUMN IF NOT EXISTS joining_as text;                         -- creator | brand
ALTER TABLE film_award_registrations ADD COLUMN IF NOT EXISTS platform text;
ALTER TABLE film_award_registrations ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE film_award_registrations ADD COLUMN IF NOT EXISTS brand_name text;
ALTER TABLE film_award_registrations ADD COLUMN IF NOT EXISTS message text;
-- One page record per email and kind; sending again updates it.
CREATE UNIQUE INDEX IF NOT EXISTS film_award_registrations_page_uniq
  ON film_award_registrations (email, kind) WHERE user_id IS NULL;
