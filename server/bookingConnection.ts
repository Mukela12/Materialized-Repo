/**
 * A hotel's booking platform (client, 2 Dec 2026): "the Hotel (Brand)
 * dashboard where they enter their Booking API (connect their booking
 * platform) and hit Save."
 *
 *   GET    /api/integrations/booking   the account's saved connection, or null
 *   PUT    /api/integrations/booking   save it (first time, or an edit)
 *   DELETE /api/integrations/booking   remove it
 *
 * A PREVIEW, for admin accounts only. Saving records the platform, the
 * property id and the API key, so the connection can be set up with that
 * platform; it does not book anything by itself, and the page says so. The
 * hotels that can be booked in video today come through WINK. It is gated on
 * the server, so an account that is not an admin cannot leave a key here even
 * by calling the address directly.
 *
 * The key is encrypted before it is stored (server/crypto.ts) and never sent
 * back: the browser gets its last four characters and nothing else.
 */
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { storage } from "./storage";
import { encryptSecret, decryptSecret } from "./crypto";
import { bookingConnectionInput, bookingPlatformLabel, type BookingConnectionView } from "@shared/bookingConnection";

type Db = { execute: (q: any) => Promise<{ rows: any[]; rowCount?: number | null }> };
async function db(): Promise<Db> {
  return (await import("./db")).db as unknown as Db;
}

/** The last four characters of a key, for "ending in". Short keys show nothing. */
export function keyEnding(key: string): string {
  return key.length >= 8 ? key.slice(-4) : "";
}

export function toView(row: Record<string, any>): BookingConnectionView {
  let ending = "";
  try { ending = keyEnding(decryptSecret(String(row.api_key ?? ""))); } catch { ending = ""; }
  return {
    platform: row.platform,
    platformLabel: bookingPlatformLabel(row.platform),
    propertyName: row.property_name,
    propertyId: row.property_id,
    bookingUrl: row.booking_url ?? null,
    keyEnding: ending,
    status: row.status === "connected" ? "connected" : "saved",
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/** The signed-in admin, or null after answering 401 or 403. */
async function previewUser(req: Request, res: Response): Promise<string | null> {
  const uid = (req.session as any)?.userId;
  if (!uid) { res.status(401).json({ error: "Not authenticated" }); return null; }
  const user = await storage.getUser(uid);
  if (!user?.isAdmin) { res.status(403).json({ error: "Booking platforms are in preview and not open to this account yet." }); return null; }
  return uid;
}

export function registerBookingConnectionRoutes(app: Express) {
  app.get("/api/integrations/booking", async (req, res) => {
    try {
      const uid = await previewUser(req, res);
      if (!uid) return;
      const r = await (await db()).execute(sql`select * from booking_connections where user_id = ${uid}`);
      res.json({ connection: r.rows[0] ? toView(r.rows[0]) : null });
    } catch (err) {
      console.error("[booking connection] load failed:", (err as Error)?.message);
      res.status(500).json({ error: "Couldn't load your booking platform" });
    }
  });

  app.put("/api/integrations/booking", async (req, res) => {
    try {
      const uid = await previewUser(req, res);
      if (!uid) return;
      const parsed = bookingConnectionInput.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Check the form and try again" });
      const v = parsed.data;
      const d = await db();
      const existing = (await d.execute(sql`select api_key from booking_connections where user_id = ${uid}`)).rows[0];
      const key = v.apiKey && v.apiKey.length > 0 ? v.apiKey : null;
      if (!key && !existing) return res.status(400).json({ error: "Enter your booking API key" });
      if (key && key.length < 8) return res.status(400).json({ error: "That API key looks too short" });
      const stored = key ? encryptSecret(key) : String(existing.api_key);
      const url = v.bookingUrl ? v.bookingUrl : null;
      const r = await d.execute(sql`
        insert into booking_connections (user_id, platform, property_name, property_id, api_key, booking_url)
        values (${uid}, ${v.platform}, ${v.propertyName}, ${v.propertyId}, ${stored}, ${url})
        on conflict (user_id) do update set
          platform = excluded.platform, property_name = excluded.property_name, property_id = excluded.property_id,
          api_key = excluded.api_key, booking_url = excluded.booking_url, status = 'saved', updated_at = now()
        returning *`);
      console.log(`[booking connection] saved for ${uid}: ${v.platform}`);
      res.json({ connection: toView(r.rows[0]) });
    } catch (err) {
      console.error("[booking connection] save failed:", (err as Error)?.message);
      res.status(500).json({ error: "Couldn't save your booking platform" });
    }
  });

  app.delete("/api/integrations/booking", async (req, res) => {
    try {
      const uid = await previewUser(req, res);
      if (!uid) return;
      await (await db()).execute(sql`delete from booking_connections where user_id = ${uid}`);
      res.json({ connection: null });
    } catch (err) {
      console.error("[booking connection] remove failed:", (err as Error)?.message);
      res.status(500).json({ error: "Couldn't remove your booking platform" });
    }
  });
}
