/**
 * WINK hotels on videos (26 Nov 2026).
 *
 *   GET  /api/wink/status          is WINK set up on this server
 *   GET  /api/wink/hotels?q=       hotels for a city or hotel name (signed in)
 *   POST /api/videos/:id/hotels    put a hotel in a video's carousel (owner)
 *   GET  /api/wink/book/:urlName   the carousel button: on to WINK's booking
 *                                  page with MTRLZD's customization id
 *
 * A hotel is an ordinary carousel overlay with source "wink", so timing,
 * position, button text, click tracking and removal all work as they do for
 * products. What differs is where its fields come from: WINK, on the server,
 * never the request, the same rule inventory products follow.
 */
import type { Express, Request, Response } from "express";
import { storage } from "./storage";
import { publicOrigin } from "./publicOrigin";
import { winkConfig, winkBookingUrl, isWinkSlug, hotelOverlayFields } from "./integrations/wink/winkHotels";
import { searchWinkHotels, getWinkHotel } from "./integrations/wink/winkClient";
import { ensureWinkTalent, creatorCustomizationId } from "./integrations/wink/winkAccounts";
import { verifyWinkSignature, readBookingEvent } from "./integrations/wink/winkBookings";
import { creatorForWinkAccount, recordBookingEvent, recentWinkBookings } from "./winkLedger";
import { decryptSecret } from "./crypto";
import { carouselPositionEnum } from "@shared/schema";

/** Searches per signed-in user per minute. A search is two calls to WINK. */
const SEARCH_LIMIT = 30;
const searchLog = new Map<string, number[]>();
function allowSearch(uid: string): boolean {
  const now = Date.now();
  const recent = (searchLog.get(uid) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= SEARCH_LIMIT) {
    searchLog.set(uid, recent);
    return false;
  }
  recent.push(now);
  searchLog.set(uid, recent);
  return true;
}

/**
 * Who may search and add hotels. On WINK's test site (WINK_ENV unset) the
 * hotels are WINK's dummy listings, so only admin accounts see the feature:
 * the team can try it on the live MTRLZD site while creators never meet a
 * test hotel. With WINK_ENV=production it is every signed-in account.
 * The BOOK NOW redirect is never gated: viewers on brands' sites click it.
 */
async function canUseWink(uid: string | undefined): Promise<boolean> {
  const cfg = winkConfig();
  if (!cfg || !uid) return false;
  if (cfg.env === "production") return true;
  const user = await storage.getUser(uid);
  return !!user?.isAdmin;
}

export function registerWinkRoutes(app: Express) {
  app.get("/api/wink/status", async (req, res) => {
    const cfg = winkConfig();
    const enabled = await canUseWink((req.session as any)?.userId).catch(() => false);
    res.json({ enabled, testMode: !!cfg && cfg.env !== "production" && enabled });
  });

  app.get("/api/wink/hotels", async (req: Request, res: Response) => {
    const uid = (req.session as any)?.userId;
    if (!uid) return res.status(401).json({ error: "Not authenticated" });
    if (!(await canUseWink(uid))) return res.status(503).json({ error: "Hotel booking isn't switched on yet." });
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
    if (q.length < 2) return res.status(400).json({ error: "Type a city or hotel name." });
    if (!allowSearch(uid)) return res.status(429).json({ error: "Too many searches. Try again in a minute." });
    try {
      const hotels = await searchWinkHotels(q);
      res.json({ hotels });
    } catch (err) {
      console.error("[wink] hotel search failed:", (err as Error)?.message);
      res.status(502).json({ error: "Couldn't reach WINK. Try again in a moment." });
    }
  });

  app.post("/api/videos/:id/hotels", async (req: Request, res: Response) => {
    const uid = (req.session as any)?.userId;
    if (!uid) return res.status(401).json({ error: "Not authenticated" });
    const video = await storage.getVideo(req.params.id);
    if (!video) return res.status(404).json({ error: "Video not found" });
    const actor = await storage.getUser(uid);
    if (!actor?.isAdmin && video.creatorId !== uid) return res.status(403).json({ error: "Forbidden" });
    if (!(await canUseWink(uid))) return res.status(503).json({ error: "Hotel booking isn't switched on yet." });

    const { urlName, position, startTime, endTime } = req.body ?? {};
    if (!isWinkSlug(urlName)) return res.status(400).json({ error: "Choose a hotel from the search." });
    try {
      const hotel = await getWinkHotel(urlName);
      if (!hotel) return res.status(404).json({ error: "WINK doesn't list that hotel. Search again and pick it from the list." });

      const existing = await storage.getVideoProductOverlays(video.id);
      const fields = hotelOverlayFields(hotel, publicOrigin(req), video.id);
      // Compared without the query: cards made before ?v= existed are the same hotel.
      const samePage = (u: string | null | undefined) => (u ?? "").split("?")[0] === fields.productUrl.split("?")[0];
      if (existing.some((o) => o.source === "wink" && samePage(o.productUrl))) {
        return res.status(409).json({ error: "That hotel is already on this video." });
      }
      const start = Number(startTime);
      const end = endTime == null || endTime === "" ? null : Number(endTime);
      const overlay = await storage.createVideoProductOverlay({
        videoId: video.id,
        productId: null,
        ...fields,
        currency: "USD",
        position: (carouselPositionEnum.enumValues as readonly string[]).includes(position) ? position : "bottom",
        startTime: String(Number.isFinite(start) && start >= 0 ? start : 0),
        endTime: end != null && Number.isFinite(end) && end >= 0 ? String(end) : null,
      });
      // The video creator's own WINK account, so bookings from this video are
      // credited to them. A failure here never undoes the card: until the
      // account exists its Book Now falls back to MTRLZD's main account, and
      // the next hotel added tries again.
      await ensureWinkTalent(video.creatorId).catch((err) =>
        console.error("[wink] creator account not made yet:", (err as Error)?.message),
      );
      res.status(201).json(overlay);
    } catch (err) {
      console.error("[wink] add hotel failed:", (err as Error)?.message);
      res.status(502).json({ error: "Couldn't add the hotel. Try again in a moment." });
    }
  });

  /**
   * WINK's booking reports, one webhook per creator's WINK account.
   *
   * The delivery names the account it is for (ownerIdentifier); that account's
   * own signing secret must have signed it, so a forged post for one creator
   * would need that creator's secret. An account this server does not know
   * (one made on a developer's machine, say) is acknowledged and ignored, so
   * WINK does not retry it forever. Anything that fails after the signature
   * checks out returns 500, so WINK delivers it again.
   */
  app.post("/api/wink/webhook", async (req: Request, res: Response) => {
    const cfg = winkConfig();
    if (!cfg) return res.status(404).json({ error: "Not set up" });
    const body = req.body ?? {};
    const owner = typeof body.ownerIdentifier === "string" ? body.ownerIdentifier : null;
    const creator = owner ? await creatorForWinkAccount(owner, cfg.env).catch(() => null) : null;
    if (!creator?.winkWebhookSecret) {
      console.log("[wink] webhook for an account this server does not know, ignored");
      return res.status(200).json({ ignored: true });
    }

    let secret: string;
    try {
      secret = decryptSecret(creator.winkWebhookSecret);
    } catch {
      console.error("[wink] webhook secret could not be decrypted");
      return res.status(500).json({ error: "Not ready" });
    }
    if (!verifyWinkSignature((req as any).rawBody, req.get("wink-signature") ?? undefined, secret)) {
      console.warn("[wink] webhook refused: bad signature");
      return res.status(401).json({ error: "Bad signature" });
    }
    if (body.type === "webhook.test") {
      console.log("[wink] webhook test ping verified");
      return res.status(200).json({ ok: true });
    }

    const event = readBookingEvent(body, req.get("wink-event-id"));
    if (!event) {
      // Signed, but not a booking event we act on (or one missing its total).
      console.warn("[wink] webhook not recorded:", String(body.type).slice(0, 60));
      return res.status(200).json({ ignored: true });
    }
    try {
      const row = await recordBookingEvent(event, creator, cfg.env);
      console.log(`[wink] ${event.type} recorded: booking row ${row.id}, share ${row.status}`);
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("[wink] booking not recorded:", (err as Error)?.message);
      res.status(500).json({ error: "Try again" });
    }
  });

  /** Admin Payouts: WINK bookings and each creator's share. */
  app.get("/api/admin/wink/bookings", async (req: Request, res: Response) => {
    const uid = (req.session as any)?.userId;
    const user = uid ? await storage.getUser(uid) : null;
    if (!user?.isAdmin) return res.status(403).json({ error: "Forbidden" });
    try {
      res.json({ bookings: await recentWinkBookings() });
    } catch (err) {
      console.error("[wink] admin bookings failed:", (err as Error)?.message);
      res.status(500).json({ error: "Couldn't load hotel bookings" });
    }
  });

  /**
   * The BOOK NOW button. Public: it is clicked by viewers on brands' sites.
   * The customization id is added here, so it never sits in a stored row.
   */
  app.get("/api/wink/book/:urlName", async (req: Request, res: Response) => {
    const cfg = winkConfig();
    const slug = req.params.urlName;
    if (!cfg || !isWinkSlug(slug)) return res.status(404).send("This hotel link isn't available.");
    // ?v= is the video the card is on. Its creator's WINK account gets the
    // booking; an unknown video or a creator without one leaves it with MTRLZD.
    let cid: string | null = null;
    const v = typeof req.query.v === "string" && req.query.v.length <= 64 ? req.query.v : null;
    if (v) {
      try {
        const video = await storage.getVideo(v);
        if (video) cid = creatorCustomizationId(cfg, await storage.getUser(video.creatorId));
      } catch (err) {
        console.error("[wink] creator lookup for booking link failed:", (err as Error)?.message);
      }
    }
    res.set("Cache-Control", "no-store");
    res.redirect(302, winkBookingUrl(cfg, slug, cid));
  });
}
