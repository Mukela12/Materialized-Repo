-- Invite campaigns: who opened their pass link (client, 1 Dec 2026: "Is there
-- any way we can track CTR?" after 650 invites and no replies).
--
-- The link in an invite goes straight to /register?code=..., with no redirect
-- through a tracking address, because a first email from a new sender is judged
-- on how plain it is. So the open is recorded by the sign-up page itself when it
-- loads with a pass code in a real browser. That also counts invites sent before
-- this existed, from the day it shipped.
ALTER TABLE invite_contacts ADD COLUMN IF NOT EXISTS link_opened_at timestamp;
ALTER TABLE invite_contacts ADD COLUMN IF NOT EXISTS link_opens integer NOT NULL DEFAULT 0;
