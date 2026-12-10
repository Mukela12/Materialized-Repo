-- The default product carousel follows the client's reel (10 Dec 2026): a
-- dark card on the left in a serif. The defaults live in code
-- (shared/carousel.ts, CAROUSEL_DEFAULTS), and NULL on a brand kit means
-- "inherit them". These three columns had database defaults copied from the
-- old look (bottom dock, 55% panel, 16px corners), so any brand kit row
-- created without them would bring the old look back. Dropping a default
-- changes no existing row.
ALTER TABLE brand_kits ALTER COLUMN default_position DROP DEFAULT;
ALTER TABLE brand_kits ALTER COLUMN default_background_opacity DROP DEFAULT;
ALTER TABLE brand_kits ALTER COLUMN default_corner_radius DROP DEFAULT;
