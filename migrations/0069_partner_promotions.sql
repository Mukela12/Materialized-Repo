-- Partner promotions (client, 20-28 Dec 2026): a $2,000 prize for the most
-- engaged shoppable video, run per partner as "MTRLZD x {Partner}" and open
-- only to the creators that partner brought in. MTRLZD pays the prize; it is
-- valid only once at least 50 of the partner's creators are active.
--
-- partner_label matches vouchers.partner (case ignored), so creators who join
-- on a partner's shared code (CLIPUR26) count before the partner has an
-- account. partner_user_id is the account whose dashboard shows the stats.
-- Dates are whole UTC days, each one inclusive. Additive only.
CREATE TABLE IF NOT EXISTS partner_promotions (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_label text NOT NULL,
  partner_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
  title text NOT NULL,
  prize text NOT NULL DEFAULT '$2,000',
  entries_open date NOT NULL,
  entries_close date NOT NULL,
  measure_from date NOT NULL,
  measure_until date NOT NULL,
  announce_on date NOT NULL,
  min_creators integer NOT NULL DEFAULT 50,
  enabled boolean NOT NULL DEFAULT true,
  created_by varchar,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS partner_promotions_label_idx ON partner_promotions (lower(partner_label));
CREATE INDEX IF NOT EXISTS partner_promotions_user_idx ON partner_promotions (partner_user_id);

-- One row per entered video. A creator may enter more than one video.
CREATE TABLE IF NOT EXISTS promotion_entries (
  promotion_id varchar NOT NULL REFERENCES partner_promotions(id) ON DELETE CASCADE,
  video_id varchar NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  creator_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entered_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (promotion_id, video_id)
);
CREATE INDEX IF NOT EXISTS promotion_entries_creator_idx ON promotion_entries (creator_id);
