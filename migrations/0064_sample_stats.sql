-- Sample figures for a demo account (client, 2 Dec 2026: "Can you also add some
-- hypothetical stats to the Creator account that I use, for demos? Views, CTR,
-- transactions, commission value etc.").
--
-- One switch per account, set in Admin > Users. An account with it on is shown
-- made-up numbers on its dashboard and Analytics page (server/sampleStats.ts),
-- labelled as sample figures. No event, order, commission or payout row is ever
-- written for them, so nothing here can reach a report or a payout.
ALTER TABLE users ADD COLUMN IF NOT EXISTS sample_stats boolean NOT NULL DEFAULT false;
