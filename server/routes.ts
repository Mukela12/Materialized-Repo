import express from "express";
import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { storage, type VoucherBulkAction } from "./storage";
import { sanitizeUser, toPublicBrand } from "./serializers";
import { viewerHash, isUniqueViolation } from "./viewerIdentity";
import { watchTrackerJs } from "./watchTime";
import { canAccessUserResource, canBrowseLibrary, canAddFreeLinks } from "./authz";
import { normaliseLinkUrl } from "@shared/linkUrl";
import { CAROUSEL_DEFAULTS, safeButtonLabel } from "@shared/carousel";
import { checkListingCheckout, listingReturnPath, LISTING_CHECKOUT_PURPOSE } from "./libraryCheckout";
import { randomBytes } from "crypto";
import { encryptSecret, decryptSecret } from "./crypto";
import { hashPassword } from "./auth";
import { recordSaleCommissions, clawbackSaleCommissions } from "./commissions";
import { recordFeeAccrual, voidFeeAccrual } from "./feeAccruals";
import { generateFeeInvoice, finalizeFeeInvoice } from "./feeInvoicing";
import { quoteCheckout, checkoutIdempotencyKey, parsePriceToCents } from "./inVideoCheckout";
import { publicOrigin } from "./publicOrigin";
import { registerWinkRoutes } from "./winkRoutes";
import { registerBookingConnectionRoutes } from "./bookingConnection";
import {
  sniffFontFormat, sanitiseFontLabel, customFontKey, FONT_FORMATS, MAX_FONT_BYTES,
} from "@shared/brandFonts";
import { uploadFont } from "./cloudinaryService";
import { googleFontStylesheet } from "../shared/fonts";
import { resolveEmbedSettings, embedCarouselCss, widgetInlineStyles, embedFontFaceCss, embedGoogleFontLinks } from "./embedCarousel";
import {
  resolvePlaylistStyle, playlistFrameStyles, playlistPlaybackFlags,
  playlistBootstrapScript, playlistRenderScript,
} from "./playlistEmbed";
import { sanitisePlaylistStyle, styleFromPlaylist } from "@shared/playlistStyle";
import { parseVoucherDate } from "@shared/voucherDates";
import { runDetectionJob } from "./detectionRunner";
import { isBrandInventoryDiscoverable } from "./inventoryAccess";
import { ensureOwnBrand } from "./brandAccount";
import { parseReviewRequest, reviewLocked, importable, queueOrder, reviewCounts, parseBoundingBox } from "./placementReview";
import { checkRedeemable, grantsOf, normaliseCode, generateVoucherCode, mintCodes, MAX_BATCH } from "./vouchers";
import { isEntitled, hasFreeAccess, owesCardOnFile } from "./entitlement";
import { isPayoutNudgeAudience } from "@shared/payoutNudge";
import { owesSetupFee, oweableRole, setupFeeAudience } from "./setupFee";
import { planForRole, planAmountMajor, roleLabel, portalHome } from "./subscriptionPlan";
import { inviteVoucherFields, inviteBatchId, inviteCapPerBrand, isPayingBrand, liveInviteOfferEnd, inviteOfferEndLabel } from "./inviteVoucher";
import { videoDeliveryUrl, videoPosterUrl } from "@shared/videoDelivery";
import { feeInvoiceStripeAdapter } from "./feeInvoiceStripe";


import { appendUtm } from "./embedUtils";
import { resolveFeeConfig, userRateOr, centsToAmount, formatMoney, getPlatformCurrency } from "./feeConfig";
import { buildNotifications, countUnread, parseMailboxId, type MailboxSources } from "./mailbox";
import { LICENSE_FEE, LICENSE_FEE_PER_VIDEO, tokensForFee } from "@shared/pricing";
import { isPlaylistLocked, playlistLockedMessage } from "@shared/playlists";
import {
  spendTokens, creditTokens, revokeTokens, summarizeLedger, ledgerRowValues,
} from "./wallet";
import { applyTokenSubsidy } from "./subscriptionSubsidy";
import { runPayouts } from "./payoutRunner";
import { schedulerEnabled } from "./scheduledJobs";
import { verifyStoreHmac, extractShopifyAttribution, extractWooAttribution, type OrderAttribution } from "./storeWebhooks";
import { 
  insertVideoSchema, 
  insertBrandReferralSchema, 
  insertBrandSchema, 
  insertProductSchema, 
  insertAnalyticsEventSchema, 
  insertCreatorInvitationSchema,
  insertAffiliateInvitationSchema,
  insertCampaignAffiliateSchema,
  insertGlobalVideoLibrarySchema,
  insertVideoLicensePurchaseSchema,
  insertVideoPublishRecordSchema,
  insertSubscriberIntakeSchema,
  insertUserProfileSchema,
  insertCreatorRewardSchema,
  insertBrandOutreachSchema,
  insertBrandSubscriptionSchema,
  insertBrandBillingRecordSchema,
  insertBrandPayoutMethodSchema,
  insertBrandBillingProfileSchema,
  insertBrandApiKeySchema,
  insertPlaylistSchema,
  VIDEO_CATEGORY_OPTIONS,
} from "@shared/schema";
import { z } from "zod";
import {
  sendBrandOutreachEmail,
  sendBrandAgreementEmail,
  sendOutreachAnswerEmail,
  sendDocuSignReminderEmail,
  sendVideoResultsExcitementEmail,
  sendGlobalPitchEmail,
  sendSubscriptionNudgeEmail,
  sendContactEnquiryEmail,
  sendCreatorInvitationEmail,
  sendAffiliateInvitationEmail,
  sendReferralEmail,
  sendPayoutExecutedEmail,
  sendCommissionApprovedEmail,
  isEmailConfigured,
} from "./emailService";
import { setupPdfAnalysisRoutes } from "./replit_integrations/pdf_analysis";
// Object storage removed — using Cloudinary instead
import type Stripe from "stripe";
import { stripeService, PLAN_CONFIG, PLAN_KEYS, isPlanKey, isAllowedPlan, BRAND_PLANS, CREATOR_PLANS, isEligibleForIntroOffer, setupFeeMajor, TRIAL_DAYS, type PlanKey } from "./stripeService";
import { getStripePublishableKey, getUncachableStripeClient } from "./stripeClient";
import { dispatchStripeEvent } from "./webhookHandlers";
import { resolveSigningUrl } from "./docusignHelper";

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  /**
   * Is the API up and can it reach the database? /api/health used to fall
   * through to the website's index.html and answer 200 whatever state the
   * server or database was in, so every "health 200" check meant nothing.
   * 503 when the database does not answer within a few seconds.
   */
  app.get("/api/health", async (_req, res) => {
    try {
      const { pool } = await import("./db");
      await Promise.race([
        pool.query("SELECT 1"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("db timeout")), 3000)),
      ]);
      res.set("Cache-Control", "no-store").json({ ok: true, db: true });
    } catch {
      res.status(503).set("Cache-Control", "no-store").json({ ok: false, db: false });
    }
  });

  
  // ==================== AI/PDF ANALYSIS ROUTES ====================
  setupPdfAnalysisRoutes(app);

  // ==================== AI DETECTION ROUTES ====================
  /**
   * REMOVED: registerDetectionRoutes — POST /api/detection/analyze-frames and
   * POST /api/detection/analyze-image.
   *
   * Both were live in production with NO authentication of any kind: no session
   * check, no subscription gate, no rate limit beyond the global one. Each
   * accepted an arbitrary-length array of images and turned every one into a
   * paid Gemini vision call on the platform's account. Verified reachable on
   * 3 Aug 2026 — an empty body returned 400 "No frames provided", i.e. the
   * route was registered and would have proceeded to the model with real input.
   *
   * No client code ever called them. They were dead code that was still
   * deployed and open, so this is a deletion rather than an auth fix — the
   * sibling route that does the same work (POST /api/videos/:id/detections)
   * is session-guarded and is the one the product actually uses.
   *
   * The underlying detection functions are untouched: server/replit_integrations/
   * detection/client.ts is still imported by the real path.
   */

  // ==================== OBJECT STORAGE ROUTES ====================
  // Object storage removed — using Cloudinary instead

  // ==================== USER ROUTES ====================
  
  // Get current user (demo user for now)
  app.get("/api/users/me", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      res.json(sanitizeUser(user));
    } catch (error) {
      res.status(500).json({ error: "Failed to get user" });
    }
  });

  // Trial status — is the user on free trial, and have they used it?
  app.get("/api/users/me/trial-status", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });

      const sub = await storage.getBrandSubscription(user.id);
      const hasActiveSubscription = isEntitled(user, sub);
      const videoCount = await storage.getVideoCountByUser(user.id);

      res.json({
        hasActiveSubscription,
        videoCount,
        isTrialExhausted: !hasActiveSubscription && videoCount >= 1,
        trialVideosAllowed: user.isAdmin ? 99999 : 1,
        trialMaxDurationSeconds: user.isAdmin ? 99999 : 120,
        // Whether to OFFER the intro deal. Presentation only — the checkout route
        // re-decides this from the same rule and is the actual gate, so a client
        // that ignores this flag gets a 409 rather than a free trial.
        eligibleForIntroOffer: isEligibleForIntroOffer(sub),
        introOfferSetupFee: setupFeeMajor(),
        introOfferTrialDays: TRIAL_DAYS,
      });
    } catch (e) {
      res.status(500).json({ error: "Failed to get trial status" });
    }
  });

  // ─── Creator Subscription (mirrors brand subscription flow) ──────────────────

  // Creator subscription checkout
  // Sells CREATOR_PLANS only (see shared/plans.ts — `plan` gates no entitlement,
  // so this allowlist is what stops cross-tier underpayment).
  app.post("/api/creator/subscription/checkout", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const { plan } = req.body;
      // Permissive: legacy creators hold 'starter'/'pro' and must still transact.
      if (!isAllowedPlan(plan, CREATOR_PLANS)) {
        return res.status(400).json({ error: `Plan must be one of: ${CREATOR_PLANS.join(", ")}` });
      }

      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "User not found" });

      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripeService.createCustomer(user.email ?? "", userId, user.name ?? undefined);
        customerId = customer.id;
        await storage.updateUser(userId, { stripeCustomerId: customerId });
      }

      const origin = req.headers.origin ?? publicOrigin(req);
      const successUrl = `${origin}/creator/settings/subscription?checkout=success`;
      const cancelUrl = `${origin}/creator/settings/subscription?checkout=cancelled`;

      /**
       * The onboarding offer: pay the setup fee once, then TRIAL_DAYS before the
       * first monthly charge.
       *
       * ELIGIBILITY IS DECIDED HERE, NOT BY THE CALLER. `withTrial` is a request,
       * not an instruction. Without a server-side check, a creator could cancel
       * and re-run this endpoint every month and hold the product indefinitely
       * for the setup fee instead of the monthly price — cheaper than the plan,
       * repeatable forever, and invisible in the subscription table because the
       * row is upserted rather than appended.
       *
       * "Never subscribed" is the test, and `brand_subscriptions.userId` being
       * unique is what makes it reliable: cancelling UPDATES the row's status
       * rather than deleting it (storage.upsertBrandSubscription), so the row's
       * mere existence is a durable record that this user has transacted before,
       * whatever state they are in now.
       *
       * The setup fee is waived here only for an account whose sign-up voucher
       * waived it (users.setup_fee_waived, set server-side at registration).
       * Nothing in the request can waive it: a creator must not be able to
       * zero their own fee by posting a flag.
       */
      const session = await (async () => {
        if (req.body?.withTrial !== true) {
          return stripeService.createSubscriptionCheckout(
            customerId, plan, successUrl, cancelUrl, { userId, plan },
          );
        }

        const priorSubscription = await storage.getBrandSubscription(userId);
        if (!isEligibleForIntroOffer(priorSubscription)) {
          return null;
        }

        // Waived only by the account's own voucher, set server-side at sign-up
        // (never by anything in this request), so it cannot be self-granted.
        return stripeService.createTrialWithSetupFeeCheckout(
          customerId, plan, successUrl, cancelUrl, { userId, plan, offer: "trial" },
          !!user.setupFeeWaived,
        );
      })();

      if (!session) {
        return res.status(409).json({
          error: "The introductory offer is for first-time subscribers only.",
          code: "TRIAL_NOT_ELIGIBLE",
        });
      }

      res.json({ url: session.url, sessionId: session.id });
    } catch (e: any) {
      console.error("Creator checkout error:", e);
      res.status(500).json({ error: e?.message ?? "Failed to create checkout session" });
    }
  });

  // Creator billing portal
  /**
   * REMOVED (pre-live): POST /api/creator/subscription/surplus-invoice
   *                     POST /api/brand/subscription/surplus-invoice
   *
   * Both took `totalAmount` straight from the request body, validated it only as
   * `> 0`, and passed it to a charge_automatically invoice that was finalised
   * immediately. The rates behind that number lived exclusively in two client
   * files, so the amount the platform charged was decided entirely by the
   * caller's browser. Under a test key that was a curiosity; under a live key it
   * is a route where the customer sets their own bill.
   *
   * There was also no idempotency key on the path, so a double click raised two
   * invoices.
   *
   * The sliders that drove these remain, relabelled as an estimator — the maths
   * is useful as a sales tool, it simply must not reach Stripe. Overage will be
   * billed server-side from recorded usage, priced from rates held in the
   * database, and attached to the subscription's own invoice. See the overage
   * scope; stripeService.createSurplusInvoice is kept for that work.
   */

  app.post("/api/creator/subscription/portal", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const user = await storage.getUser(userId);
      if (!user?.stripeCustomerId) {
        return res.status(400).json({ error: "No billing account on file. Please subscribe first." });
      }

      const origin = req.headers.origin ?? publicOrigin(req);
      const portal = await stripeService.createBillingPortal(
        user.stripeCustomerId,
        `${origin}/creator/settings/subscription`,
      );

      res.json({ url: portal.url });
    } catch (e: any) {
      console.error("Creator portal error:", e);
      res.status(500).json({ error: e?.message ?? "Failed to open billing portal" });
    }
  });

  // Creator surplus invoice

  // ==================== BRAND ROUTES ====================
  
  // Get all brands
  app.get("/api/brands", async (req, res) => {
    try {
      const brands = await storage.getBrands();
      res.json(brands.map(toPublicBrand));
    } catch (error) {
      res.status(500).json({ error: "Failed to get brands" });
    }
  });

  // Get single brand
  /**
   * NOT EVERY /api/brands/<word> IS AN ID.
   *
   * Express matches in declaration order, and literal routes are declared
   * later in this file: /stats, /creator-invites, /invite-offer and /mine. This handler
   * swallowed all of them and answered "Brand not found", so the Brand
   * dashboard's performance panel and the Sent Invitations list were not empty —
   * they were 404ing, and showing zeros because a failed query has no rows.
   *
   * Handing them on rather than reordering keeps the diff small; the test in
   * tests/unit/brand-route-shadowing.test.ts fails if a fourth literal route is
   * ever added below without being listed here.
   */
  const BRAND_LITERAL_ROUTES = ["stats", "creator-invites", "invite-offer", "mine", "invite-passes"];

  app.get("/api/brands/:id", async (req, res, next) => {
    if (BRAND_LITERAL_ROUTES.includes(req.params.id)) return next();
    try {
      const brand = await storage.getBrand(req.params.id);
      if (!brand) {
        return res.status(404).json({ error: "Brand not found" });
      }
      res.json(toPublicBrand(brand));
    } catch (error) {
      res.status(500).json({ error: "Failed to get brand" });
    }
  });

  // The caller's own brand (a brand account always has one; see
  // server/brandAccount.ts), so the profile page can show and rename it.
  app.get("/api/brands/mine", async (req, res) => {
    try {
      const uid = (req.session as any)?.userId;
      if (!uid) return res.status(401).json({ error: "Authentication required" });
      const actor = await storage.getUser(uid);
      if (!actor) return res.status(401).json({ error: "User not found" });
      const brand = await ensureOwnBrand(actor);
      if (!brand) return res.status(404).json({ error: "Not a brand account" });
      res.json(toPublicBrand(brand));
    } catch (error) {
      res.status(500).json({ error: "Failed to get brand" });
    }
  });

  // Rename a brand (its owner or an admin). A brand is named from the sign-up
  // form's "Your name or brand name", so a person who typed their own name
  // needs a way to put the company's name on it: it is what creators see when
  // they tag a brand, and what invitations and invoices say.
  app.patch("/api/brands/:id", async (req, res) => {
    try {
      const uid = (req.session as any)?.userId;
      if (!uid) return res.status(401).json({ error: "Authentication required" });
      const brand = await storage.getBrand(req.params.id);
      if (!brand) return res.status(404).json({ error: "Brand not found" });
      const actor = await storage.getUser(uid);
      if (!actor?.isAdmin && brand.ownerId !== uid) return res.status(403).json({ error: "Forbidden" });

      const name = typeof req.body?.name === "string" ? req.body.name.trim().replace(/\s+/g, " ") : "";
      if (name.length < 2 || name.length > 80) {
        return res.status(400).json({ error: "A brand name is 2 to 80 characters" });
      }
      const updated = await storage.updateBrand(brand.id, { name });
      res.json(toPublicBrand(updated ?? { ...brand, name }));
    } catch (error) {
      res.status(500).json({ error: "Failed to rename brand" });
    }
  });

  // Create brand
  app.post("/api/brands", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const actor = await storage.getUser(sessionUserId);
      // A created brand is owned by its creator; only an admin may set a different
      // owner. This makes the brand/product/campaign ownership gates meaningful.
      const data = insertBrandSchema.parse({
        ...req.body,
        ownerId: actor?.isAdmin && req.body?.ownerId ? req.body.ownerId : sessionUserId,
      });
      const brand = await storage.createBrand(data);
      res.status(201).json(brand);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create brand" });
    }
  });

  // ==================== PRODUCT ROUTES ====================

  // isBrandInventoryDiscoverable: server/inventoryAccess.ts

  // Get products (optionally by brand). A caller may always see their OWN brand's
  // inventory; another brand's inventory requires that brand to be subscribed.
  app.get("/api/products", async (req, res) => {
    try {
      const brandId = req.query.brandId as string | undefined;
      const products = await storage.getProducts(brandId);

      const sessionUserId = (req.session as any)?.userId;
      const actor = sessionUserId ? await storage.getUser(sessionUserId) : null;

      /**
       * `mine=true` means MY inventory, not everything I am allowed to see.
       *
       * A Brand's Product Inventory page is about the products they sell — it
       * is where their store API key lives. Unscoped, this endpoint answers the
       * discovery question instead ("whose inventory may I browse"), which is
       * the right answer for a creator tagging a brand and the wrong one here:
       * the client opened her own catalog and found other brands' products in
       * it. Admin is not exempt, or an admin-owned brand would see the whole
       * marketplace as its own stock.
       */
      const mine = req.query.mine === "true";
      if (mine) {
        if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
        const owned = new Map<string, boolean>();
        const ownProducts: typeof products = [];
        for (const p of products) {
          const bid = p.brandId;
          if (!bid) continue;
          if (!owned.has(bid)) {
            const brand = await storage.getBrand(bid);
            owned.set(bid, brand?.ownerId === sessionUserId);
          }
          if (owned.get(bid)) ownProducts.push(p);
        }
        return res.json(ownProducts);
      }

      if (actor?.isAdmin) return res.json(products);

      // Filter to brands whose inventory this caller may discover. Cached per
      // brand so a mixed list costs one lookup per brand, not one per product.
      const allowed = new Map<string, boolean>();
      const visible: typeof products = [];
      for (const p of products) {
        const bid = p.brandId;
        if (!bid) continue;
        if (!allowed.has(bid)) {
          const brand = await storage.getBrand(bid);
          const isOwner = !!sessionUserId && brand?.ownerId === sessionUserId;
          allowed.set(bid, isOwner || (await isBrandInventoryDiscoverable(bid)));
        }
        if (allowed.get(bid)) visible.push(p);
      }
      res.json(visible);
    } catch (error) {
      res.status(500).json({ error: "Failed to get products" });
    }
  });

  // Create product
  app.post("/api/products", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      let { brandId, price, ...rest } = req.body;
      // Resolve brandId — prefer explicit, else the caller's own brand (not an
      // arbitrary first brand, which would let anyone add products to it).
      const actor = await storage.getUser(sessionUserId);
      // A brand account without its brand yet gets it now (server/brandAccount.ts).
      if (!brandId && actor) await ensureOwnBrand(actor);
      const brands = await storage.getBrands();
      if (!brandId) brandId = brands.find(b => b.ownerId === sessionUserId)?.id;
      if (!brandId) return res.status(400).json({ error: "No brand available" });
      const targetBrand = brands.find(b => b.id === brandId);
      if (!targetBrand) return res.status(404).json({ error: "Brand not found" });
      if (!actor?.isAdmin && targetBrand.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      // Drizzle decimal columns are validated as strings by drizzle-zod
      const priceStr = price !== undefined && price !== null ? String(price) : undefined;
      const data = insertProductSchema.parse({ ...rest, brandId, price: priceStr });
      const product = await storage.createProduct(data);
      res.status(201).json(product);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error("Create product error:", error);
      res.status(500).json({ error: "Failed to create product" });
    }
  });

  // Update a product (owner brand or admin only)
  app.patch("/api/products/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const product = await storage.getProduct(req.params.id);
      if (!product) return res.status(404).json({ error: "Product not found" });
      const actor = await storage.getUser(sessionUserId);
      const brand = (await storage.getBrands()).find((b) => b.id === product.brandId);
      if (!actor?.isAdmin && brand?.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const editable = ["name", "description", "price", "imageUrl", "productUrl", "productType", "sku", "category", "isActive"];
      const patch: Record<string, any> = {};
      for (const k of editable) if (k in req.body) patch[k] = req.body[k];
      if (patch.price !== undefined && patch.price !== null) patch.price = String(patch.price);
      const updated = await storage.updateProduct(req.params.id, patch);
      res.json(updated);
    } catch (error) {
      console.error("Update product error:", error);
      res.status(500).json({ error: "Failed to update product" });
    }
  });

  // Delete a product (owner brand or admin only)
  app.delete("/api/products/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const product = await storage.getProduct(req.params.id);
      if (!product) return res.status(404).json({ error: "Product not found" });
      const actor = await storage.getUser(sessionUserId);
      const brand = (await storage.getBrands()).find((b) => b.id === product.brandId);
      if (!actor?.isAdmin && brand?.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      await storage.deleteProduct(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Delete product error:", error);
      res.status(500).json({ error: "Failed to delete product" });
    }
  });

  // ==================== VIDEO ROUTES ====================

  // Get videos for current user
  app.get("/api/videos", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const videos = await storage.getVideos(user.id);
      res.json(videos);
    } catch (error) {
      res.status(500).json({ error: "Failed to get videos" });
    }
  });

  // Get all published videos (global library)
  app.get("/api/videos/library", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user || !(await libraryAccess(user))) return res.status(403).json({ error: "Forbidden" });
      const videos = await storage.getAllPublishedVideos();
      res.json(videos);
    } catch (error) {
      res.status(500).json({ error: "Failed to get library videos" });
    }
  });

  // Get single video
  app.get("/api/videos/:id", async (req, res) => {
    try {
      const video = await storage.getVideo(req.params.id);
      if (!video) {
        return res.status(404).json({ error: "Video not found" });
      }
      res.json(video);
    } catch (error) {
      res.status(500).json({ error: "Failed to get video" });
    }
  });

  // Create video
  app.post("/api/videos", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);

      if (!user) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      // ─── Trial enforcement ─────────────────────────────────────────────────
      const sub = await storage.getBrandSubscription(user.id);
      const hasActiveSubscription = isEntitled(user, sub);

      if (!hasActiveSubscription) {
        const videoCount = await storage.getVideoCountByUser(user.id);
        if (videoCount >= 1) {
          return res.status(403).json({
            error: "TRIAL_EXHAUSTED",
            message:
              "Your free trial allows 1 video upload. Subscribe to a paid plan to upload more videos and unlock unlimited campaigns, analytics, and affiliate payouts.",
          });
        }

        // Duration check for trial videos (max 2 minutes)
        const durationSeconds = req.body.durationSeconds ?? null;
        if (durationSeconds !== null && durationSeconds > 120) {
          return res.status(400).json({
            error: "TRIAL_DURATION_EXCEEDED",
            message:
              "Trial videos are limited to 2 minutes. Please trim your video or subscribe to a paid plan to upload longer videos.",
          });
        }
      }
      // ──────────────────────────────────────────────────────────────────────

      const { brandIds, ...videoData } = req.body;
      const isTrial = !hasActiveSubscription;

      const data = insertVideoSchema.parse({
        ...videoData,
        creatorId: user.id,
        isTrial,
      });
      
      const video = await storage.createVideo(data);

      // Add brand associations
      if (brandIds && Array.isArray(brandIds)) {
        for (const brandId of brandIds) {
          await storage.addVideoBrand({
            videoId: video.id,
            brandId,
          });
        }
      }

      /**
       * A created video KEEPS the status it was created with. A legacy
       * setTimeout here force-published every video 3 seconds after creation,
       * "simulating processing" from the Replit demo days — which overrode
       * Save Draft (the toast said draft, the row said published) and
       * bypassed the transcode gate, publishing player URLs whose renditions
       * did not exist yet. Publishing is now only ever explicit: the publish
       * endpoint or a PATCH, both of which consult bunnyPublishGate.
       */

      /**
       * Close the transcode/creation race. Bunny's webhook fires when the
       * transcode finishes — which can be while the creator is still typing
       * the campaign title, BEFORE this row exists. The webhook then finds no
       * row, answers 200, and never retries, leaving the optimistic
       * play_720p URL on a video whose best real rendition may be 360p.
       * Caught live in the 25 Sep QA click-through. Running the same
       * reconciliation the webhook runs, here AFTER the insert, closes the
       * window from both sides: finished-before-insert is corrected now,
       * finished-after-insert is the webhook's normal case.
       */
      {
        const { bunnyGuidFromUrl } = await import("./bunnyService");
        const guid = bunnyGuidFromUrl(video.videoUrl);
        if (guid) {
          const { handleBunnyTranscodeEvent } = await import("./bunnyWebhook");
          await handleBunnyTranscodeEvent(storage as any, undefined, { VideoGuid: guid })
            .catch((err) => console.warn(`[Bunny] post-create reconcile failed for ${guid}:`, err));
        }
      }

      res.status(201).json(video);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create video" });
    }
  });

  // Update video
  app.patch("/api/videos/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const existing = await storage.getVideo(req.params.id);
      if (!existing) return res.status(404).json({ error: "Video not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && existing.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      /**
       * Explicit allowlist. This previously passed req.body straight into
       * storage.updateVideo, which does db.update(videos).set(data) with no
       * whitelist and no parse — so once past the ownership check above, a
       * creator could write ANY column on their own video row:
       *
       *   creatorId      — hand the video to another account
       *   totalViews / totalClicks / totalRevenue — fabricate their own stats
       *   isTrial        — escape trial accounting
       *   utmCode        — retarget attribution
       *
       * Only the fields the UI actually sends are accepted: VideoDetailSheet
       * sends title/description/categories/thumbnailUrl, and VideoUploadModal
       * sends status/carouselSettings. Unknown keys are dropped by zod rather
       * than reaching the database.
       *
       * `status` is constrained to the two values a creator may legitimately
       * choose; "processing" is server-set and deliberately not offered.
       */
      const videoPatchSchema = z.object({
        title: z.string().min(1).max(300).optional(),
        description: z.string().max(5000).optional(),
        categories: z.string().max(2000).optional(),
        thumbnailUrl: z.string().max(2000).optional(),
        status: z.enum(["draft", "published"]).optional(),
        carouselSettings: z.string().max(20000).optional(),
      });

      const patch = videoPatchSchema.parse(req.body ?? {});
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ error: "No updatable fields supplied" });
      }

      // A Bunny video still transcoding publishes as "processing"; the
      // webhook finishes the promotion when the renditions exist.
      if (patch.status === "published") {
        const { bunnyPublishGate } = await import("./bunnyService");
        (patch as any).status = await bunnyPublishGate(existing.videoUrl);
      }

      const video = await storage.updateVideo(req.params.id, patch);
      if (!video) {
        return res.status(404).json({ error: "Video not found" });
      }
      res.json(video);
    } catch (error) {
      res.status(500).json({ error: "Failed to update video" });
    }
  });

  // Delete video
  app.delete("/api/videos/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const existing = await storage.getVideo(req.params.id);
      if (!existing) return res.status(404).json({ error: "Video not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && existing.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const { deleteVideoCompletely, VIDEO_HAS_SALES } = await import("./videoDeletion");
      const result = await deleteVideoCompletely(req.params.id);
      if (!result.deleted) {
        return result.reason === "has_sales"
          ? res.status(409).json({ error: VIDEO_HAS_SALES, code: "VIDEO_HAS_SALES" })
          : res.status(404).json({ error: "Video not found" });
      }
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete video" });
    }
  });

  // ==================== REFERRAL ROUTES ====================
  
  // Get referrals for current user
  app.get("/api/referrals", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const referrals = await storage.getReferrals(user.id);
      res.json(referrals);
    } catch (error) {
      res.status(500).json({ error: "Failed to get referrals" });
    }
  });

  // Create referral
  app.post("/api/referrals", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      const data = insertBrandReferralSchema.parse({
        ...req.body,
        creatorId: user.id,
      });
      
      const referral = await storage.createReferral(data);

      // Send the referral email to the brand's PR contact, then mark it "sent".
      if (isEmailConfigured()) {
        try {
          const signupUrl = `${publicOrigin(req)}/register?ref=${referral.signupToken}`;
          await sendReferralEmail({
            prContactName: referral.prContactName,
            prContactEmail: referral.prContactEmail,
            creatorDisplayName: user.displayName,
            brandName: referral.brandName,
            message: referral.message,
            signupUrl,
          });
          await storage.updateReferralStatus(referral.id, "sent");
        } catch (emailErr) {
          console.error("Referral email failed:", emailErr);
        }
      }

      res.status(201).json(referral);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create referral" });
    }
  });

  // Submit a brand referral from the brand dashboard (same store as /api/referrals)
  app.post("/api/brand-referrals", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const data = insertBrandReferralSchema.parse({ ...req.body, creatorId: user.id });
      const referral = await storage.createReferral(data);

      // Send the referral email to the brand's PR contact, then mark it "sent".
      if (isEmailConfigured()) {
        try {
          const signupUrl = `${publicOrigin(req)}/register?ref=${referral.signupToken}`;
          await sendReferralEmail({
            prContactName: referral.prContactName,
            prContactEmail: referral.prContactEmail,
            creatorDisplayName: user.displayName,
            brandName: referral.brandName,
            message: referral.message,
            signupUrl,
          });
          await storage.updateReferralStatus(referral.id, "sent");
        } catch (emailErr) {
          console.error("Brand referral email failed:", emailErr);
        }
      }

      res.status(201).json(referral);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error("Create brand referral error:", error);
      res.status(500).json({ error: "Failed to create brand referral" });
    }
  });

  // Resend a referral email (owner creator or admin only)
  app.post("/api/referrals/:id/resend", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      const referral = await storage.getReferral(req.params.id);
      if (!referral) return res.status(404).json({ error: "Referral not found" });
      // getReferral is not scoped by creator, so enforce ownership here.
      if (!user.isAdmin && referral.creatorId !== user.id) {
        return res.status(403).json({ error: "Forbidden" });
      }

      if (!isEmailConfigured()) {
        return res.status(503).json({ error: "Email is not configured" });
      }

      const signupUrl = `${publicOrigin(req)}/register?ref=${referral.signupToken}`;
      await sendReferralEmail({
        prContactName: referral.prContactName,
        prContactEmail: referral.prContactEmail,
        creatorDisplayName: user.displayName,
        brandName: referral.brandName,
        message: referral.message,
        signupUrl,
      });
      await storage.updateReferralStatus(referral.id, "sent");

      res.json({ success: true });
    } catch (error) {
      console.error("Resend referral error:", error);
      res.status(500).json({ error: "Failed to resend referral" });
    }
  });

  // ==================== BRAND OUTREACH ROUTES ====================

  // Create brand outreach (creator sends email to brand PR contact)
  app.post("/api/brand-outreach", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      const data = insertBrandOutreachSchema.parse({
        ...req.body,
        creatorId: user.id,
      });

      const outreach = await storage.createBrandOutreach(data);

      const baseUrl = publicOrigin(req);
      const authorizeUrl = `${baseUrl}/brand-authorize/${outreach.authToken}`;
      /**
       * A LINK THE RECIPIENT CAN ACTUALLY OPEN.
       *
       * Both branches of this pointed at /creator/my-videos — the creator's own
       * dashboard, behind AuthGuard. A brand's PR contact clicking "preview the
       * video" was sent to a login screen for an account they do not have. The
       * client asked to "include the Video link to preview the campaign"; this
       * is why it was not working.
       *
       * The embed is the public, no-auth view of exactly what they are being
       * asked to authorize.
       */
      const videoPreviewUrl = outreach.videoId
        ? `${baseUrl}/embed/${outreach.videoId}`
        : `${baseUrl}/`;

      /**
       * The poster frame for the email. Email clients strip real video, so
       * the brand sees the video's own thumbnail with a watch button — the
       * stored thumbnailUrl (Bunny's generated still), through the delivery
       * helper's thumbnail sizing for the legacy Cloudinary rows.
       */
      const outreachVideo = outreach.videoId
        ? await storage.getVideo(outreach.videoId).catch(() => undefined)
        : undefined;
      const videoThumbnailUrl = outreachVideo
        ? videoDeliveryUrl(outreachVideo.thumbnailUrl || videoPosterUrl(outreachVideo.videoUrl), "thumbnail") || null
        : null;

      const creatorProfile = await storage.getUserProfile(user.id).catch(() => undefined);

      if (isEmailConfigured()) {
        await sendBrandOutreachEmail({
          prContactName: outreach.prContactName,
          prContactEmail: outreach.prContactEmail,
          creatorDisplayName: user.displayName,
          // The handle the client asked the email to use. Null for a creator
          // who has not set one; the email falls back to the display name.
          creatorInstagramHandle: creatorProfile?.instagramHandle ?? null,
          brandName: outreach.brandName,
          videoTitle: outreach.videoTitle ?? "Video Preview",
          videoPreviewUrl,
          videoThumbnailUrl,
          authorizeUrl,
          creatorMessage: outreach.creatorMessage ?? undefined,
        });
        await storage.updateBrandOutreachStatus(outreach.id, "email_sent");
      } else {
        console.warn("[Brand Outreach] Email not configured. Set RESEND_API_KEY env var.");
        await storage.updateBrandOutreachStatus(outreach.id, "email_sent");
      }

      res.status(201).json({ ...outreach, authorizeUrl });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error("[Brand Outreach] Failed:", error);
      res.status(500).json({ error: "Failed to send brand outreach" });
    }
  });

  // Get outreach requests for the current creator
  app.get("/api/brand-outreach", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const outreaches = await storage.getBrandOutreachesByCreator(user.id);
      res.json(outreaches);
    } catch (error) {
      res.status(500).json({ error: "Failed to get outreach requests" });
    }
  });

  // Public: get outreach details by auth token (brand PR contact's view)
  app.get("/api/brand-outreach/authorize/:token", async (req, res) => {
    try {
      const outreach = await storage.getBrandOutreachByToken(req.params.token);
      if (!outreach) return res.status(404).json({ error: "Outreach request not found" });
      if (outreach.status === "authorized" || outreach.status === "agreement_sent" || outreach.status === "completed" || outreach.status === "declined") {
        return res.status(410).json({ error: "This link has already been used", status: outreach.status });
      }
      // Return safe subset
      res.json({
        id: outreach.id,
        brandName: outreach.brandName,
        prContactName: outreach.prContactName,
        videoTitle: outreach.videoTitle,
        videoUrl: outreach.videoUrl,
        creatorMessage: outreach.creatorMessage,
        status: outreach.status,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to get outreach details" });
    }
  });

  // Public: brand PR contact clicks "Let's Do This!" — authorize and send DocuSign email
  app.post("/api/brand-outreach/authorize/:token", async (req, res) => {
    try {
      const outreach = await storage.getBrandOutreachByToken(req.params.token);
      if (!outreach) return res.status(404).json({ error: "Outreach request not found" });
      if (outreach.status !== "pending" && outreach.status !== "email_sent") {
        return res.status(410).json({ error: "This link has already been used" });
      }

      await storage.updateBrandOutreachStatus(outreach.id, "authorized", new Date());

      const creator = await storage.getUser(outreach.creatorId);
      const embedCode = `<script src="https://embed.join.materialized.com/player.js" data-video="${outreach.videoId ?? "pending"}" data-brand="${outreach.brandName}"></script>`;
      // When DOCUSIGN_* is unset this returns the exact static fallback
      // (process.env.DOCUSIGN_SIGNING_URL ?? "https://app.docusign.com/templates");
      // when configured it mints a real embedded-signing envelope URL. Never throws.
      const signCompleteUrl = `${publicOrigin(req)}/brand-outreach/signed/${outreach.id}`;
      const docuSignUrl = await resolveSigningUrl(outreach, signCompleteUrl);

      if (isEmailConfigured()) {
        await sendBrandAgreementEmail({
          prContactName: outreach.prContactName,
          prContactEmail: outreach.prContactEmail,
          creatorDisplayName: creator?.displayName ?? "The creator",
          brandName: outreach.brandName,
          videoTitle: outreach.videoTitle ?? "Video",
          docuSignUrl,
          embedCode,
        });
        await storage.updateBrandOutreachStatus(outreach.id, "agreement_sent");
      } else {
        await storage.updateBrandOutreachStatus(outreach.id, "agreement_sent");
      }

      // Tell the creator their brand said yes. Never in the way of the answer.
      notifyCreatorOfAnswer(req, outreach, creator, true).catch((e) => console.error("[Brand Outreach] notify:", e?.message));

      res.json({ success: true, message: "Authorization received. Agreement email sent." });
    } catch (error) {
      console.error("[Brand Outreach Authorize] Failed:", error);
      res.status(500).json({ error: "Failed to authorize outreach" });
    }
  });

  /**
   * Public: the brand says "not this time". There was no way to decline at all
   * (23 Oct 2026), so a creator never heard back from a brand that passed, and
   * the request sat at "email sent" for ever. An optional note goes to the
   * creator as written.
   */
  app.post("/api/brand-outreach/decline/:token", async (req, res) => {
    try {
      const outreach = await storage.getBrandOutreachByToken(req.params.token);
      if (!outreach) return res.status(404).json({ error: "Outreach request not found" });
      if (outreach.status !== "pending" && outreach.status !== "email_sent") {
        return res.status(410).json({ error: "This link has already been used" });
      }
      const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
      await storage.updateBrandOutreachStatus(outreach.id, "declined");
      const creator = await storage.getUser(outreach.creatorId);
      notifyCreatorOfAnswer(req, outreach, creator, false, note).catch((e) => console.error("[Brand Outreach] notify:", e?.message));
      res.json({ success: true });
    } catch (error) {
      console.error("[Brand Outreach Decline] Failed:", error);
      res.status(500).json({ error: "Failed to record your answer" });
    }
  });

  // ==================== ANALYTICS ROUTES ====================
  
  // Get stats overview
  app.get("/api/analytics/stats", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      const stats = await storage.getVideoStats(user.id);
      const charityContribution = Number(user.charityContribution || 0);
      
      res.json({
        ...stats,
        charityContribution,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to get stats" });
    }
  });

  // Month-to-date numbers for the creator dashboard's "This month" panel.
  // /api/analytics/stats above is lifetime and stays as it is for its callers.
  app.get("/api/analytics/month", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { creatorMonthStats } = await import("./dashboardStats");
      res.json(await creatorMonthStats(sessionUserId));
    } catch (error) {
      console.error("Creator month stats error:", error);
      res.status(500).json({ error: "Failed to get stats" });
    }
  });

  // Get detailed analytics
  app.get("/api/analytics/detailed", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      if ((user as any).sampleStats) {
        const { sampleAllTime } = await import("./sampleStats");
        return res.json(sampleAllTime(user.id, "creator"));
      }
      const stats = await storage.getVideoStats(user.id);

      // Scope all detailed aggregations to this creator's videos.
      const creatorVideos = await storage.getVideos(user.id);
      const creatorVideoIds = creatorVideos.map((v) => v.id);
      const scope = { type: "creator" as const, videoIds: creatorVideoIds };

      const { viewsByDay, viewsByHour } = await storage.getAnalyticsTimeSeries(scope);
      const topCountries = await storage.getAnalyticsGeo(scope);
      const deviceBreakdown = await storage.getAnalyticsDevices(scope);

      // Real sales metrics from verified purchase events.
      const totalClicksNum = stats.totalClicks || 0;
      const { salesVolumeUnits, salesVolumeValue } = await storage.getAnalyticsSalesStats(scope);
      const averageSpend = salesVolumeUnits > 0 ? +(salesVolumeValue / salesVolumeUnits).toFixed(2) : 0;
      const salesConversionRate = totalClicksNum > 0 ? +((salesVolumeUnits / totalClicksNum) * 100).toFixed(1) : 0;

      // Get real embed deployment data for this creator's videos
      const userVideos = creatorVideos;
      const realEmbedTraces: any[] = [];
      for (const video of userVideos.slice(0, 10)) {
        const deployments = await storage.getEmbedDeploymentsByAffiliate(video.creatorId);
        for (const d of deployments) {
          if (d.videoId === video.id) {
            realEmbedTraces.push({
              utmCode: d.utmCode || "",
              videoTitle: video.title,
              publisherName: "",
              referrerDomain: d.referrerDomain || "",
              referrerUrl: d.referrerUrl || "",
              totalLoads: d.totalLoads || 0,
              totalClicks: 0,
              totalConversions: 0,
              revenue: 0,
            });
          }
        }
      }

      res.json({
        ...stats,
        topCountries,
        deviceBreakdown,
        viewsByDay,
        viewsByHour,
        averageSpend,
        salesConversionRate,
        salesVolumeUnits,
        salesVolumeValue,
        embedTraces: realEmbedTraces,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to get detailed analytics" });
    }
  });

  // Get brand analytics (all videos featuring brand products, with embed traces)
  app.get("/api/analytics/brand-detailed", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      // Brand aggregations run platform-wide (unscoped) to stay internally
      // consistent with the brandViewStats block below. Proper per-brand scoping
      // is a separate correctness fix.
      const scope = { type: "brand" as const };
      const { viewsByDay, viewsByHour } = await storage.getAnalyticsTimeSeries(scope);
      const topCountries = await storage.getAnalyticsGeo(scope);
      const deviceBreakdown = await storage.getAnalyticsDevices(scope);

      // Get real brand stats from analytics
      const { db } = await import("./db");
      const { analyticsEvents: ae } = await import("@shared/schema");
      const { sql: sqlFn } = await import("drizzle-orm");
      const [brandViewStats] = await db.select({
        totalViews: sqlFn<number>`COALESCE(COUNT(CASE WHEN ${ae.eventType} = 'view' THEN 1 END), 0)::int`,
        totalClicks: sqlFn<number>`COALESCE(COUNT(CASE WHEN ${ae.eventType} = 'click' THEN 1 END), 0)::int`,
        totalRevenue: sqlFn<number>`COALESCE(SUM(CASE WHEN ${ae.eventType} = 'purchase' THEN ${ae.revenue}::numeric ELSE 0 END), 0)::float`,
      }).from(ae);

      const totalViews = brandViewStats?.totalViews ?? 0;
      const totalClicks = brandViewStats?.totalClicks ?? 0;
      const totalRevenue = brandViewStats?.totalRevenue ?? 0;
      const { salesVolumeUnits, salesVolumeValue } = await storage.getAnalyticsSalesStats(scope);
      const averageSpend = salesVolumeUnits > 0 ? +(salesVolumeValue / salesVolumeUnits).toFixed(2) : 0;
      const salesConversionRate = totalClicks > 0 ? +((salesVolumeUnits / totalClicks) * 100).toFixed(1) : 0;

      res.json({
        totalViews,
        totalClicks,
        totalRevenue,
        averageCTR: totalViews > 0 ? +((totalClicks / totalViews) * 100).toFixed(2) : 0,
        topCountries,
        deviceBreakdown,
        viewsByDay,
        viewsByHour,
        averageSpend,
        salesConversionRate,
        salesVolumeUnits,
        salesVolumeValue,
        embedTraces: [],
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to get brand analytics" });
    }
  });

  // Get publisher/affiliate analytics (only their embed codes, not total audience)
  app.get("/api/analytics/publisher-detailed", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      if ((user as any).sampleStats) {
        const { sampleAllTime } = await import("./sampleStats");
        return res.json({ ...sampleAllTime(user.id, "publisher"), isPublisherView: true });
      }
      // Scope all publisher aggregations to this affiliate's events only.
      const scope = { type: "publisher" as const, affiliateId: user.id };
      const { viewsByDay, viewsByHour } = await storage.getAnalyticsTimeSeries(scope);
      const topCountries = await storage.getAnalyticsGeo(scope);
      const deviceBreakdown = await storage.getAnalyticsDevices(scope);

      // Get real embed deployment data for this publisher
      const deployments = await storage.getEmbedDeploymentsByAffiliate(user.id);
      const earnings = await storage.getAffiliateEarningsFromLedger(user.id);
      const myCampaigns = await storage.getCampaignAffiliatesByUser(user.id);

      const embedTraces = deployments.map(d => ({
        utmCode: d.utmCode || "",
        videoTitle: "",
        publisherName: user.displayName,
        referrerDomain: d.referrerDomain || "",
        referrerUrl: d.referrerUrl || "",
        totalLoads: d.totalLoads || 0,
        totalClicks: 0,
        totalConversions: 0,
        revenue: 0,
      }));

      // Aggregate from campaign affiliates for real stats
      const myTotalViews = myCampaigns.reduce((s, c) => s + (c.totalClicks || 0), 0) + deployments.reduce((s, d) => s + (d.totalLoads || 0), 0);
      const myTotalClicks = myCampaigns.reduce((s, c) => s + (c.totalClicks || 0), 0);
      const myTotalRevenue = earnings.totalCommission || 0;
      const myTotalConversions = myCampaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
      const averageSpend = myTotalConversions > 0 ? +(myTotalRevenue / myTotalConversions).toFixed(2) : 0;
      const salesConversionRate = myTotalClicks > 0 ? +((myTotalConversions / myTotalClicks) * 100).toFixed(1) : 0;

      res.json({
        totalViews: myTotalViews,
        totalClicks: myTotalClicks,
        totalRevenue: myTotalRevenue,
        averageCTR: myTotalViews > 0 ? +((myTotalClicks / myTotalViews) * 100).toFixed(2) : 0,
        topCountries,
        deviceBreakdown,
        viewsByDay,
        viewsByHour,
        averageSpend,
        salesConversionRate,
        salesVolumeUnits: myTotalConversions,
        salesVolumeValue: myTotalRevenue,
        embedTraces,
        isPublisherView: true,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to get publisher analytics" });
    }
  });

  // Track analytics event
/**
   * What POST /api/analytics/events accepts from an unauthenticated caller.
   *
   * Matches exactly what the two deployed embed players send — videoId,
   * eventType, utmCode, referrerDomain (see the widget scripts at the bottom of
   * this file) — plus productId, which the carousel sends on a click.
   *
   * Everything else about an event is decided by the server: the creator comes
   * from the video, geo and device from the request, the affiliate from a utm
   * code that must match the video, and the viewer hash from the connection.
   *
   * eventType is an enum here because the column is plain text with no CHECK
   * constraint, so this is the only thing standing between the dashboards and
   * arbitrary event types.
   */
  const analyticsIngestSchema = z.object({
    videoId: z.string().min(1),
    eventType: z.enum(["view", "click", "purchase"]),
    productId: z.string().min(1).optional(),
    utmCode: z.string().max(200).optional(),
    referrerDomain: z.string().max(253).optional(),
  });
  app.post("/api/analytics/events", async (req, res) => {
    try {
      /**
       * Narrow, explicit input — NOT the table's insert schema.
       *
       * This endpoint is unauthenticated by necessity: it is called by embed
       * scripts running on third-party sites that have no session. It used to
       * parse with `insertAnalyticsEventSchema`, which is
       * `createInsertSchema(analyticsEvents)` and therefore accepted EVERY
       * column — so a caller could set `revenue` to any value (it feeds the
       * revenue figures on the creator, brand and admin dashboards), invent an
       * `eventType` (a plain text column with no enum and no CHECK), or
       * override the server's own geo/device classification.
       *
       * Only the four fields the deployed embeds actually send are accepted,
       * plus productId for click attribution. Everything else is derived by the
       * server below. Anything not listed here is silently dropped by zod,
       * which is what keeps already-deployed embeds working unchanged.
       *
       * revenue is deliberately absent: production has never recorded a single
       * purchase event, so nothing legitimate sends it, and it drives money
       * figures on three dashboards.
       */
      const data = analyticsIngestSchema.parse(req.body);

      /**
       * The video must exist, and it decides the attribution.
       *
       * Previously videoId was taken on trust with only the foreign key
       * standing behind it, and video ids are public — every embed snippet
       * contains one. Loading the video costs one indexed lookup and gives us
       * the creator, which is what the billing aggregate is keyed on.
       */
      const video = await storage.getVideo(data.videoId);
      if (!video) return res.status(404).json({ error: "Unknown video" });

      let affiliateId: string | null = null;
      let campaignAffiliateId: string | null = null;
      let resolvedCommissionRate: string | null = null;

      const utmCode = data.utmCode || null;
      if (utmCode) {
        const resolved = await storage.resolveUtmToAffiliate(utmCode);
        // The resolver knows which video the code belongs to, and this used to
        // ignore it — so a caller could staple one affiliate's utm code onto an
        // unrelated video and have the event credited to them. Attribution now
        // requires the code and the video to agree.
        if (resolved && resolved.videoId === data.videoId) {
          affiliateId = resolved.affiliateId;
          campaignAffiliateId = resolved.campaignAffiliateId;
          resolvedCommissionRate = resolved.commissionRate;
        }
      }

      // Geo and device are derived from the request, full stop. The previous
      // `data.device ?? classifyDevice(...)` let the caller win, which is the
      // opposite of what its own comment claimed.
      const device = classifyDevice(req.headers["user-agent"]);
      const country = deriveCountry(req);

      /**
       * Deduplicate billable views at the database.
       *
       * A partial unique index on (video_id, viewer_hash) for event_type='view'
       * means a reload, a prefetch, a second tab or a retried beacon collapses
       * into the one view that was already counted. Catching the violation and
       * returning success is correct: a viewer revisiting a page has not done
       * anything wrong, and the embed must not retry.
       *
       * Only views are deduplicated — a viewer may legitimately click several
       * products on the same video.
       */
      const viewer = viewerHash(req);

      let event;
      try {
        event = await storage.createAnalyticsEvent({
          ...data,
          affiliateId,
          device,
          country,
          creatorId: video.creatorId,
          viewerHash: viewer,
        } as any);
      } catch (err) {
        if (isUniqueViolation(err)) {
          return res.status(200).json({ deduplicated: true });
        }
        throw err;
      }

      if (affiliateId && data.referrerDomain) {
        const videoId = data.videoId;
        const deployUtmCode = utmCode || "";
        const existing = await storage.getEmbedDeployment(affiliateId, videoId, data.referrerDomain, deployUtmCode);
        if (existing) {
          await storage.incrementEmbedDeploymentLoads(existing.id);
        } else {
          await storage.createEmbedDeployment({
            affiliateId,
            videoId,
            utmCode: utmCode || "",
            referrerDomain: data.referrerDomain,
            referrerUrl: (data as any).referrerUrl || data.referrerDomain,
          });
        }
      }

      // Purchase events are recorded above for funnel analytics, but they do NOT
      // move money: the sale amount here is client-supplied and unverified, so
      // trusting it would let anyone mint commissions for any affiliate. Commissions
      // are created only from *verified* sales via the authenticated POST /api/sales
      // endpoint (reconciliation / signed store webhook). See server/commissions.ts.

      if (data.eventType === "click" && campaignAffiliateId) {
        const ca = (await storage.getCampaignAffiliates(data.videoId)).find(c => c.id === campaignAffiliateId);
        if (ca) {
          await storage.updateCampaignAffiliateStats(campaignAffiliateId, {
            totalClicks: (ca.totalClicks || 0) + 1,
          });
        }
      }

      res.status(201).json(event);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error("Analytics event error:", error);
      res.status(500).json({ error: "Failed to track event" });
    }
  });

  /**
   * Watch progress from the players (server/watchTime.ts). Open by necessity,
   * like the events route above: the players run on publishers' pages with no
   * session. The video decides the creator and the length; the seconds are
   * capped server-side, so the body can only ever claim what was possible.
   * sendBeacon posts text/plain, which the global JSON parser leaves alone.
   */
  app.post("/api/analytics/watch", express.text({ type: "text/plain", limit: "4kb" }), async (req, res) => {
    try {
      const { parseWatchReport, resolveVideoSeconds, watchViewerKey, recordWatchTime } = await import("./watchTime");
      const report = parseWatchReport(req.body);
      if (!report) return res.status(400).json({ error: "Invalid watch report" });
      const video = await storage.getVideo(report.videoId);
      if (!video) return res.status(404).json({ error: "Unknown video" });
      const key = watchViewerKey(report.sid, req);
      // No way to tell one viewing from another: record nothing rather than guess.
      if (!key) return res.status(204).end();
      // Credited to a Publisher only when the code and the video agree, the
      // same rule /api/analytics/events applies to views.
      let affiliateId: string | null = null;
      if (report.utm) {
        const resolved = await storage.resolveUtmToAffiliate(report.utm);
        if (resolved && resolved.videoId === video.id) affiliateId = resolved.affiliateId;
      }
      await recordWatchTime({
        videoId: video.id,
        creatorId: video.creatorId,
        affiliateId,
        key,
        reported: report.seconds,
        videoSeconds: resolveVideoSeconds(video.durationSeconds, report.duration),
      });
      res.status(204).end();
    } catch (error) {
      console.error("Watch time error:", error);
      res.status(500).json({ error: "Failed to record watch time" });
    }
  });

  /**
   * The creator dashboard (client, 16 Nov 2026): the signed-in account's own
   * videos only, for a period, its previous period, a category and a currency.
   * See server/creatorDashboard.ts for what each number is counted from.
   */
  app.get("/api/creator/dashboard", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const { parseDashboardQuery, creatorDashboard } = await import("./creatorDashboard");
      const q = parseDashboardQuery(req.query as Record<string, unknown>);
      if (!q.ok) return res.status(400).json({ error: q.error });
      res.json(await creatorDashboard(user.id, q.value));
    } catch (error) {
      console.error("Creator dashboard error:", error);
      res.status(500).json({ error: "Failed to load the dashboard" });
    }
  });

  // ─── Creator Toolkit (client, 18 Nov 2026): server/creatorToolkit.ts ───────
  app.get("/api/toolkit", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { toolkitForViewer } = await import("./creatorToolkit");
      res.json(await toolkitForViewer(sessionUserId));
    } catch (error) {
      console.error("Toolkit error:", error);
      res.status(500).json({ error: "Failed to load the toolkit" });
    }
  });

  // A tool card's link goes through here so each click is counted, then on
  // to the partner. It only ever redirects to a link admin saved on a live card.
  app.get("/api/toolkit/go/:slot", async (req, res) => {
    try {
      const slot = Number(req.params.slot);
      if (!Number.isInteger(slot) || slot < 0 || slot > 1) return res.status(404).send("Not found");
      const { recordToolClick } = await import("./creatorToolkit");
      const to = await recordToolClick(slot, (req.session as any)?.userId ?? null);
      if (!to) return res.status(404).send("This offer has ended");
      // Locked for this viewer: back to the dashboard, where the unlock is.
      if (to === "locked") return res.redirect(302, `${publicOrigin(req)}/creator`);
      res.redirect(302, to);
    } catch (error) {
      console.error("Toolkit click error:", error);
      res.status(500).send("Something went wrong");
    }
  });

  // ─── Brand Toolkit (client, 3 Dec 2026): server/brandToolkit.ts ────────────
  // The partner tool cards on the brand homepage. Nothing in it is locked.
  app.get("/api/brand-toolkit", async (req, res) => {
    try {
      if (!(req.session as any)?.userId) return res.status(401).json({ error: "Authentication required" });
      const { brandToolkitForViewer } = await import("./brandToolkit");
      res.json(await brandToolkitForViewer());
    } catch (error) {
      console.error("Brand toolkit error:", error);
      res.status(500).json({ error: "Failed to load the toolkit" });
    }
  });

  // Counted, then on to the partner. It only ever redirects to a link admin
  // saved on a live card; a "Coming soon" card has nowhere to go.
  app.get("/api/brand-toolkit/go/:slot", async (req, res) => {
    try {
      const { recordBrandToolClick } = await import("./brandToolkit");
      const to = await recordBrandToolClick(Number(req.params.slot), (req.session as any)?.userId ?? null);
      if (!to) return res.status(404).send("This offer isn't open");
      res.redirect(302, to);
    } catch (error) {
      console.error("Brand toolkit click error:", error);
      res.status(500).send("Something went wrong");
    }
  });

  // ─── Unlocking the Toolkit's partner tools (client, 1 Dec 2026) ────────────
  // $15 by card for a month, or one wallet token for three. The price is the
  // server's constant; nothing about it comes from the request. Rules and the
  // checks are in server/toolkitAccess.ts.
  app.post("/api/toolkit/unlock/checkout", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const { TOOLKIT_CHECKOUT_PURPOSE, TOOLKIT_MONTH_CENTS } = await import("./toolkitAccess");
      const origin = publicOrigin(req);
      const session = await stripeService.createPlatformFeeCheckout({
        amountCents: TOOLKIT_MONTH_CENTS,
        currency: getPlatformCurrency(),
        productName: "Creator Toolkit, one month",
        customerId: user.stripeCustomerId ?? null,
        customerEmail: user.email ?? null,
        successUrl: `${origin}/creator?toolkit_session={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${origin}/creator?toolkit_cancelled=1`,
        metadata: { purpose: TOOLKIT_CHECKOUT_PURPOSE, userId: user.id },
        // Collapses a double click into one session; a later retry gets a new one.
        idempotencyKey: `toolkit-unlock-${user.id}-${Math.floor(Date.now() / 60_000)}`,
      });
      res.json({ checkoutUrl: session.url });
    } catch (error) {
      console.error("Toolkit checkout error:", error);
      res.status(500).json({ error: "Couldn't start the card payment" });
    }
  });

  // Back from Stripe Checkout: switch the tools on if, and only if, Stripe says
  // this session paid the full price for this user. The webhook does the same.
  app.post("/api/toolkit/unlock/confirm", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "";
      if (!sessionId.startsWith("cs_")) return res.status(400).json({ error: "Missing checkout session" });
      const { checkToolkitCheckout, grantFromCheckout, TOOLKIT_MONTH_CENTS } = await import("./toolkitAccess");
      const session = await stripeService.retrieveCheckoutSession(sessionId);
      const currency = getPlatformCurrency();
      const check = checkToolkitCheckout(session, { amountCents: TOOLKIT_MONTH_CENTS, currency, userId: sessionUserId });
      if (!check.ok) return res.status(402).json({ error: "Payment not completed", reason: check.reason });
      const until = await grantFromCheckout(session.id, sessionUserId, currency);
      res.json({ success: true, until: until ? new Date(until).toISOString() : null });
    } catch (error) {
      console.error("Toolkit checkout confirm error:", error);
      res.status(500).json({ error: "Couldn't confirm the payment" });
    }
  });

  // Unlock with a wallet token. The wallet debited is always the session
  // user's, never an id from the request.
  app.post("/api/toolkit/unlock/tokens", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const seenUntil = typeof req.body?.seenUntil === "string" ? req.body.seenUntil : null;
      const { unlockWithTokens } = await import("./toolkitAccess");
      const r = await unlockWithTokens(sessionUserId, seenUntil);
      if (!r.ok) return res.status(r.status).json({ error: r.error, balance: r.balance, required: r.required, until: r.until });
      res.json({ success: true, until: r.until, alreadyPaid: r.alreadyPaid });
    } catch (error) {
      console.error("Toolkit token unlock error:", error);
      res.status(500).json({ error: "Couldn't unlock the Toolkit" });
    }
  });

  app.post("/api/videos/:id/challenge", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const enter = req.body?.enter !== false;
      const { setChallengeEntry } = await import("./creatorToolkit");
      const r = await setChallengeEntry(String(req.params.id), sessionUserId, enter);
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      res.json({ month: r.month });
    } catch (error) {
      console.error("Challenge entry error:", error);
      res.status(500).json({ error: "Could not update the entry" });
    }
  });

  // Partner promotions (server/partnerPromotions.ts): the "MTRLZD x {Partner}"
  // $2,000 prize a creator can enter when they publish, if their partner runs one.
  app.get("/api/promotions/mine", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { promotionForCreator } = await import("./partnerPromotions");
      res.json({ promotion: await promotionForCreator(sessionUserId) });
    } catch (error) {
      console.error("Promotion lookup error:", error);
      res.status(500).json({ error: "Couldn't load the promotion" });
    }
  });

  app.post("/api/videos/:id/promotion", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const promotionId = typeof req.body?.promotionId === "string" ? req.body.promotionId : "";
      if (!promotionId) return res.status(400).json({ error: "Which promotion?" });
      const { enterPromotion } = await import("./partnerPromotions");
      const r = await enterPromotion(promotionId, String(req.params.id), sessionUserId);
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      res.json({ entered: true });
    } catch (error) {
      console.error("Promotion entry error:", error);
      res.status(500).json({ error: "Could not enter the promotion" });
    }
  });

  app.post("/api/film-awards/register", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { filmAwardRegistrationSchema } = await import("@shared/creatorToolkit");
      const parsed = filmAwardRegistrationSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Check the details" });
      const { registerForFilmAwards } = await import("./creatorToolkit");
      await registerForFilmAwards(sessionUserId, parsed.data.email, parsed.data.handle);
      res.json({ ok: true });
    } catch (error) {
      console.error("Film awards registration error:", error);
      res.status(500).json({ error: "Could not register" });
    }
  });

  /**
   * The same dashboard for every account type (client, 18 Nov 2026):
   * ?as=creator|brand|publisher, defaulting to the account's role. Each
   * audience only ever reads the signed-in account's own numbers.
   */
  app.get("/api/dashboard/performance", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const { parseDashboardQuery, performanceDashboard, audienceFor } = await import("./creatorDashboard");
      const audience = audienceFor(req.query.as, (user as any).role);
      if (!audience) return res.status(400).json({ error: "Unknown dashboard" });
      const q = parseDashboardQuery(req.query as Record<string, unknown>);
      if (!q.ok) return res.status(400).json({ error: q.error });
      const real = await performanceDashboard({ audience, userId: user.id }, q.value);
      if (!(user as any).sampleStats) return res.json(real);
      // A demo account: made-up figures over its own videos, labelled as such.
      const { sampleDashboard } = await import("./sampleStats");
      res.json(sampleDashboard(real, user.id, await carouselProductNames(user.id)));
    } catch (error) {
      console.error("Performance dashboard error:", error);
      res.status(500).json({ error: "Failed to load the dashboard" });
    }
  });

  // Get affiliate publishers analytics with sorting. Returns publisher names and
  // email addresses, so it must be authenticated AND scoped: a creator only sees
  // publishers who reposted their own videos. Admins see the whole platform.
  app.get("/api/analytics/affiliate-publishers", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor) return res.status(401).json({ error: "User not found" });

      const { sortBy = "earnings", order = "desc" } = req.query;
      const validSortFields = ["earnings", "clicks", "conversions", "revenue", "conversionRate"];
      const sortField = validSortFields.includes(sortBy as string) ? sortBy as string : "earnings";
      const sortOrder = order === "asc" ? "asc" : "desc";

      // Get campaign affiliates with user info, scoped to the caller unless admin
      const affiliatePublishers = await storage.getAffiliatePublishersAnalytics(
        actor.isAdmin ? undefined : sessionUserId,
      );
      
      // Sort based on the requested field
      const sorted = [...affiliatePublishers].sort((a, b) => {
        let aVal: number, bVal: number;
        switch (sortField) {
          case "clicks":
            aVal = a.totalClicks;
            bVal = b.totalClicks;
            break;
          case "conversions":
            aVal = a.totalConversions;
            bVal = b.totalConversions;
            break;
          case "revenue":
            aVal = parseFloat(a.totalRevenue);
            bVal = parseFloat(b.totalRevenue);
            break;
          case "conversionRate":
            aVal = a.totalClicks > 0 ? (a.totalConversions / a.totalClicks) * 100 : 0;
            bVal = b.totalClicks > 0 ? (b.totalConversions / b.totalClicks) * 100 : 0;
            break;
          case "earnings":
          default:
            aVal = parseFloat(a.totalEarnings);
            bVal = parseFloat(b.totalEarnings);
            break;
        }
        return sortOrder === "asc" ? aVal - bVal : bVal - aVal;
      });
      
      res.json(sorted);
    } catch (error) {
      res.status(500).json({ error: "Failed to get affiliate publishers analytics" });
    }
  });

  // Get commission transactions for an affiliate
  app.get("/api/commissions/:affiliateId", requireSelfOrAdmin("affiliateId"), async (req, res) => {
    try {
      const transactions = await storage.getCommissionTransactions(req.params.affiliateId);
      res.json(transactions);
    } catch (error) {
      res.status(500).json({ error: "Failed to get commission transactions" });
    }
  });

  // Get affiliate earnings computed from the commission transactions ledger
  app.get("/api/commissions/:affiliateId/earnings", requireSelfOrAdmin("affiliateId"), async (req, res) => {
    try {
      const earnings = await storage.getAffiliateEarningsFromLedger(req.params.affiliateId);
      res.json(earnings);
    } catch (error) {
      res.status(500).json({ error: "Failed to get affiliate earnings" });
    }
  });

  /**
   * Literal /api/payouts/<name> GET routes declared further down this file.
   * Express matches in declaration order, so without this hand-off the :userId
   * route below takes them as a user id: GET /api/payouts/nudge was answered
   * "403 Forbidden" by requireSelfOrAdmin for every account that is not an
   * admin, and the payout nudge never showed for anyone. Add a name here when
   * a new literal route is added; tests/unit/payout-nudge-route.test.ts fails
   * if one is missed.
   */
  const PAYOUT_LITERAL_ROUTES = ["nudge"];

  // List an affiliate's payouts
  app.get("/api/payouts/:userId", (req, _res, next) => {
    // next("route") skips this route's guard and handler and carries on to the
    // literal route declared later.
    if (PAYOUT_LITERAL_ROUTES.includes(req.params.userId)) return next("route");
    next();
  }, requireSelfOrAdmin("userId"), async (req, res) => {
    try {
      res.json(await storage.getPayouts(req.params.userId));
    } catch (error) {
      res.status(500).json({ error: "Failed to get payouts" });
    }
  });

  // Record a VERIFIED sale and create the commission split. Trusted path only:
  // requires an authenticated brand or admin (reconciliation from a store export,
  // or a future signed store webhook). This is the ONLY route that mints
  // commissions — the public analytics endpoint deliberately does not.
  app.post("/api/sales", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor) return res.status(401).json({ error: "User not found" });
      if (!actor.isAdmin && actor.role !== "brand") {
        return res.status(403).json({ error: "Only a brand or admin can record verified sales" });
      }

      const { videoId, revenue, utmCode, productId } = req.body ?? {};
      const revenueNum = Number(revenue);
      if (!videoId || !Number.isFinite(revenueNum) || revenueNum <= 0) {
        return res.status(400).json({ error: "videoId and a positive revenue are required" });
      }

      const video = await storage.getVideo(videoId);
      if (!video) return res.status(404).json({ error: "Video not found" });

      let affiliateId: string | null = null;
      let campaignAffiliateId: string | null = null;
      let resolvedCommissionRate: string | null = null;
      if (utmCode) {
        const resolved = await storage.resolveUtmToAffiliate(utmCode);
        if (resolved) {
          affiliateId = resolved.affiliateId;
          campaignAffiliateId = resolved.campaignAffiliateId;
          resolvedCommissionRate = resolved.commissionRate;
        }
      }

      // Resolve effective rates: admin platform settings over env defaults, plus
      // each party's per-user override. (A per-repost publisher override on the
      // campaign affiliate still wins inside recordSaleCommissions.)
      const creatorUser = video.creatorId ? await storage.getUser(video.creatorId) : null;
      const publisherUser = affiliateId ? await storage.getUser(affiliateId) : null;
      // The brand behind the sale: the brand recording it, or the product's brand.
      let brandOwnerId: string | null = actor.role === "brand" ? actor.id : null;
      if (!brandOwnerId && productId) {
        const product = await storage.getProduct(productId).catch(() => null);
        const brand = product?.brandId ? await storage.getBrand(product.brandId).catch(() => null) : null;
        brandOwnerId = brand?.ownerId ?? null;
      }
      const { saleRates } = await import("./partners");
      const rates = await saleRates({
        settings: await storage.getPlatformSettings(),
        creator: creatorUser ?? null, publisher: publisherUser ?? null, brandOwnerId,
      });

      const result = await recordSaleCommissions(storage, revenueNum.toFixed(2), {
        videoId,
        creatorId: video.creatorId ?? null,
        affiliateId,
        campaignAffiliateId,
        resolvedCommissionRate,
        productId: productId ?? null,
      }, null, rates);

      res.json({ ok: true, split: result.split });
    } catch (error) {
      console.error("Record sale error:", error);
      res.status(500).json({ error: "Failed to record sale" });
    }
  });

  // Get embed deployments for an affiliate
  // Where a publisher has embedded videos: theirs to see, or an admin only.
  app.get("/api/embed-deployments/:affiliateId", requireSelfOrAdmin("affiliateId"), async (req, res) => {
    try {
      const deployments = await storage.getEmbedDeploymentsByAffiliate(req.params.affiliateId);
      res.json(deployments);
    } catch (error) {
      res.status(500).json({ error: "Failed to get embed deployments" });
    }
  });

  // ==================== SUBSCRIBER INTAKE ROUTES ====================
  
  // Create subscriber intake (landing page signup)
  app.post("/api/subscriber-intake", async (req, res) => {
    try {
      // No hardcoded fallback. The previous default was a real, live access code
      // committed in plaintext, so the check passed for anyone who read the source
      // even with ACCESS_CODE unset. Absent config now fails CLOSED: if the
      // platform has no code configured, no code can be accepted.
      const validAccessCode = process.env.ACCESS_CODE;
      const submittedCode = (req.body.accessCode ?? "").trim();
      if (!validAccessCode || submittedCode !== validAccessCode) {
        return res.status(403).json({ error: "Invalid access code" });
      }

      const data = insertSubscriberIntakeSchema.parse(req.body);
      
      // Check if email already exists
      const existing = await storage.getSubscriberIntakeByEmail(data.email);
      if (existing) {
        return res.status(409).json({ error: "Email already registered" });
      }
      
      const intake = await storage.createSubscriberIntake(data);
      res.status(201).json(intake);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create subscriber" });
    }
  });

  // Get all subscriber intakes. Returns the full signup list (name, email, social
  // handles, city) — admin only.
  app.get("/api/subscriber-intakes", requireAdmin, async (req, res) => {
    try {
      const intakes = await storage.getSubscriberIntakes();
      res.json(intakes);
    } catch (error) {
      res.status(500).json({ error: "Failed to get subscribers" });
    }
  });

  // ==================== UPLOAD ROUTES ====================
  
  // Get signed upload params for Cloudinary (client-side upload)
  app.post("/api/upload/url", async (req, res) => {
    try {
      // Signed Cloudinary upload params must not be mintable anonymously (storage
      // /cost abuse) — require an authenticated session.
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { fileName, fileType } = req.body;
      const isVideo = fileType?.startsWith("video/");
      const { generateSignedUploadParams } = await import("./cloudinaryService");

      const folder = isVideo ? "materialized/videos" : "materialized/images";
      const params = generateSignedUploadParams({
        folder,
        resourceType: isVideo ? "video" : "image",
      });

      res.json(params);
    } catch (error) {
      console.error("Failed to generate upload params:", error);
      res.status(500).json({ error: "Failed to get upload URL" });
    }
  });

  /**
   * Mint a Bunny video object + a TUS authorization for the browser to upload
   * straight to Bunny. Auth required for the same reason as /api/upload/url:
   * a mintable upload slot is storage cost on the client's card.
   */
  app.post("/api/upload/bunny-video", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const { bunnyConfigured, createBunnyVideo, bunnyTusAuth, bunnyStreamHost, bunnyThumbnailUrl } =
        await import("./bunnyService");
      if (!bunnyConfigured()) {
        return res.status(503).json({ error: "Video host not configured" });
      }

      // The browser checks size before uploading; the server checks because
      // the browser is not ours to trust. TUS declares length up front, and a
      // lie about it dies at Bunny — this check just fails politely first.
      const { MAX_VIDEO_UPLOAD_BYTES } = await import("../shared/uploadLimits");
      const fileSize = Number(req.body?.fileSize ?? 0);
      if (fileSize > MAX_VIDEO_UPLOAD_BYTES) {
        return res.status(413).json({ error: "Video exceeds the upload limit" });
      }

      const title = String(req.body?.title || "untitled").slice(0, 200);
      const { guid } = await createBunnyVideo(title);
      const tus = bunnyTusAuth(guid);
      res.json({
        guid,
        endpoint: tus.endpoint,
        headers: tus.headers,
        // Optimistic: the webhook rewrites this to the best rendition that
        // actually exists once transcoding finishes.
        playbackUrl: `https://${bunnyStreamHost()}/${guid}/play_720p.mp4`,
        thumbnailUrl: bunnyThumbnailUrl(guid),
      });
    } catch (error) {
      console.error("Failed to mint Bunny upload:", error);
      res.status(500).json({ error: "Failed to prepare video upload" });
    }
  });

  /**
   * Bunny transcode webhook. Token-gated (the URL is registered on the library
   * with ?token=...), and the handler re-reads the video's real state from
   * Bunny before acting — the body is treated as a hint, never a fact.
   */
  app.post("/api/webhooks/bunny", async (req, res) => {
    try {
      const expected = process.env.BUNNY_WEBHOOK_TOKEN;
      if (!expected || req.query.token !== expected) {
        return res.status(401).json({ error: "Bad token" });
      }
      const { handleBunnyTranscodeEvent } = await import("./bunnyWebhook");
      const result = await handleBunnyTranscodeEvent(storage as any, undefined, req.body ?? {});
      console.log(`[BunnyWebhook] ${result.action}`);
      res.json({ received: true });
    } catch (error) {
      console.error("Bunny webhook failed:", error);
      // 500 so Bunny retries: transcode-finished is a fact worth redelivering.
      res.status(500).json({ error: "Webhook processing failed" });
    }
  });

  // Server-side upload to Cloudinary (for smaller files / API uploads)
  app.post("/api/upload/complete", async (req, res) => {
    try {
      // This echoes a caller-supplied URL back as the canonical objectUrl, which
      // is then stored against a video. It had no auth check at all, so anyone
      // could call it. It does not mint credentials, but it should not be open.
      if (!(req.session as any)?.userId) {
        return res.status(401).json({ error: "Authentication required" });
      }
      const { cloudinaryUrl, publicId, resourceType } = req.body;

      res.json({
        objectUrl: cloudinaryUrl,
        publicId,
        resourceType,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to complete upload" });
    }
  });

  // ==================== INVENTORY INTEGRATION ROUTES ====================

  // List store connections for current user
  app.get("/api/integrations/stores", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { db } = await import("./db");
      const { storeConnections } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const connections = await db.select().from(storeConnections).where(eq(storeConnections.userId, sessionUserId));
      // Expose the exact receiver URL + whether a per-store secret is set (for the
      // self-serve UI) without ever returning the secret itself after creation.
      const enriched = connections.map((c) => {
        const { webhookSecret, accessToken, ...safe } = c as any;
        return {
          ...safe,
          hasWebhookSecret: !!webhookSecret,
          webhookUrl: (c.platform === "shopify" || c.platform === "woocommerce")
            ? receiverUrl(req, c.platform as "shopify" | "woocommerce", c.id)
            : null,
        };
      });
      res.json(enriched);
    } catch (error) {
      res.status(500).json({ error: "Failed to load store connections" });
    }
  });

  // Build the public base URL for outbound webhook registration. Same convention
  // used elsewhere in this file (APP_URL wins, then Origin, then the request host).
  const webhookBaseUrl = (req: any): string =>
    process.env.APP_URL || req.headers.origin || publicOrigin(req);

  // The exact receiver address the store should sign + POST orders to.
  const receiverUrl = (req: any, platform: "shopify" | "woocommerce", connectionId: string): string =>
    `${webhookBaseUrl(req)}/api/webhooks/${platform}/${connectionId}`;

  // The receiver address for refund deliveries (order refunded → commission clawback).
  const refundReceiverUrl = (req: any, platform: "shopify" | "woocommerce", connectionId: string): string =>
    `${receiverUrl(req, platform, connectionId)}/refund`;

  /**
   * Auto-register the orders/create webhook for a freshly-connected store.
   * Never throws — on any failure it returns a "manual" status so the connect
   * response can surface the receiver URL + secret for self-serve setup, and the
   * connect itself still succeeds. `rawSecret`/`rawToken` are the DECRYPTED values.
   */
  const registerStoreWebhook = async (
    req: any,
    connection: { id: string; platform: string; storeDomain: string | null },
    rawToken: string,
    rawSecret: string,
  ): Promise<{ status: "registered" | "manual"; url: string; secret: string; error?: string }> => {
    const platform = connection.platform as "shopify" | "woocommerce";
    const url = receiverUrl(req, platform, connection.id);
    const refundUrl = refundReceiverUrl(req, platform, connection.id);
    try {
      if (!connection.storeDomain) throw new Error("Store domain missing");
      if (platform === "shopify") {
        const { registerShopifyOrderWebhook, registerShopifyRefundWebhook } = await import("./integrations/shopifyService");
        await registerShopifyOrderWebhook(connection.storeDomain, rawToken, url);
        // Refund topic is additional best-effort — a failure here must not fail the connect
        // or downgrade the sale-webhook status, so we swallow it separately.
        try {
          await registerShopifyRefundWebhook(connection.storeDomain, rawToken, refundUrl);
        } catch (refundErr: any) {
          console.error(`${platform} refund webhook registration failed:`, refundErr?.message || refundErr);
        }
      } else {
        const { registerWooOrderWebhook, registerWooRefundWebhook } = await import("./integrations/woocommerceService");
        const [consumerKey, consumerSecret] = rawToken.split(":");
        await registerWooOrderWebhook(connection.storeDomain, consumerKey, consumerSecret, url, rawSecret);
        try {
          await registerWooRefundWebhook(connection.storeDomain, consumerKey, consumerSecret, refundUrl, rawSecret);
        } catch (refundErr: any) {
          console.error(`${platform} refund webhook registration failed:`, refundErr?.message || refundErr);
        }
      }
      return { status: "registered", url, secret: rawSecret };
    } catch (err: any) {
      console.error(`${platform} webhook registration failed:`, err?.message || err);
      return { status: "manual", url, secret: rawSecret, error: err?.message || String(err) };
    }
  };

  // Connect a Shopify store
  app.post("/api/integrations/shopify/connect", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const { storeDomain, accessToken, webhookSecret } = req.body;
      if (!storeDomain || !accessToken) {
        return res.status(400).json({ error: "Store domain and access token are required" });
      }

      const { validateShopifyCredentials } = await import("./integrations/shopifyService");
      const validation = await validateShopifyCredentials(storeDomain, accessToken);
      if (!validation.valid) {
        return res.status(400).json({ error: `Invalid Shopify credentials: ${validation.error}` });
      }

      // Shopify signs orders/create with the app's API secret key, which is NOT
      // settable per-webhook via REST. The brand supplies it here so verification
      // passes; if omitted we leave webhookSecret NULL and the receiver falls back
      // to the app-level SHOPIFY_WEBHOOK_SECRET env var.
      const rawShopifySecret = typeof webhookSecret === "string" ? webhookSecret.trim() : "";

      const { db } = await import("./db");
      const { storeConnections } = await import("@shared/schema");
      const { eq, and, isNull } = await import("drizzle-orm");
      // Retire any existing live connection for this store BEFORE inserting.
      // Without this, reconnecting minted a second connection with its own live
      // webhook receiver — the old subscription is never removed at the store —
      // so both fired on every order and, because every dedup is scoped per
      // connection, the brand was billed the 15% twice. The partial unique index
      // added in 0018 is the backstop if this is ever bypassed.
      await db.update(storeConnections)
        .set({ isActive: false, deactivatedAt: new Date() })
        .where(and(
          eq(storeConnections.userId, sessionUserId),
          eq(storeConnections.platform, "shopify"),
          eq(storeConnections.storeDomain, storeDomain),
          isNull(storeConnections.deactivatedAt),
        ));

      const [connection] = await db.insert(storeConnections).values({
        userId: sessionUserId,
        platform: "shopify",
        storeDomain,
        accessToken: encryptSecret(accessToken),
        webhookSecret: rawShopifySecret ? encryptSecret(rawShopifySecret) : null,
        isActive: true,
      }).returning();

      // Auto-register the receiver endpoint (best-effort — never fails the connect).
      const registration = await registerStoreWebhook(req, connection, accessToken, rawShopifySecret);

      res.json({ ...connection, shopName: validation.shopName, webhookRegistration: registration });
    } catch (error) {
      console.error("Shopify connect error:", error);
      res.status(500).json({ error: "Failed to connect Shopify store" });
    }
  });

  // Connect a WooCommerce store
  app.post("/api/integrations/woocommerce/connect", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const { storeUrl, consumerKey, consumerSecret } = req.body;
      if (!storeUrl || !consumerKey || !consumerSecret) {
        return res.status(400).json({ error: "Store URL, consumer key, and consumer secret are required" });
      }

      const { validateWooCommerceCredentials } = await import("./integrations/woocommerceService");
      const validation = await validateWooCommerceCredentials(storeUrl, consumerKey, consumerSecret);
      if (!validation.valid) {
        return res.status(400).json({ error: `Invalid WooCommerce credentials: ${validation.error}` });
      }

      // Woo is fully zero-touch: WE choose the secret and hand it to Woo at registration.
      // Woo then signs every delivery with it, so this is exactly what verifyStoreHmac checks.
      const rawSecret = randomBytes(32).toString("hex");

      const { db } = await import("./db");
      const { storeConnections } = await import("@shared/schema");
      const { eq, and, isNull } = await import("drizzle-orm");
      // Store combined key:secret as accessToken
      // Retire any existing live connection for this store BEFORE inserting.
      // Without this, reconnecting minted a second connection with its own live
      // webhook receiver — the old subscription is never removed at the store —
      // so both fired on every order and, because every dedup is scoped per
      // connection, the brand was billed the 15% twice. The partial unique index
      // added in 0018 is the backstop if this is ever bypassed.
      await db.update(storeConnections)
        .set({ isActive: false, deactivatedAt: new Date() })
        .where(and(
          eq(storeConnections.userId, sessionUserId),
          eq(storeConnections.platform, "woocommerce"),
          eq(storeConnections.storeDomain, storeUrl),
          isNull(storeConnections.deactivatedAt),
        ));

      const [connection] = await db.insert(storeConnections).values({
        userId: sessionUserId,
        platform: "woocommerce",
        storeDomain: storeUrl,
        accessToken: encryptSecret(`${consumerKey}:${consumerSecret}`),
        webhookSecret: encryptSecret(rawSecret),
        isActive: true,
      }).returning();

      // Auto-register the receiver endpoint (best-effort — never fails the connect).
      const registration = await registerStoreWebhook(
        req, connection, `${consumerKey}:${consumerSecret}`, rawSecret,
      );

      res.json({ ...connection, storeName: validation.storeName, webhookRegistration: registration });
    } catch (error) {
      console.error("WooCommerce connect error:", error);
      res.status(500).json({ error: "Failed to connect WooCommerce store" });
    }
  });

  // Sync products from a connected store
  app.post("/api/integrations/stores/:id/sync", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const { db } = await import("./db");
      const { storeConnections, products } = await import("@shared/schema");
      const { eq, and } = await import("drizzle-orm");

      const [connection] = await db.select().from(storeConnections)
        .where(and(eq(storeConnections.id, req.params.id), eq(storeConnections.userId, sessionUserId)));

      if (!connection) return res.status(404).json({ error: "Store connection not found" });
      if (!connection.accessToken || !connection.storeDomain) {
        return res.status(400).json({ error: "Store credentials incomplete" });
      }
      const storeToken = decryptSecret(connection.accessToken);

      // Get user's brand
      const userBrands = await storage.getBrands();
      const userBrand = userBrands.find(b => b.ownerId === sessionUserId);
      if (!userBrand) return res.status(400).json({ error: "You need a brand profile to import products" });

      let importedProducts: any[] = [];

      if (connection.platform === "shopify") {
        const { fetchShopifyProducts, mapShopifyToLocalProducts } = await import("./integrations/shopifyService");
        const shopifyProducts = await fetchShopifyProducts(connection.storeDomain, storeToken);
        importedProducts = mapShopifyToLocalProducts(shopifyProducts, userBrand.id, connection.storeDomain);
      } else if (connection.platform === "woocommerce") {
        const { fetchWooCommerceProducts, mapWooToLocalProducts } = await import("./integrations/woocommerceService");
        const [consumerKey, consumerSecret] = storeToken.split(":");
        const wooProducts = await fetchWooCommerceProducts(connection.storeDomain, consumerKey, consumerSecret);
        importedProducts = mapWooToLocalProducts(wooProducts, userBrand.id);
      }

      // Upsert products: skip any whose SKU (or name, when no SKU) already exists
      // for this brand, so re-syncing doesn't create duplicates.
      const existingProducts = await storage.getProducts(userBrand.id);
      const seenKeys = new Set(
        existingProducts.map(p => (p.sku || p.name || "").toLowerCase()).filter(Boolean),
      );
      let created = 0;
      let skipped = 0;
      for (const product of importedProducts) {
        const key = (product.sku || product.name || "").toLowerCase();
        if (key && seenKeys.has(key)) { skipped++; continue; }
        await storage.createProduct(product as any);
        if (key) seenKeys.add(key);
        created++;
      }

      // Update connection metadata
      await db.update(storeConnections).set({
        lastSyncAt: new Date(),
        productCount: existingProducts.length + created,
      }).where(eq(storeConnections.id, connection.id));

      res.json({ synced: created, skipped, total: importedProducts.length });
    } catch (error) {
      console.error("Store sync error:", error);
      res.status(500).json({ error: "Failed to sync products" });
    }
  });

  // Re-register the orders/create webhook for an existing connection (self-serve
  // "reconnect webhook" affordance). Idempotent: reuses the stored per-store secret
  // when present, otherwise provisions one (Woo) and persists it encrypted.
  app.post("/api/integrations/stores/:id/register-webhook", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const { db } = await import("./db");
      const { storeConnections } = await import("@shared/schema");
      const { eq, and } = await import("drizzle-orm");
      const [connection] = await db.select().from(storeConnections)
        .where(and(eq(storeConnections.id, req.params.id), eq(storeConnections.userId, sessionUserId)));
      if (!connection) return res.status(404).json({ error: "Store connection not found" });
      if (connection.platform !== "shopify" && connection.platform !== "woocommerce") {
        return res.status(400).json({ error: "Webhooks are only supported for Shopify and WooCommerce" });
      }
      if (!connection.accessToken || !connection.storeDomain) {
        return res.status(400).json({ error: "Store credentials incomplete" });
      }

      const rawToken = decryptSecret(connection.accessToken);
      // Reuse the stored secret if we have one; for Woo without one, provision now.
      let rawSecret = connection.webhookSecret ? decryptSecret(connection.webhookSecret) : "";
      if (!rawSecret && connection.platform === "woocommerce") {
        rawSecret = randomBytes(32).toString("hex");
        await db.update(storeConnections)
          .set({ webhookSecret: encryptSecret(rawSecret) })
          .where(eq(storeConnections.id, connection.id));
      }

      const registration = await registerStoreWebhook(req, connection, rawToken, rawSecret);
      res.json(registration);
    } catch (error) {
      console.error("Webhook re-register error:", error);
      res.status(500).json({ error: "Failed to register webhook" });
    }
  });

  // "Test webhook" affordance — sign a synthetic minimal order with the connection's
  // stored secret and POST it to the connection's own receiver URL, so the brand can
  // confirm the exact verify path end-to-end without waiting for a real sale.
  app.post("/api/integrations/stores/:id/webhook-test", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const { db } = await import("./db");
      const { storeConnections } = await import("@shared/schema");
      const { eq, and } = await import("drizzle-orm");
      const [connection] = await db.select().from(storeConnections)
        .where(and(eq(storeConnections.id, req.params.id), eq(storeConnections.userId, sessionUserId)));
      if (!connection) return res.status(404).json({ error: "Store connection not found" });
      if (connection.platform !== "shopify" && connection.platform !== "woocommerce") {
        return res.status(400).json({ error: "Webhooks are only supported for Shopify and WooCommerce" });
      }

      const platform = connection.platform as "shopify" | "woocommerce";
      const secret = connection.webhookSecret
        ? decryptSecret(connection.webhookSecret)
        : (platform === "shopify" ? process.env.SHOPIFY_WEBHOOK_SECRET : process.env.WC_WEBHOOK_SECRET);
      if (!secret) {
        return res.status(400).json({ error: "No webhook secret configured for this connection" });
      }

      // A minimal, unattributed order body — the receiver will verify the signature and
      // ack it as `unattributed` (no fake commission is created).
      const { computeHmac } = await import("./storeWebhooks");
      const orderId = `test-${Date.now()}`;
      const bodyObj = platform === "shopify"
        ? { id: orderId, total_price: "0.00" }
        : { id: orderId, total: "0.00" };
      const rawBody = JSON.stringify(bodyObj);
      const signature = computeHmac(rawBody, secret);
      const hmacHeader = platform === "shopify" ? "X-Shopify-Hmac-Sha256" : "X-WC-Webhook-Signature";
      const url = receiverUrl(req, platform, connection.id);

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", [hmacHeader]: signature },
        body: rawBody,
      });
      const receiverBody = await response.json().catch(() => ({}));
      res.json({ url, status: response.status, ok: response.ok, receiver: receiverBody });
    } catch (error) {
      console.error("Webhook test error:", error);
      res.status(500).json({ error: "Failed to run webhook test" });
    }
  });

  // Signed store order webhook — the automated verified-sales path. The store signs
  // the order with HMAC over the raw body; we verify it, then record the commission
  // split via the same trusted helper as /api/sales (idempotent per order id).
  const handleStoreOrderWebhook = async (
    req: any,
    res: any,
    platform: "shopify" | "woocommerce",
    hmacHeader: string,
    extract: (order: any) => OrderAttribution,
  ) => {
    try {
      const { db } = await import("./db");
      const { storeConnections } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const [connection] = await db.select().from(storeConnections).where(eq(storeConnections.id, req.params.connectionId));
      if (!connection || connection.platform !== platform) {
        return res.status(404).json({ error: "Store connection not found" });
      }

      // The per-store secret is stored ENCRYPTED (see the connect handlers) — decrypt
      // it before comparing. decryptSecret() returns legacy plaintext unchanged, so
      // any pre-existing plaintext rows keep working. Falls back to the app-level env
      // secret when no per-store secret is set (e.g. Shopify without a supplied secret).
      const secret = connection.webhookSecret
        ? decryptSecret(connection.webhookSecret)
        : (platform === "shopify" ? process.env.SHOPIFY_WEBHOOK_SECRET : process.env.WC_WEBHOOK_SECRET);
      if (!verifyStoreHmac(req.rawBody, req.get(hmacHeader) || undefined, secret || undefined)) {
        return res.status(401).json({ error: "Invalid signature" });
      }

      const attribution = extract(req.body);
      if (!attribution.externalOrderId) return res.status(400).json({ error: "Missing order id" });

      // Idempotency — stores retry webhooks. Scoped to this store connection, since order
      // ids collide across stores.
      if (await storage.hasCommissionForExternalOrder(attribution.externalOrderId, connection.id)) {
        return res.json({ ok: true, deduped: true });
      }

      /**
       * Record the accrual and ack, for an order that earns the platform nothing.
       *
       * These used to `return res.json({ ok: true, unattributed: true })` and
       * write nothing at all, which erased the difference between "not our sale"
       * and "our link drove this sale but the trail broke". The second is lost
       * revenue and is now findable. See server/feeAccruals.ts.
       */
      const ackUnattributed = async (state: "no_ref" | "ref_unresolved" | "video_missing") => {
        await recordFeeAccrual(storage, {
          storeConnectionId: connection.id,
          brandUserId: connection.userId,
          externalOrderId: attribution.externalOrderId!,
          videoId: null,
          currency: getPlatformCurrency(),
          saleAmount: attribution.amount,
          attributionState: state,
        });
        return res.json({ ok: true, unattributed: true, reason: state });
      };

      // Resolve the attribution ref to an affiliate/video; unattributed orders are acked, not paid.
      if (!attribution.ref) return await ackUnattributed("no_ref");
      const resolved = await storage.resolveUtmToAffiliate(attribution.ref);
      if (!resolved) return await ackUnattributed("ref_unresolved");
      const video = await storage.getVideo(resolved.videoId);
      if (!video) return await ackUnattributed("video_missing");

      const creatorUser = video.creatorId ? await storage.getUser(video.creatorId) : null;
      const publisherUser = resolved.affiliateId ? await storage.getUser(resolved.affiliateId) : null;
      // Partners too (server/partners.ts): the store belongs to the brand.
      const { saleRates } = await import("./partners");
      const rates = await saleRates({
        settings: await storage.getPlatformSettings(),
        creator: creatorUser ?? null, publisher: publisherUser ?? null, brandOwnerId: connection.userId ?? null,
      });

      const result = await recordSaleCommissions(storage, attribution.amount, {
        videoId: resolved.videoId,
        creatorId: video.creatorId ?? null,
        affiliateId: resolved.affiliateId,
        campaignAffiliateId: resolved.campaignAffiliateId,
        resolvedCommissionRate: resolved.commissionRate,
        externalOrderId: attribution.externalOrderId,
        storeConnectionId: connection.id,
      }, null, rates);

      /**
       * Persist what the brand owes. The split was previously computed, echoed
       * in this response, and discarded — there was no row anywhere to invoice
       * from. This is an accounts-receivable entry, NOT a payment: Materialized
       * is not in the payment path for a sale on the brand's own store, so
       * nothing here collects money. See server/feeAccruals.ts.
       */
      const accrual = await recordFeeAccrual(storage, {
        storeConnectionId: connection.id,
        brandUserId: connection.userId,
        externalOrderId: attribution.externalOrderId,
        videoId: resolved.videoId,
        currency: getPlatformCurrency(),
        saleAmount: attribution.amount,
        attributionState: "attributed",
        split: result.split,
      });

      res.json({ ok: true, split: result.split, feeAccrued: accrual.feeCents });
    } catch (error) {
      console.error(`${platform} webhook error:`, error);
      res.status(500).json({ error: "Webhook processing failed" });
    }
  };

  app.post("/api/webhooks/shopify/:connectionId", (req, res) =>
    handleStoreOrderWebhook(req, res, "shopify", "X-Shopify-Hmac-Sha256", extractShopifyAttribution));

  app.post("/api/webhooks/woocommerce/:connectionId", (req, res) =>
    handleStoreOrderWebhook(req, res, "woocommerce", "X-WC-Webhook-Signature", extractWooAttribution));

  // Signed store REFUND webhook — the automated commission-clawback path. When a store
  // reports an order was refunded (Shopify `orders/refunded`, Woo `order.refunded`), we
  // verify the same HMAC as the order webhook, then reverse the commission rows recorded
  // for that order id so the affiliate's earnings ledger stops counting them and the
  // payout engine (which pays only "approved" rows) skips them. Idempotent: a retried
  // refund delivery, or a refund for an order we never attributed, is acked as a no-op.
  const handleStoreRefundWebhook = async (
    req: any,
    res: any,
    platform: "shopify" | "woocommerce",
    hmacHeader: string,
    extract: (order: any) => OrderAttribution,
  ) => {
    try {
      const { db } = await import("./db");
      const { storeConnections } = await import("@shared/schema");
      const { eq } = await import("drizzle-orm");
      const [connection] = await db.select().from(storeConnections).where(eq(storeConnections.id, req.params.connectionId));
      if (!connection || connection.platform !== platform) {
        return res.status(404).json({ error: "Store connection not found" });
      }

      // Same per-store secret + verification as the order webhook (see handleStoreOrderWebhook).
      const secret = connection.webhookSecret
        ? decryptSecret(connection.webhookSecret)
        : (platform === "shopify" ? process.env.SHOPIFY_WEBHOOK_SECRET : process.env.WC_WEBHOOK_SECRET);
      if (!verifyStoreHmac(req.rawBody, req.get(hmacHeader) || undefined, secret || undefined)) {
        return res.status(401).json({ error: "Invalid signature" });
      }

      // Both refund payloads are full order objects, so the same extractor yields the
      // order id we stored on the sale. We only need externalOrderId here (ref/amount
      // are irrelevant to a clawback).
      const attribution = extract(req.body);
      if (!attribution.externalOrderId) return res.status(400).json({ error: "Missing order id" });

      const result = await clawbackSaleCommissions(storage, attribution.externalOrderId, connection.id);

      // Void the fee accrual too, or the brand gets invoiced for a refunded sale.
      // `wasInvoiced` means the bill already went out and a credit is owed — said
      // out loud rather than left to be discovered on a statement.
      const voided = await voidFeeAccrual(storage, connection.id, attribution.externalOrderId);
      if (voided.wasInvoiced) {
        console.warn(
          `[FeeAccrual] Order ${attribution.externalOrderId} (store ${connection.id}) was refunded ` +
          `AFTER its marketplace fee was invoiced. Brand ${connection.userId} is owed a credit.`,
        );
      }

      res.json({
        ok: true,
        reversed: result.reversed,
        alreadyReversed: result.alreadyReversed,
        feeVoided: voided.voided,
        creditOwed: voided.wasInvoiced,
      });
    } catch (error) {
      console.error(`${platform} refund webhook error:`, error);
      res.status(500).json({ error: "Refund webhook processing failed" });
    }
  };

  app.post("/api/webhooks/shopify/:connectionId/refund", (req, res) =>
    handleStoreRefundWebhook(req, res, "shopify", "X-Shopify-Hmac-Sha256", extractShopifyAttribution));

  app.post("/api/webhooks/woocommerce/:connectionId/refund", (req, res) =>
    handleStoreRefundWebhook(req, res, "woocommerce", "X-WC-Webhook-Signature", extractWooAttribution));

  // Delete a store connection
  app.delete("/api/integrations/stores/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const { db } = await import("./db");
      const { storeConnections } = await import("@shared/schema");
      const { eq, and } = await import("drizzle-orm");

      await db.delete(storeConnections)
        .where(and(eq(storeConnections.id, req.params.id), eq(storeConnections.userId, sessionUserId)));

      res.json({ deleted: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete store connection" });
    }
  });

  // ==================== BRAND DASHBOARD ROUTES ====================

  // Month-to-date numbers for the brand dashboard's "This month" panel,
  // scoped to this brand's products and read from real orders. See
  // server/dashboardStats.ts for why the previous version was wrong.
  app.get("/api/brands/stats", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { brandMonthStats } = await import("./dashboardStats");
      res.json(await brandMonthStats(sessionUserId));
    } catch (error) {
      console.error("Brand stats error:", error);
      res.status(500).json({ error: "Failed to get brand stats" });
    }
  });

  // Invite creator (brand to creator invitation)
  /**
   * The free pass a brand's invitation promises: one single-use creator code,
   * ending when the inviting brand's own offer ends. Shared by the single and
   * the CSV invite, because the CSV path used to send the same promise with a
   * bare /register link and no code at all.
   */
  async function mintInvitePass(a: { brandId: string; brandName: string; creatorEmail: string; invitedBy: string | null }): Promise<string> {
    const ownVoucher = a.invitedBy ? await storage.getRedeemedVoucherForUser(a.invitedBy) : null;
    const [code] = await mintCodes(1, async (c) => !!(await storage.getVoucherByCode(c)));
    await storage.createVoucher(inviteVoucherFields({
      code,
      brandId: a.brandId,
      brandName: a.brandName,
      creatorEmail: a.creatorEmail,
      invitedByUserId: a.invitedBy,
      offerEnd: ownVoucher?.expiresAt ?? null,
      now: new Date(),
    }) as any);
    return code;
  }

  function inviteAcceptUrl(req: Request, code: string | null): string {
    return code
      ? `${publicOrigin(req)}/register?code=${encodeURIComponent(code)}&role=creator`
      : `${publicOrigin(req)}/register`;
  }

  // ==================== PROGRAM INVITES ====================
  // A producer (or any account an admin switches on) invites its designers
  // and influencers from the app: one message, mail-merged, each person with
  // their own single-use code. Rules in server/programInvites.ts.

  /** One send at a time per account, so two clicks can't overrun the allowance. */
  const programSendLocks = new Map<string, Promise<unknown>>();
  function withProgramLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = programSendLocks.get(userId) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    programSendLocks.set(userId, next);
    next.finally(() => { if (programSendLocks.get(userId) === next) programSendLocks.delete(userId); }).catch(() => {});
    return next;
  }

  async function programContext(userId: string) {
    const { getSender, getVoucherById, countSent } = await import("./programSenders");
    const { templateProblem, offerLine, SEAT_TYPES, SEAT_WORD } = await import("./programInvites");
    const sender = await getSender(userId);
    if (!sender) return null;
    const user = await storage.getUser(userId);
    const seats = {} as Record<"brand" | "creator" | "publisher", { limit: number; sent: number; remaining: number; offer: string | null; problem: string | null; template: any }>;
    for (const type of SEAT_TYPES) {
      const template = await getVoucherById(
        type === "brand" ? sender.brandTemplateVoucherId : type === "creator" ? sender.creatorTemplateVoucherId : sender.publisherTemplateVoucherId);
      const limit = type === "brand" ? sender.brandLimit : type === "creator" ? sender.creatorLimit : (sender.publisherLimit ?? 0);
      const sent = await countSent(userId, type);
      const problem = limit <= 0 ? `Invites for ${SEAT_WORD[type]}s aren't switched on` : templateProblem(template, type);
      seats[type] = { limit, sent, remaining: Math.max(0, limit - sent), offer: template && !problem ? offerLine(template, type) : null, problem, template };
    }
    return { sender, user, seats, senderName: user?.displayName || user?.username || user?.email || "Your host" };
  }

  const programSignupUrl = (req: Request, code: string, type: "brand" | "creator" | "publisher") =>
    `${publicOrigin(req)}/register?code=${encodeURIComponent(code)}&role=${type === "publisher" ? "affiliate" : type}`;

  app.get("/api/program/me", async (req, res) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const ctx = await programContext(userId);
    if (!ctx) return res.json({ enabled: false });
    const { DEFAULT_MESSAGE, DEFAULT_SUBJECT, MAX_RECIPIENTS } = await import("./programInvites");
    const seat = (t: "brand" | "creator" | "publisher") => {
      const { template, ...rest } = ctx.seats[t];
      return rest;
    };
    res.json({
      enabled: true, programName: ctx.sender.programName, senderName: ctx.senderName,
      // Has a partner commission deal, so the Partner sales page applies.
      partner: ctx.sender.commissionPct != null,
      partnerPct: ctx.sender.commissionPct != null ? Number(ctx.sender.commissionPct) : null,
      seats: { brand: seat("brand"), creator: seat("creator"), publisher: seat("publisher") },
      defaultSubject: DEFAULT_SUBJECT, defaultMessage: DEFAULT_MESSAGE, maxRecipients: MAX_RECIPIENTS,
      emailReady: isEmailConfigured(),
    });
  });

  /** Exactly the email one person would get, with a sample code. */
  app.post("/api/program/preview", async (req, res) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const ctx = await programContext(userId);
    if (!ctx) return res.status(403).json({ error: "Program invites aren't switched on for this account" });
    const { checkRecipient, mergeFields, MAX_MESSAGE, MAX_SUBJECT, DEFAULT_SUBJECT } = await import("./programInvites");
    const { programInviteHtml } = await import("./emailService");
    const check = checkRecipient(req.body?.recipient ?? { name: "Alex Rivera", email: "alex@example.com", type: "designer" });
    const r = check.ok ? check.recipient : { name: "Alex Rivera", email: "alex@example.com", type: "brand" as const };
    const seat = ctx.seats[r.type];
    const message = mergeFields(String(req.body?.message ?? "").slice(0, MAX_MESSAGE), r);
    const subject = mergeFields(String(req.body?.subject || DEFAULT_SUBJECT).slice(0, MAX_SUBJECT), r).replace(/\{\s*sender\s*\}/gi, ctx.senderName);
    res.json({
      subject,
      html: programInviteHtml({
        message, senderName: ctx.senderName, programName: ctx.sender.programName,
        offer: seat.offer ?? "Free access to MTRLZD.", code: "SAMPLE-CODE", signupUrl: programSignupUrl(req, "SAMPLE-CODE", r.type),
      }),
    });
  });

  app.post("/api/program/invites", async (req, res) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    try {
      const out = await withProgramLock(userId, async () => {
        const ctx = await programContext(userId);
        if (!ctx) return { status: 403, body: { error: "Program invites aren't switched on for this account" } };
        if (!isEmailConfigured()) return { status: 503, body: { error: "Email sending isn't set up on the server yet" } };
        const P = await import("./programInvites");
        const S = await import("./programSenders");
        const { sendProgramInvites } = await import("./emailService");

        const message = String(req.body?.message ?? "").trim();
        const subjectTpl = String(req.body?.subject || P.DEFAULT_SUBJECT).trim();
        if (!message) return { status: 400, body: { error: "Write a message first" } };
        if (message.length > P.MAX_MESSAGE) return { status: 400, body: { error: `Keep the message under ${P.MAX_MESSAGE} characters` } };
        if (subjectTpl.length > P.MAX_SUBJECT) return { status: 400, body: { error: `Keep the subject under ${P.MAX_SUBJECT} characters` } };
        const list = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
        if (list.length === 0) return { status: 400, body: { error: "Add at least one person" } };
        if (list.length > P.MAX_RECIPIENTS) return { status: 400, body: { error: `Up to ${P.MAX_RECIPIENTS} people per send` } };

        const already = await S.invitedEmails(userId);
        const seen = new Set<string>();
        const left = {
          brand: ctx.seats.brand.problem ? 0 : ctx.seats.brand.remaining,
          creator: ctx.seats.creator.problem ? 0 : ctx.seats.creator.remaining,
          publisher: ctx.seats.publisher.problem ? 0 : ctx.seats.publisher.remaining,
        };
        const results: { email: string; name?: string; type?: string; status: "sent" | "skipped" | "failed"; reason?: string }[] = [];
        const toSend: { idx: number; voucherId: string; email: any }[] = [];

        for (const raw of list) {
          const c = P.checkRecipient(raw);
          if (!c.ok) { results.push({ email: c.email, status: "skipped", reason: c.error }); continue; }
          const r = c.recipient;
          const base = { email: r.email, name: r.name, type: r.type };
          if (seen.has(r.email)) { results.push({ ...base, status: "skipped", reason: "Listed twice" }); continue; }
          seen.add(r.email);
          if (already.has(r.email)) { results.push({ ...base, status: "skipped", reason: "Already invited" }); continue; }
          const seat = ctx.seats[r.type];
          if (seat.problem) { results.push({ ...base, status: "skipped", reason: seat.problem }); continue; }
          if (left[r.type] <= 0) { results.push({ ...base, status: "skipped", reason: `No ${P.SEAT_WORD[r.type]} invites left` }); continue; }
          left[r.type]--;
          const [code] = await mintCodes(1, async (x) => !!(await storage.getVoucherByCode(x)));
          const voucher = await storage.createVoucher(P.inviteVoucherFromTemplate({
            code, template: seat.template, type: r.type, recipient: r,
            sender: { id: userId, name: ctx.senderName }, programName: ctx.sender.programName,
          }) as any);
          const merged = P.mergeFields(message, r);
          results.push({ ...base, status: "sent" });
          toSend.push({
            idx: results.length - 1, voucherId: voucher.id,
            email: {
              to: r.email,
              subject: P.mergeFields(subjectTpl, r).replace(/\{\s*sender\s*\}/gi, ctx.senderName).slice(0, P.MAX_SUBJECT),
              message: merged, senderName: ctx.senderName, programName: ctx.sender.programName,
              offer: seat.offer ?? "Free access to MTRLZD.", code, signupUrl: programSignupUrl(req, code, r.type),
              replyTo: ctx.user?.email ?? null,
            },
          });
        }

        if (toSend.length) {
          const { failed } = await sendProgramInvites(toSend.map((t) => t.email));
          if (failed.size) {
            await S.releaseUnsent(toSend.filter((_, i) => failed.has(i)).map((t) => t.voucherId));
            toSend.forEach((t, i) => { if (failed.has(i)) results[t.idx] = { ...results[t.idx], status: "failed", reason: "The email didn't send. Try again." }; });
          }
        }
        const after = await programContext(userId);
        return {
          status: 200,
          body: {
            sent: results.filter((r) => r.status === "sent").length,
            results,
            remaining: { brand: after?.seats.brand.remaining ?? 0, creator: after?.seats.creator.remaining ?? 0, publisher: after?.seats.publisher.remaining ?? 0 },
          },
        };
      });
      res.status(out.status).json(out.body);
    } catch (err) {
      console.error("[ProgramInvites] send failed:", err);
      res.status(500).json({ error: "Couldn't send the invites" });
    }
  });

  /** A partner's sales and referrals (server/partnerSales.ts). Their own rows only. */
  app.get("/api/program/sales", async (req, res) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    try {
      const { getSender } = await import("./programSenders");
      if (!(await getSender(userId))) return res.status(403).json({ error: "This page is for MTRLZD partners" });
      const { partnerSalesReport } = await import("./partnerSales");
      const { resolveFeeConfig } = await import("./feeConfig");
      const fee = resolveFeeConfig(await storage.getPlatformSettings()).marketplaceFeePct;
      res.json(await partnerSalesReport(userId, fee));
    } catch (err) {
      console.error("[PartnerSales] load failed:", err);
      res.status(500).json({ error: "Couldn't load your sales" });
    }
  });

  /** A partner's promotions and their campaign stats. Their own promotions only. */
  app.get("/api/program/promotions", async (req, res) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    try {
      const { getSender } = await import("./programSenders");
      if (!(await getSender(userId))) return res.json([]);
      const { promotionsForPartner } = await import("./partnerPromotions");
      res.json(await promotionsForPartner(userId));
    } catch (err) {
      console.error("[PartnerPromotions] load failed:", err);
      res.status(500).json({ error: "Couldn't load your promotions" });
    }
  });

  // Admin: every partner promotion with its stats, and the names to pick from.
  app.get("/api/admin/promotions", requireAdmin, async (_req, res) => {
    try {
      const { allPromotions, promotionChoices } = await import("./partnerPromotions");
      const [promotions, choices] = await Promise.all([allPromotions(), promotionChoices()]);
      res.json({ promotions, choices });
    } catch (err) {
      console.error("[PartnerPromotions] admin list failed:", err);
      res.status(500).json({ error: "Couldn't load the promotions" });
    }
  });

  app.post("/api/admin/promotions", requireAdmin, async (req, res) => {
    const { promotionInputSchema } = await import("@shared/partnerPromotions");
    const parsed = promotionInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Check the details" });
    try {
      const { createPromotion } = await import("./partnerPromotions");
      res.json({ id: await createPromotion(parsed.data, (req.session as any)?.userId ?? "admin") });
    } catch (err) {
      console.error("[PartnerPromotions] create failed:", err);
      res.status(500).json({ error: "Couldn't save the promotion" });
    }
  });

  app.patch("/api/admin/promotions/:id", requireAdmin, async (req, res) => {
    const { promotionInputSchema } = await import("@shared/partnerPromotions");
    const parsed = promotionInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Check the details" });
    try {
      const { updatePromotion } = await import("./partnerPromotions");
      if (!(await updatePromotion(String(req.params.id), parsed.data))) return res.status(404).json({ error: "No such promotion" });
      res.json({ ok: true });
    } catch (err) {
      console.error("[PartnerPromotions] update failed:", err);
      res.status(500).json({ error: "Couldn't save the promotion" });
    }
  });

  app.get("/api/program/invites", async (req, res) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const { getSender, listSent } = await import("./programSenders");
    if (!(await getSender(userId))) return res.json([]);
    res.json(await listSent(userId));
  });

  // Paris Creator Week: claim two Creator Passes (server/parisCampaign.ts).
  (await import("./parisCampaign")).registerParisCampaignRoutes(app);
  // Creator Film Awards: entries and brand enquiries from the public page (server/filmAwards.ts).
  (await import("./filmAwards")).registerFilmAwardRoutes(app);

  // A page view from the app's own tracker (see server/activity.ts). Always 204:
  // the browser does nothing with the answer, and a bad beacon is not an error
  // worth showing anyone.
  app.post("/api/activity", async (req, res) => {
    res.status(204).end();
    const { cleanPageView } = await import("./activityRules");
    const view = cleanPageView(req.body ?? {});
    if (!view) return;
    const { recordPageView } = await import("./activity");
    const userId = (req.session as any)?.userId ?? null;
    recordPageView(view, userId).catch((e) => console.error("[Activity] page view:", e?.message));
  });

  // Admin: one person's one-pager (stats, 30-day charts, videos, pages, emails).
  app.get("/api/admin/activity/people/:id", requireAdmin, async (req, res) => {
    const { personReport } = await import("./activity");
    const r = await personReport(req.params.id);
    if (!r) return res.status(404).json({ error: "No such person." });
    res.json(r);
  });

  // Admin: who claimed Paris Creator Week passes, and which passes were used.
  app.get("/api/admin/paris-creator-week", requireAdmin, async (_req, res) => {
    try {
      const { parisClaimsReport } = await import("./parisCampaign");
      res.json(await parisClaimsReport());
    } catch (err) {
      console.error("[Paris] claims list failed:", err);
      res.status(500).json({ error: "Couldn't load the Paris Creator Week list" });
    }
  });

  // Admin: videos ranked by engagement, each with its creator's source.
  app.get("/api/admin/activity/engagement", requireAdmin, async (req, res) => {
    const { engagementReport } = await import("./activity");
    const d = req.query.days === "competition" ? "competition" : Number(req.query.days);
    res.json(await engagementReport(d === "competition" || d === 7 || d === 30 || d === 90 ? d : null));
  });

  // Admin: who comes in, where they land and leave, and what the codes did.
  app.get("/api/admin/activity", requireAdmin, async (req, res) => {
    const { windowDays } = await import("./activityRules");
    const { activityReport } = await import("./activity");
    res.json(await activityReport(windowDays(req.query.days)));
  });

  // Admin: email the Monday and Thursday snapshot now, to the admin who asked
  // only, covering the time since the last scheduled one.
  // Creator Toolkit content and its report (Admin > Homepage).
  app.get("/api/admin/toolkit", requireAdmin, async (req: any, res) => {
    try {
      const { getToolkit, toolkitReport } = await import("./creatorToolkit");
      const { monthKey } = await import("@shared/creatorToolkit");
      const month = typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : monthKey(new Date());
      res.json({ content: await getToolkit(), report: await toolkitReport(month) });
    } catch (error) {
      console.error("Admin toolkit error:", error);
      res.status(500).json({ error: "Failed to load the toolkit" });
    }
  });

  app.put("/api/admin/toolkit", requireAdmin, async (req: any, res) => {
    try {
      const { toolkitSchema } = await import("@shared/creatorToolkit");
      const parsed = toolkitSchema.safeParse(req.body);
      if (!parsed.success) {
        const i = parsed.error.issues[0];
        return res.status(400).json({ error: `${i?.path.join(" ") || "Content"}: ${i?.message ?? "invalid"}` });
      }
      const { saveToolkit } = await import("./creatorToolkit");
      await saveToolkit(parsed.data, req.user.id);
      res.json(parsed.data);
    } catch (error) {
      console.error("Admin toolkit save error:", error);
      res.status(500).json({ error: "Could not save" });
    }
  });

  // Brand Toolkit content and its clicks (Admin > Homepage).
  app.get("/api/admin/brand-toolkit", requireAdmin, async (_req: any, res) => {
    try {
      const { getBrandToolkit, brandToolkitClicks } = await import("./brandToolkit");
      res.json({ content: await getBrandToolkit(), clicks: await brandToolkitClicks() });
    } catch (error) {
      console.error("Admin brand toolkit error:", error);
      res.status(500).json({ error: "Failed to load the toolkit" });
    }
  });

  app.put("/api/admin/brand-toolkit", requireAdmin, async (req: any, res) => {
    try {
      const { brandToolkitSchema } = await import("@shared/brandToolkit");
      const parsed = brandToolkitSchema.safeParse(req.body);
      if (!parsed.success) {
        const i = parsed.error.issues[0];
        return res.status(400).json({ error: `${i?.path.join(" ") || "Content"}: ${i?.message ?? "invalid"}` });
      }
      const { saveBrandToolkit } = await import("./brandToolkit");
      await saveBrandToolkit(parsed.data, req.user.id);
      res.json(parsed.data);
    } catch (error) {
      console.error("Admin brand toolkit save error:", error);
      res.status(500).json({ error: "Could not save" });
    }
  });

  const snapshotAsked = new Map<string, number>();
  app.post("/api/admin/snapshot-report/send", requireAdmin, async (req: any, res) => {
    const me = req.user;
    if (!me?.email) return res.status(400).json({ error: "Your account has no email address." });
    const last = snapshotAsked.get(me.id) ?? 0;
    if (Date.now() - last < 60_000) return res.status(429).json({ error: "One a minute. Check your inbox for the last one." });
    snapshotAsked.set(me.id, Date.now());
    const { runSnapshotReport } = await import("./snapshotReport");
    const { sendSnapshotEmail } = await import("./emailService");
    const { db } = await import("./db");
    const r = await runSnapshotReport({
      exec: (q) => db.execute(q) as any,
      send: sendSnapshotEmail,
      force: true,
      recipients: [me.email],
      appUrl: process.env.APP_URL || "https://www.mtrlzd.com",
    });
    if (r.status !== "success") {
      console.error("[snapshot-report] send now failed:", r.detail);
      return res.status(502).json({ error: "The snapshot could not be sent. Try again in a minute." });
    }
    res.json({ ok: true, to: me.email });
  });

  // ── Email journeys (server/journeys.ts) ──────────────────────────────────
  app.get("/api/admin/journeys", requireAdmin, async (_req, res) => {
    const { journeysOverview } = await import("./journeyStore");
    res.json(await journeysOverview());
  });

  app.put("/api/admin/journeys/:segment", requireAdmin, async (req, res) => {
    const { setJourneyEnabled } = await import("./journeyStore");
    const ok = await setJourneyEnabled(req.params.segment, req.body?.enabled === true);
    if (!ok) return res.status(404).json({ error: "No such journey." });
    res.json({ ok: true });
  });

  // Put a segmented list (CSV of emails) into a journey; accounts only.
  app.post("/api/admin/journeys/:segment/import", requireAdmin, async (req, res) => {
    const emails = Array.isArray(req.body?.emails) ? req.body.emails.filter((e: unknown) => typeof e === "string").slice(0, 5000) : [];
    const { importJourneyList } = await import("./journeyStore");
    const r = await importJourneyList(req.params.segment, emails);
    if ("error" in r) return res.status(400).json({ error: r.error });
    res.json(r);
  });

  // One person into a journey by hand, or out of all of them (segment null).
  app.put("/api/admin/users/:id/journey", requireAdmin, async (req, res) => {
    const segment = typeof req.body?.segment === "string" && req.body.segment ? req.body.segment : null;
    const { setPersonJourney } = await import("./journeyStore");
    const r = await setPersonJourney(req.params.id, segment);
    if (r === "no_user") return res.status(404).json({ error: "No such person." });
    if (r === "no_journey") return res.status(400).json({ error: "No such journey." });
    res.json({ ok: true });
  });

  // Who a journey's emails come from, by name, and where replies go.
  app.put("/api/admin/journeys/:segment/sender", requireAdmin, async (req, res) => {
    const { checkSender } = await import("./journeys");
    const { setJourneySender } = await import("./journeyStore");
    const v = checkSender(req.body ?? {});
    if ("error" in v) return res.status(400).json({ error: v.error });
    if (!(await setJourneySender(req.params.segment, v))) return res.status(404).json({ error: "No such journey." });
    res.json({ ok: true });
  });

  app.put("/api/admin/journey-steps/:id", requireAdmin, async (req, res) => {
    const { checkStepEdit } = await import("./journeys");
    const { updateStep } = await import("./journeyStore");
    const edit = checkStepEdit(req.body ?? {});
    if ("error" in edit) return res.status(400).json({ error: edit.error });
    if (!(await updateStep(req.params.id, edit))) return res.status(404).json({ error: "No such email." });
    res.json({ ok: true });
  });

  /**
   * The email as it would arrive, for the admin's own account, from the draft
   * being edited (not what is saved), so the preview never lags the editor.
   * With send=true it is also mailed to the admin.
   */
  app.post("/api/admin/journey-steps/:id/preview", requireAdmin, async (req, res) => {
    const { checkStepEdit, renderStep } = await import("./journeys");
    const { getStep, journeySender } = await import("./journeyStore");
    const { journeyEmailHtml, sendJourneyEmails, isEmailConfigured } = await import("./emailService");
    const step = await getStep(req.params.id);
    if (!step) return res.status(404).json({ error: "No such email." });
    const edit = checkStepEdit({ ...step, ...(req.body ?? {}) });
    if ("error" in edit) return res.status(400).json({ error: edit.error });
    const me = await storage.getUser((req.session as any).userId);
    const role = typeof req.body?.role === "string" ? req.body.role : "creator";
    const origin = publicOrigin(req);
    // Sample pass counts, so every pass line shows in the preview. A real
    // recipient with 0 of a kind doesn't get that line.
    const passes = { creator: 10, brand: 40, publisher: 20, ...(req.body?.passes ?? {}) };
    const r = renderStep(edit, {
      displayName: me?.displayName ?? "Beth", companyName: req.body?.companyName || "Acme Studio", role,
      passes: { creator: Number(passes.creator) || 0, brand: Number(passes.brand) || 0, publisher: Number(passes.publisher) || 0 },
    }, origin);
    const sender = await journeySender(step.segment);
    const email = {
      ...r, to: me?.email ?? "", plain: edit.plain, ...sender,
      unsubscribeUrl: `${origin}/unsubscribe/preview`, unsubscribePostUrl: `${origin}/api/email/unsubscribe/preview`,
    };
    if (req.body?.send === true) {
      if (!me?.email) return res.status(400).json({ error: "Your account has no email address." });
      if (!isEmailConfigured()) return res.status(503).json({ error: "Email isn't set up on this server." });
      const sent = await sendJourneyEmails([{ ...email, subject: `[Test] ${email.subject}` }]);
      if (sent.failed.size) return res.status(502).json({ error: sent.error || "The email service refused it." });
    }
    res.json({
      subject: email.subject, html: journeyEmailHtml(email), fromName: sender.fromName || "MTRLZD", replyTo: sender.replyTo,
      sentTo: req.body?.send === true ? me?.email : undefined,
    });
  });

  app.put("/api/admin/journey-partners", requireAdmin, async (req, res) => {
    const { SEGMENTS } = await import("./journeys");
    const { setPartnerSegment } = await import("./journeyStore");
    const partner = typeof req.body?.partner === "string" ? req.body.partner.trim() : "";
    const segment = req.body?.segment ?? null;
    if (!partner) return res.status(400).json({ error: "Which partner?" });
    if (segment !== null && !(SEGMENTS as readonly string[]).includes(segment)) return res.status(400).json({ error: "No such journey." });
    await setPartnerSegment(partner, segment);
    res.json({ ok: true });
  });

  // Invite campaigns (server/inviteCampaigns.ts): a list of people with no
  // account, invited a set number a day, each with their own free pass.
  app.get("/api/admin/invite-campaigns", requireAdmin, async (_req, res) => {
    const { listCampaigns } = await import("./inviteCampaignStore");
    const { SEND_WINDOW_UTC, MAX_DAILY_LIMIT } = await import("./inviteCampaigns");
    const { inviteSenderAddress } = await import("./emailService");
    const { isJourneyOn } = await import("./journeyStore");
    res.json({
      campaigns: await listCampaigns(),
      fromAddress: inviteSenderAddress(),
      emailConfigured: isEmailConfigured(),
      window: SEND_WINDOW_UTC, maxDailyLimit: MAX_DAILY_LIMIT,
      journeysOn: { creators: await isJourneyOn("creators"), brands: await isJourneyOn("brands") },
    });
  });

  app.post("/api/admin/invite-campaigns", requireAdmin, async (req, res) => {
    const { createCampaign } = await import("./inviteCampaignStore");
    res.json(await createCampaign((req.session as any).userId));
  });

  app.put("/api/admin/invite-campaigns/:id", requireAdmin, async (req, res) => {
    const { checkSettings } = await import("./inviteCampaigns");
    const { saveCampaign } = await import("./inviteCampaignStore");
    const v = checkSettings(req.body ?? {});
    if ("error" in v) return res.status(400).json({ error: v.error });
    const r = await saveCampaign(req.params.id, v);
    if (r === "missing") return res.status(404).json({ error: "No such campaign." });
    if (r === "name_locked") return res.status(409).json({ error: "The name is on the passes already sent, so it can't change now." });
    res.json({ ok: true });
  });

  app.delete("/api/admin/invite-campaigns/:id", requireAdmin, async (req, res) => {
    const { deleteCampaign } = await import("./inviteCampaignStore");
    const r = await deleteCampaign(req.params.id);
    if (r === "missing") return res.status(404).json({ error: "No such campaign." });
    if (r === "has_sent") return res.status(409).json({ error: "Invites have gone out, so this campaign stays. Pause it instead." });
    res.json({ ok: true });
  });

  app.put("/api/admin/invite-campaigns/:id/state", requireAdmin, async (req, res) => {
    const action = req.body?.action;
    if (action !== "start" && action !== "pause" && action !== "resume") return res.status(400).json({ error: "Start, pause or resume?" });
    const { getCampaign, listCampaigns, setCampaignState } = await import("./inviteCampaignStore");
    const { startProblem } = await import("./inviteCampaigns");
    const c = await getCampaign(req.params.id);
    if (!c) return res.status(404).json({ error: "No such campaign." });
    if (action !== "pause") {
      if (!isEmailConfigured()) return res.status(503).json({ error: "Email isn't set up on this server." });
      const summary = (await listCampaigns()).find((x) => x.id === c.id);
      const problem = startProblem(c, summary?.totals.waiting ?? 0);
      if (problem) return res.status(400).json({ error: problem });
    }
    await setCampaignState(c.id, action);
    res.json({ ok: true });
  });

  app.post("/api/admin/invite-campaigns/:id/contacts", requireAdmin, async (req, res) => {
    const { addContacts } = await import("./inviteCampaignStore");
    const { contactTypeOf } = await import("./inviteCampaigns");
    const list = Array.isArray(req.body?.contacts) ? req.body.contacts : [];
    const r = await addContacts(req.params.id, list, contactTypeOf(req.body?.defaultType));
    if ("error" in r) return res.status(400).json({ error: r.error });
    res.json(r);
  });

  app.get("/api/admin/invite-campaigns/:id/contacts", requireAdmin, async (req, res) => {
    const { listContacts } = await import("./inviteCampaignStore");
    res.json(await listContacts(req.params.id));
  });

  app.delete("/api/admin/invite-campaigns/:id/contacts/:contactId", requireAdmin, async (req, res) => {
    const { removeContact } = await import("./inviteCampaignStore");
    const r = await removeContact(req.params.id, Number(req.params.contactId));
    if (r === "missing") return res.status(404).json({ error: "That person isn't on this list." });
    if (r === "sent") return res.status(409).json({ error: "Their invite has already gone." });
    res.json({ ok: true });
  });

  /**
   * An invite as it would arrive, from the settings being edited, for the
   * first person of that type on the list (or a sample). With send=true it
   * is also mailed to the admin, with a sample code.
   */
  app.post("/api/admin/invite-campaigns/:id/preview", requireAdmin, async (req, res) => {
    const { checkSettings, renderInvite, contactTypeOf } = await import("./inviteCampaigns");
    const { getCampaign, sampleContact } = await import("./inviteCampaignStore");
    const { sendCampaignInvites } = await import("./emailService");
    const c = await getCampaign(req.params.id);
    if (!c) return res.status(404).json({ error: "No such campaign." });
    const v = checkSettings({ ...c, ...(req.body?.settings ?? {}) });
    if ("error" in v) return res.status(400).json({ error: v.error });
    const type = contactTypeOf(req.body?.type) ?? "creator";
    const sample = await sampleContact(c.id, type);
    const contact = sample ?? (type === "brand"
      ? { email: "hello@example.com", name: "Acme Studio", company: null, type }
      : { email: "ana@example.com", name: "Ana Rivera", company: null, type });
    const origin = publicOrigin(req);
    const r = renderInvite({
      settings: v, contact, code: "MTZ-SAMP-LE00-CODE", useBy: new Date(Date.now() + v.useWithinDays * 86_400_000),
      origin, unsubscribeUrl: `${origin}/unsubscribe/preview`,
    });
    let sentTo: string | undefined;
    if (req.body?.send === true) {
      const me = await storage.getUser((req.session as any).userId);
      if (!me?.email) return res.status(400).json({ error: "Your account has no email address." });
      if (!isEmailConfigured()) return res.status(503).json({ error: "Email isn't set up on this server." });
      const out = await sendCampaignInvites([{
        to: me.email, subject: `[Test] ${r.subject}`, html: r.html, text: r.text, fromName: v.fromName, replyTo: v.replyTo,
        unsubscribePostUrl: `${origin}/api/email/unsubscribe/preview`,
      }]);
      if (out.failed.size) return res.status(502).json({ error: out.error || "The email service refused it." });
      sentTo = me.email;
    }
    res.json({ subject: r.subject, html: r.html, to: sample ? { name: contact.name, email: contact.email } : null, sentTo });
  });

  // Unsubscribe. The page asks before acting (link scanners open every link);
  // mail clients' one-click button POSTs here directly (RFC 8058).
  app.get("/api/email/preferences/:token", async (req, res) => {
    const { preferencesFor } = await import("./journeyStore");
    const p = await preferencesFor(req.params.token);
    if (!p) return res.status(404).json({ error: "This link isn't valid any more." });
    res.json(p);
  });
  // The sign-up page loaded with a pass code in the link: if the code came
  // from an invite campaign, that invite's link was opened (client, 1 Dec 2026:
  // "Is there any way we can track CTR?"). Always 204, so it says nothing
  // about whether a code exists.
  app.post("/api/invites/opened", async (req, res) => {
    try {
      const code = typeof req.body?.code === "string" ? req.body.code : "";
      if (code) {
        const { recordInviteOpen } = await import("./inviteCampaignStore");
        await recordInviteOpen(code);
      }
    } catch (error) {
      console.error("Invite open error:", error);
    }
    res.status(204).end();
  });

  app.post("/api/email/unsubscribe/:token", async (req, res) => {
    const { setOptOut } = await import("./journeyStore");
    if (!(await setOptOut(req.params.token, true))) return res.status(404).json({ error: "This link isn't valid any more." });
    res.json({ ok: true, optedOut: true });
  });
  app.post("/api/email/resubscribe/:token", async (req, res) => {
    const { setOptOut } = await import("./journeyStore");
    if (!(await setOptOut(req.params.token, false))) return res.status(404).json({ error: "This link isn't valid any more." });
    res.json({ ok: true, optedOut: false });
  });

  // Admin: which accounts may send, for which program, how many, on whose terms.
  app.get("/api/admin/program-senders", requireAdmin, async (_req, res) => {
    const { listSenders } = await import("./programSenders");
    res.json(await listSenders());
  });

  app.put("/api/admin/program-senders", requireAdmin, async (req, res) => {
    const adminId = (req.session as any)?.userId;
    const { findVoucherByCode, saveSender } = await import("./programSenders");
    const { templateProblem } = await import("./programInvites");
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const programName = String(req.body?.programName ?? "").trim().slice(0, 120);
    const num = (v: unknown) => Math.max(0, Math.min(5000, Math.floor(Number(v) || 0)));
    const brandLimit = num(req.body?.brandLimit), creatorLimit = num(req.body?.creatorLimit), publisherLimit = num(req.body?.publisherLimit);
    // The partner deal: blank means no commission; otherwise 1-3 %, until a date or open-ended.
    const { PARTNER_PCT } = await import("./partners");
    const pctRaw = String(req.body?.commissionPct ?? "").trim();
    const commissionPct = pctRaw === "" ? null : Number(pctRaw);
    if (commissionPct != null && !(commissionPct >= PARTNER_PCT.min && commissionPct <= PARTNER_PCT.max)) {
      return res.status(400).json({ error: `Commission is ${PARTNER_PCT.min} to ${PARTNER_PCT.max}%, or leave it blank for none` });
    }
    const untilRaw = String(req.body?.commissionUntil ?? "").trim();
    // A date is the last day of the deal, so it ends the morning after.
    const commissionUntil = untilRaw ? new Date(`${untilRaw.slice(0, 10)}T00:00:00Z`) : null;
    if (commissionUntil) {
      if (Number.isNaN(commissionUntil.getTime())) return res.status(400).json({ error: "That end date doesn't look right" });
      commissionUntil.setUTCDate(commissionUntil.getUTCDate() + 1);
    }
    if (!email) return res.status(400).json({ error: "Which account? Enter its email." });
    if (!programName) return res.status(400).json({ error: "Name the program, e.g. Fashion Week Brooklyn" });
    const user = await storage.getUserByEmail(email);
    if (!user) return res.status(404).json({ error: `No account uses ${email}` });
    const { SEAT_WORD } = await import("./programInvites");
    const resolve = async (code: unknown, type: "brand" | "creator" | "publisher", limit: number) => {
      const raw = String(code ?? "").trim();
      if (!raw) return limit > 0 ? { error: `Add a template code for ${SEAT_WORD[type]} invites` } : { id: null };
      const v = await findVoucherByCode(raw);
      if (!v) return { error: `No code ${raw.toUpperCase()}` };
      const problem = templateProblem(v, type);
      return problem ? { error: `${raw.toUpperCase()}: ${problem}` } : { id: v.id };
    };
    const b = await resolve(req.body?.brandTemplateCode, "brand", brandLimit);
    const c = await resolve(req.body?.creatorTemplateCode, "creator", creatorLimit);
    if ("error" in b) return res.status(400).json({ error: b.error });
    if ("error" in c) return res.status(400).json({ error: c.error });
    const p = await resolve(req.body?.publisherTemplateCode, "publisher", publisherLimit);
    if ("error" in p) return res.status(400).json({ error: p.error });
    await saveSender({
      userId: user.id, programName, brandLimit, brandTemplateVoucherId: b.id, creatorLimit, creatorTemplateVoucherId: c.id,
      publisherLimit, publisherTemplateVoucherId: p.id, commissionPct, commissionUntil, createdBy: adminId,
    });
    res.json({ ok: true });
  });

  app.delete("/api/admin/program-senders/:userId", requireAdmin, async (req, res) => {
    const { removeSender } = await import("./programSenders");
    res.json({ ok: await removeSender(req.params.userId) });
  });

  /**
   * A brand's creator-pass allowance: its own limit when its sign-up code set
   * one (10 for Brooklyn), otherwise the platform default.
   */
  async function invitePasses(brandId: string): Promise<{ limit: number; used: number; remaining: number; onPaidPlan: number | null }> {
    const brand = await storage.getBrand(brandId);
    const sub = brand?.ownerId ? await storage.getBrandSubscription(brand.ownerId) : undefined;
    const { TRIAL_DAYS: PLAN_TRIAL_DAYS } = await import("../shared/plans");
    const paying = isPayingBrand(sub, PLAN_TRIAL_DAYS);
    const limit = brand?.invitePassLimit ?? inviteCapPerBrand(paying);
    const used = await storage.countVouchersInBatch(inviteBatchId(brandId));
    // What the paid plan would give, when it gives more: for "subscribe for 100".
    const onPaid = brand?.invitePassLimit == null && !paying ? inviteCapPerBrand(true) : null;
    return { limit, used, remaining: Math.max(0, limit - used), onPaidPlan: onPaid && onPaid > limit ? onPaid : null };
  }

  /** How many more passes this brand can hand out under its limit. */
  async function invitePassesLeft(brandId: string): Promise<number> {
    return (await invitePasses(brandId)).remaining;
  }

  function passLimitMessage(p: { limit: number; onPaidPlan: number | null }): string {
    return p.onPaidPlan
      ? `You've used all ${p.limit} of your creator passes. Brands on the paid plan get ${p.onPaidPlan}.`
      : `You've used all ${p.limit} of your creator passes. Contact Materialized to add more.`;
  }

  /**
   * The marketplace fee a brand agrees to (client, 29 Sep 2026): the current
   * rate, shown on the sign-up form and in the prompt existing brands see.
   */
  app.get("/api/fee-terms", async (_req, res) => {
    try {
      res.json({ marketplaceFeePct: resolveFeeConfig(await storage.getPlatformSettings()).marketplaceFeePct });
    } catch {
      res.status(500).json({ error: "Failed to get the fee terms" });
    }
  });

  // A brand that signed up before the prompt existed (or before a rate
  // change) agrees here. Recorded with the rate, never assumed.
  app.post("/api/fee-terms/accept", async (req, res) => {
    try {
      const uid = (req.session as any)?.userId;
      if (!uid) return res.status(401).json({ error: "Authentication required" });
      const pct = resolveFeeConfig(await storage.getPlatformSettings()).marketplaceFeePct;
      await storage.updateUser(uid, { feeTermsAcceptedAt: new Date(), feeTermsPct: pct.toFixed(2) } as any);
      res.json({ ok: true, marketplaceFeePct: pct });
    } catch {
      res.status(500).json({ error: "Failed to record your agreement" });
    }
  });

  // The caller's creator passes, for "X creator passes remaining".
  app.get("/api/brands/invite-passes", async (req, res) => {
    try {
      const uid = (req.session as any)?.userId;
      if (!uid) return res.status(401).json({ error: "Authentication required" });
      const actor = await storage.getUser(uid);
      if (!actor) return res.status(401).json({ error: "User not found" });
      const brand = await ensureOwnBrand(actor);
      if (!brand) return res.status(404).json({ error: "Not a brand account" });
      res.json(await invitePasses(brand.id));
    } catch (error) {
      res.status(500).json({ error: "Failed to get creator passes" });
    }
  });

  app.post("/api/brands/invite-creator", async (req, res) => {
    try {
      // Sends an email — must be gated so it can't be used to spam invitations
      // from a brand the caller doesn't own.
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { creatorName, creatorEmail, contentCategory, message, brandId } = req.body;

      if (!creatorName || !creatorEmail) {
        return res.status(400).json({ error: "Creator name and email are required" });
      }

      // Resolve to a brand the caller actually owns (or any brand for an admin).
      const actor = await storage.getUser(sessionUserId);
      // A brand account without its brand yet gets it now (server/brandAccount.ts).
      if (!brandId && actor) await ensureOwnBrand(actor);
      const brands = await storage.getBrands();
      const useBrandId = brandId || brands.find(b => b.ownerId === sessionUserId)?.id;
      if (!useBrandId) {
        return res.status(400).json({ error: "No brand available" });
      }
      const targetBrand = brands.find(b => b.id === useBrandId);
      if (!targetBrand) return res.status(404).json({ error: "Brand not found" });
      if (!actor?.isAdmin && targetBrand.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const invitation = await storage.createCreatorInvitation({
        brandId: useBrandId,
        creatorName,
        email: creatorEmail,
        category: contentCategory || null,
        message: message || null,
      });

      /**
       * Mint the voucher the invitation promises.
       *
       * The email says "subscription-free use until 31 October" and used to
       * link to a bare /register — no code — so the creator met a $149 plan
       * prompt instead. The code is minted here, carried in the link, and
       * repeated in the email in case the link is mangled by a mail client.
       *
       * Minted BEFORE the email so a failure to mint means no misleading
       * promise goes out; the invitation record is already saved either way.
       */
      const brandName = brands.find(b => b.id === useBrandId)?.name || "A brand";
      let voucherCode: string | null = null;
      try {
        if ((await invitePassesLeft(useBrandId)) === 0) {
          return res.status(429).json({
            error: passLimitMessage(await invitePasses(useBrandId)),
            reason: "invite_cap",
          });
        }
        // The inviting brand's own offer decides the date, so a Liverpool brand
        // invites to 30 November and a Brooklyn brand to 31 October.
        voucherCode = await mintInvitePass({ brandId: useBrandId, brandName, creatorEmail, invitedBy: sessionUserId ?? null });
      } catch (voucherErr) {
        // Recorded, not fatal: the invitation exists and can be re-sent. Sending
        // an invitation with no code is the thing worth shouting about.
        console.error("Invitation voucher mint failed:", voucherErr);
      }

      if (isEmailConfigured()) {
        try {
          const acceptUrl = inviteAcceptUrl(req, voucherCode);
          await sendCreatorInvitationEmail({
            creatorName,
            creatorEmail,
            brandName,
            category: contentCategory || null,
            message: message || null,
            acceptUrl,
            voucherCode,
          });
        } catch (emailErr) {
          console.error("Creator invitation email failed:", emailErr);
        }
      }

      res.status(201).json(invitation);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to send creator invitation" });
    }
  });

  // Bulk invite creators (CSV import)
  app.post("/api/brands/invite-creators/bulk", async (req, res) => {
    try {
      // Sends up to 200 emails — must be gated so it can't be used to email-bomb
      // from a brand the caller doesn't own.
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { invitations, brandId } = req.body;

      if (!Array.isArray(invitations) || invitations.length === 0) {
        return res.status(400).json({ error: "Invitations array is required" });
      }

      if (invitations.length > 200) {
        return res.status(400).json({ error: "Maximum 200 invitations per bulk upload" });
      }

      // Resolve to a brand the caller actually owns (or any brand for an admin).
      const actor = await storage.getUser(sessionUserId);
      // A brand account without its brand yet gets it now (server/brandAccount.ts).
      if (!brandId && actor) await ensureOwnBrand(actor);
      const brands = await storage.getBrands();
      const useBrandId = brandId || brands.find(b => b.ownerId === sessionUserId)?.id;
      if (!useBrandId) {
        return res.status(400).json({ error: "No brand available" });
      }
      const targetBrand = brands.find(b => b.id === useBrandId);
      if (!targetBrand) return res.status(404).json({ error: "Brand not found" });
      if (!actor?.isAdmin && targetBrand.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      // Validate each invitation using the shared insert schema
      const validInvitations: Array<{ brandId: string; creatorName: string; email: string; category: string | null; message: string | null; index: number }> = [];
      const errors: Array<{ index: number; error: string }> = [];

      // Create a schema for validating invitation rows (matches insertCreatorInvitationSchema)
      const invitationRowSchema = insertCreatorInvitationSchema.omit({ brandId: true });

      invitations.forEach((inv: unknown, index: number) => {
        const parsed = invitationRowSchema.safeParse(inv);
        if (!parsed.success) {
          const errorMessage = parsed.error.errors.map(e => e.message).join(", ");
          errors.push({ index, error: errorMessage });
          return;
        }

        validInvitations.push({
          brandId: useBrandId,
          creatorName: parsed.data.creatorName,
          email: parsed.data.email,
          category: parsed.data.category || null,
          message: parsed.data.message || null,
          index,
        });
      });

      // Each invitation carries a free pass, and passes are limited per brand.
      // Rows past the limit are reported, not sent a promise with no pass.
      const room = await invitePassesLeft(useBrandId);
      if (room === 0 && validInvitations.length > 0) {
        return res.status(429).json({
          error: passLimitMessage(await invitePasses(useBrandId)),
          reason: "invite_cap",
        });
      }
      for (const over of validInvitations.slice(room)) {
        errors.push({ index: over.index, error: "Pass limit reached" });
      }
      const toInvite = validInvitations.slice(0, room);
      const created = await storage.createCreatorInvitationsBulk(toInvite.map(({ index: _i, ...row }) => row));

      // Mint each creator's pass, then notify them (best-effort; a failed send
      // never fails the row). Minted first so no email promises a missing pass.
      const brandName = brands.find(b => b.id === useBrandId)?.name || "A brand";
      for (const inv of created) {
        let code: string | null = null;
        try {
          code = await mintInvitePass({ brandId: useBrandId, brandName, creatorEmail: inv.email, invitedBy: sessionUserId });
        } catch (voucherErr) {
          console.error(`Invitation voucher mint failed for ${inv.email}:`, voucherErr);
        }
        if (!isEmailConfigured()) continue;
        try {
          await sendCreatorInvitationEmail({
            creatorName: inv.creatorName,
            creatorEmail: inv.email,
            brandName,
            category: inv.category,
            message: inv.message,
            acceptUrl: inviteAcceptUrl(req, code),
            voucherCode: code,
          });
        } catch (emailErr) {
          console.error(`Creator invitation email failed for ${inv.email}:`, emailErr);
        }
      }

      res.status(201).json({
        success: true,
        created: created.length,
        errors: errors.length > 0 ? errors : undefined,
        invitations: created,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to process bulk invitations" });
    }
  });

  // Get creator invitations sent by brand
  // The caller's own brand's invitations. This used to need no sign-in and
  // default to the FIRST brand in the table, so it showed one brand's invited
  // creators (names and emails) to anyone, including every other brand.
  app.get("/api/brands/creator-invites", async (req, res) => {
    try {
      const actor = await actorOr401(req, res);
      if (!actor) return;
      const brandIds = await readableBrandIds(req, res, actor);
      if (!brandIds) return;
      if (brandIds.length === 0) return res.json([]);
      const invitations = (await Promise.all(brandIds.map((id) => storage.getCreatorInvitations(id)))).flat();
      res.json(invitations);
    } catch (error) {
      res.status(500).json({ error: "Failed to get creator invitations" });
    }
  });

  // Update invitation status (owner brand or admin only)
  app.patch("/api/brands/creator-invites/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const { status } = req.body;
      if (!["pending", "sent", "accepted", "declined"].includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
      }
      const invitation = await storage.getCreatorInvitation(req.params.id);
      if (!invitation) return res.status(404).json({ error: "Invitation not found" });
      const actor = await storage.getUser(sessionUserId);
      const brand = await storage.getBrand(invitation.brandId);
      if (!actor?.isAdmin && brand?.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const updated = await storage.updateCreatorInvitationStatus(req.params.id, status, invitation.brandId);
      if (!updated) {
        return res.status(404).json({ error: "Invitation not found" });
      }
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update invitation" });
    }
  });


  // ==================== BRAND FONTS ====================

  /**
   * Upload a typeface.
   *
   * The body is the FILE ITSELF, not JSON and not a signed-upload handshake.
   * That is deliberate: the existing upload flow hands the browser a signature
   * and lets it PUT straight to Cloudinary, which would mean the file is stored
   * before anyone has looked at it. A font is served from our domain into other
   * people's pages, so nothing is stored until the bytes have been checked.
   */
  app.post(
    "/api/brand-fonts",
    express.raw({ type: "*/*", limit: MAX_FONT_BYTES }),
    async (req, res) => {
      try {
        const sessionUserId = (req.session as any)?.userId;
        if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

        const buf = req.body as Buffer;
        if (!Buffer.isBuffer(buf) || buf.length === 0) {
          return res.status(400).json({ error: "No file received" });
        }
        if (buf.length > MAX_FONT_BYTES) {
          return res.status(413).json({ error: "That font is larger than 5 MB" });
        }

        /**
         * THE CHECK THAT MATTERS. Decided from the bytes, never the filename or
         * the Content-Type — both are set by whoever is uploading. A zip, a PDF
         * or an HTML document renamed .ttf would otherwise be stored on our
         * domain and served to a brand's visitors.
         */
        const format = sniffFontFormat(new Uint8Array(buf.subarray(0, 8)));
        if (!format) {
          return res.status(400).json({
            error: "That file is not a font. Upload an .otf, .ttf, .woff or .woff2.",
          });
        }

        const label = sanitiseFontLabel(req.query.label) ||
          sanitiseFontLabel(String(req.query.filename ?? "").replace(/\.[^.]+$/, "")) ||
          "Custom font";

        const spec = FONT_FORMATS[format];
        const uploaded = await uploadFont(buf, { mime: spec.mime, ext: spec.ext });

        const row = await storage.createBrandFont({
          userId: sessionUserId,
          label,
          fileUrl: uploaded.secureUrl,
          format,
          sizeBytes: buf.length,
        } as any);

        // The key is what the carousel stores and what reaches CSS; the label
        // is only ever shown in the app.
        res.status(201).json({ ...row, key: customFontKey(row.id) });
      } catch (error) {
        console.error("Brand font upload error:", error);
        res.status(500).json({ error: "Could not upload that font" });
      }
    },
  );

  /** This user's uploaded fonts, for the picker. */
  app.get("/api/brand-fonts", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const rows = await storage.getBrandFonts(sessionUserId);
      res.json(rows.map((f) => ({ ...f, key: customFontKey(f.id) })));
    } catch (error) {
      res.status(500).json({ error: "Could not load fonts" });
    }
  });

  app.delete("/api/brand-fonts/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const ok = await storage.deleteBrandFont(req.params.id, sessionUserId);
      // 404 rather than 403 — a stranger should not learn the id exists.
      if (!ok) return res.status(404).json({ error: "Font not found" });
      /**
       * The file is deliberately NOT deleted from storage.
       *
       * A published embed may still reference it. Removing the file would break
       * type on a brand's live page the moment someone tidies up their font
       * list — a change made in our app silently damaging somebody else's site.
       * The font leaves the account's list; its row (marked removed, 0058) and
       * its bytes both stay, because the embed finds the file through the row.
       */
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: "Could not remove that font" });
    }
  });

  // ==================== BRAND KIT ROUTES ====================

  // Get brand kit for current user
  app.get("/api/brand-kit", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const brandKit = await storage.getBrandKit(user.id);
      res.json(brandKit || null);
    } catch (error) {
      res.status(500).json({ error: "Failed to get brand kit" });
    }
  });

  // Create or update brand kit
  app.post("/api/brand-kit", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      const existingKit = await storage.getBrandKit(user.id);

      // The button text is free text since 0057 (a ready-made label or the
      // account's own, up to 9 characters), so it is cleaned before it is kept.
      const kitBody: Record<string, any> = { ...req.body };
      // Whose kit it is comes from the session, never from the request.
      for (const k of ["id", "userId", "createdAt", "updatedAt"]) delete kitBody[k];
      if ("defaultButtonLabel" in kitBody) {
        kitBody.defaultButtonLabel = safeButtonLabel(kitBody.defaultButtonLabel, CAROUSEL_DEFAULTS.buttonLabel);
      }

      if (existingKit) {
        const updated = await storage.updateBrandKit(existingKit.id, kitBody);
        return res.json(updated);
      }

      const newKit = await storage.createBrandKit({
        ...kitBody,
        userId: user.id,
      } as any);
      res.status(201).json(newKit);
    } catch (error) {
      res.status(500).json({ error: "Failed to save brand kit" });
    }
  });

  // ==================== CAROUSEL OVERRIDE ROUTES ====================

  // Get carousel override for a video (includes manual products mapped to DetectedProduct shape)
  app.get("/api/videos/:id/carousel", async (req, res) => {
    try {
      const override = await storage.getVideoCarouselOverride(req.params.id);
      if (!override) return res.json(null);

      let rawProducts: any[] = [];
      if (override.manualProducts) {
        try { rawProducts = JSON.parse(override.manualProducts); } catch {}
      }

      const products = rawProducts.map((p: any) => ({
        id: p.id,
        productId: p.id,
        confidence: 1.0,
        startTime: p.startTime ?? 0,
        endTime: p.endTime ?? 999999,
        product: {
          id: p.id,
          name: p.name,
          productUrl: p.buyUrl,
          buyUrl: p.buyUrl,
          price: p.price ?? null,
          imageUrl: p.imageUrl ?? null,
          brandId: null,
          description: null,
          sku: null,
          category: null,
          productType: null,
          thumbnailType: null,
          isActive: true,
        },
      }));

      const { manualProducts: _, ...settings } = override;
      res.json({ ...settings, products });
    } catch (error) {
      res.status(500).json({ error: "Failed to get carousel settings" });
    }
  });

  // Create or update carousel override for a video

  /**
   * This video's carousel override, as raw settings.
   *
   * Separate from GET /api/videos/:id/carousel, which reshapes the row into the
   * product list the player wants and drops every styling column. The editor
   * needs the columns themselves — and specifically needs to see which are NULL,
   * because NULL is what "inherits from the Brand Kit" looks like.
   */
  app.get("/api/videos/:id/carousel/settings", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const video = await storage.getVideo(req.params.id);
      if (!video) return res.status(404).json({ error: "Video not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && video.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const override = await storage.getVideoCarouselOverride(req.params.id);
      if (!override) return res.json(null);
      // manualProducts is a JSON blob of products, not styling; it is served by
      // the other route and would only confuse this one.
      const { manualProducts, ...settings } = override as any;
      res.json(settings);
    } catch (error) {
      res.status(500).json({ error: "Failed to load carousel settings" });
    }
  });

  app.post("/api/videos/:id/carousel", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const video = await storage.getVideo(req.params.id);
      if (!video) return res.status(404).json({ error: "Video not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && video.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const { manualProducts, ...settings } = req.body;
      const body: any = { ...settings };
      // Which video it styles comes from the address, never from the request.
      for (const k of ["id", "videoId", "createdAt"]) delete body[k];
      // null means "use my default"; anything else is cleaned like the default is.
      if (body.buttonLabel !== undefined && body.buttonLabel !== null) {
        body.buttonLabel = safeButtonLabel(body.buttonLabel, "") || null;
      }
      if (manualProducts !== undefined) {
        body.manualProducts = JSON.stringify(manualProducts);
      }
      const existingOverride = await storage.getVideoCarouselOverride(req.params.id);
      if (existingOverride) {
        const updated = await storage.updateVideoCarouselOverride(req.params.id, body);
        return res.json(updated);
      }
      const newOverride = await storage.createVideoCarouselOverride({
        videoId: req.params.id,
        ...body,
      });
      res.status(201).json(newOverride);
    } catch (error) {
      res.status(500).json({ error: "Failed to save carousel settings" });
    }
  });

  // Add a manual product URL to a video's carousel
  app.post("/api/videos/:id/carousel/products", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const video = await storage.getVideo(req.params.id);
      if (!video) return res.status(404).json({ error: "Video not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && video.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      if (!canAddFreeLinks(actor)) {
        return res.status(403).json({ error: "Adding your own link is only on the MTRLZD editorial account." });
      }
      const { name, buyUrl, price, imageUrl, startTime, endTime } = req.body;
      if (!name || !buyUrl) {
        return res.status(400).json({ error: "name and buyUrl are required" });
      }
      // Saved as a product link, the rows every player reads. This list used to
      // be a JSON column nothing outside the editor read, so a link added here
      // never showed on the video (client, 10 Nov 2026). Kept for any page
      // still open on the old editor.
      const link = normaliseLinkUrl(buyUrl);
      if (!link) return res.status(400).json({ error: "That link doesn't look like a web address" });
      const overlay = await storage.createVideoProductOverlay({
        videoId: req.params.id, productId: null, name, productUrl: link,
        imageUrl: imageUrl ?? null, price: price ?? null, priceCents: parsePriceToCents(price),
        currency: getPlatformCurrency(), brandName: null, buttonLabel: null, position: "bottom",
        startTime: String(startTime ?? "0"),
        endTime: endTime != null && Number(endTime) < 999999 ? String(endTime) : null,
        source: "manual",
      });
      res.status(201).json(overlay);
    } catch (error) {
      res.status(500).json({ error: "Failed to add product" });
    }
  });

  // Remove a manual product from a video's carousel
  app.delete("/api/videos/:id/carousel/products/:productId", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const video = await storage.getVideo(req.params.id);
      if (!video) return res.status(404).json({ error: "Video not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && video.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const override = await storage.getVideoCarouselOverride(req.params.id);
      if (!override) return res.status(404).json({ error: "No carousel found" });
      let existing: any[] = [];
      if (override.manualProducts) {
        try { existing = JSON.parse(override.manualProducts); } catch {}
      }
      const filtered = existing.filter((p: any) => p.id !== req.params.productId);
      await storage.updateVideoCarouselOverride(req.params.id, { manualProducts: JSON.stringify(filtered) });
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to remove product" });
    }
  });

  // ==================== CAMPAIGN ROUTES ====================

  // Get all campaigns for a brand
  /**
   * Who is asking, or a 401. Plus the brands they own. Used by the brand-side
   * reads below, which used to answer anyone: campaigns (budgets, publishers)
   * for any brandId, and creator invitations (names, emails) of whichever brand
   * happened to be first in the table.
   */
  async function actorOr401(req: Request, res: Response) {
    const uid = (req.session as any)?.userId;
    if (!uid) { res.status(401).json({ error: "Authentication required" }); return null; }
    const actor = await storage.getUser(uid);
    if (!actor) { res.status(401).json({ error: "User not found" }); return null; }
    return actor;
  }
  async function ownedBrandIds(userId: string): Promise<string[]> {
    return (await storage.getBrands()).filter((b) => b.ownerId === userId).map((b) => b.id);
  }
  /** The brands a request may read: the one asked for if allowed, else all the caller owns. */
  async function readableBrandIds(req: Request, res: Response, actor: { id: string; isAdmin: boolean | null }) {
    const owned = await ownedBrandIds(actor.id);
    const asked = typeof req.query.brandId === "string" && req.query.brandId ? req.query.brandId : null;
    if (!asked) return owned;
    if (actor.isAdmin || owned.includes(asked)) return [asked];
    res.status(403).json({ error: "Forbidden" });
    return null;
  }
  /** A campaign the caller may read: its brand's owner, or an admin. */
  async function readableCampaign(req: Request, res: Response) {
    const actor = await actorOr401(req, res);
    if (!actor) return null;
    const campaign = await storage.getCampaign(req.params.id);
    if (!campaign) { res.status(404).json({ error: "Campaign not found" }); return null; }
    if (!actor.isAdmin) {
      const brand = await storage.getBrand(campaign.brandId);
      if (brand?.ownerId !== actor.id) { res.status(403).json({ error: "Forbidden" }); return null; }
    }
    return campaign;
  }

  // The caller's own campaigns (all their brands), or one brand's if asked for
  // and allowed. The brand Campaigns page asks with no brandId, and this used
  // to answer 400, so that page was always empty.
  app.get("/api/campaigns", async (req, res) => {
    try {
      const actor = await actorOr401(req, res);
      if (!actor) return;
      const brandIds = await readableBrandIds(req, res, actor);
      if (!brandIds) return;
      const campaigns = (await Promise.all(brandIds.map((id) => storage.getCampaigns(id)))).flat();
      res.json(campaigns);
    } catch (error) {
      res.status(500).json({ error: "Failed to get campaigns" });
    }
  });

  // Get campaign stats for a brand
  app.get("/api/campaigns/stats", async (req, res) => {
    try {
      const actor = await actorOr401(req, res);
      if (!actor) return;
      const brandIds = await readableBrandIds(req, res, actor);
      if (!brandIds) return;
      if (brandIds.length === 0) return res.status(400).json({ error: "Brand ID required" });
      const stats = await storage.getCampaignStats(brandIds[0]);
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Failed to get campaign stats" });
    }
  });

  // Get a single campaign
  app.get("/api/campaigns/:id", async (req, res) => {
    try {
      const campaign = await readableCampaign(req, res);
      if (!campaign) return;
      res.json(campaign);
    } catch (error) {
      res.status(500).json({ error: "Failed to get campaign" });
    }
  });

  // Campaign detail with publisher list
  app.get("/api/campaigns/:id/detail", async (req, res) => {
    try {
      if (!(await readableCampaign(req, res))) return;
      const detail = await storage.getCampaignDetail(req.params.id);
      if (!detail) return res.status(404).json({ error: "Campaign not found" });
      res.json(detail);
    } catch (error) {
      res.status(500).json({ error: "Failed to get campaign detail" });
    }
  });

  // Disable a publisher from a campaign (owner brand or admin only)
  app.post("/api/campaigns/:id/publishers/:caId/disable", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const campaign = await storage.getCampaign(req.params.id);
      if (!campaign) return res.status(404).json({ error: "Campaign not found" });
      const actor = await storage.getUser(sessionUserId);
      const brand = await storage.getBrand(campaign.brandId);
      if (!actor?.isAdmin && brand?.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const updated = await storage.disableCampaignPublisher(req.params.caId);
      if (!updated) return res.status(404).json({ error: "Publisher link not found" });
      // Create notification for the publisher
      const { message, campaignName } = req.body;
      await storage.createPublisherNotification({
        affiliateId: updated.affiliateId,
        campaignAffiliateId: updated.id,
        campaignName: campaignName || req.params.id,
        type: "deactivation",
        message: message || "Your publishing access for this campaign has been paused.",
        isRead: false,
        actionTaken: null,
      });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to disable publisher" });
    }
  });

  // Grant 48-hour grace extension to a publisher (owner brand or admin only)
  app.post("/api/campaigns/:id/publishers/:caId/extend", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const campaign = await storage.getCampaign(req.params.id);
      if (!campaign) return res.status(404).json({ error: "Campaign not found" });
      const actor = await storage.getUser(sessionUserId);
      const brand = await storage.getBrand(campaign.brandId);
      if (!actor?.isAdmin && brand?.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const updated = await storage.extendCampaignPublisher(req.params.caId, 48);
      if (!updated) return res.status(404).json({ error: "Publisher link not found" });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to extend publisher" });
    }
  });

  // Publisher Notification routes
  app.get("/api/publisher/notifications", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const notes = await storage.getPublisherNotifications(sessionUserId);
      res.json(notes);
    } catch (error) {
      res.status(500).json({ error: "Failed to get notifications" });
    }
  });
  app.get("/api/publisher/notifications/unread-count", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const count = await storage.getUnreadNotificationCount(sessionUserId);
      res.json({ count });
    } catch (error) {
      res.status(500).json({ error: "Failed to get count" });
    }
  });
  app.patch("/api/publisher/notifications/:id/read", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const notification = await storage.getPublisherNotification(Number(req.params.id));
      if (!notification) return res.status(404).json({ error: "Notification not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && notification.affiliateId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      await storage.markPublisherNotificationRead(Number(req.params.id));
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to mark read" });
    }
  });
  app.post("/api/publisher/notifications/:id/extend", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const notification = await storage.getPublisherNotification(Number(req.params.id));
      if (!notification) return res.status(404).json({ error: "Notification not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && notification.affiliateId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      await storage.markPublisherNotificationRead(Number(req.params.id));
      // Extend the associated campaign publisher link, if any.
      if (notification.campaignAffiliateId) {
        await storage.extendCampaignPublisher(notification.campaignAffiliateId, 48);
      }
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to request extension" });
    }
  });

  // Create a new campaign (owner of the target brand or admin only)
  app.post("/api/campaigns", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const brandId = req.body?.brandId;
      if (!brandId) return res.status(400).json({ error: "brandId is required" });
      const brand = await storage.getBrand(brandId);
      if (!brand) return res.status(404).json({ error: "Brand not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && brand.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const campaign = await storage.createCampaign(req.body);
      res.status(201).json(campaign);
    } catch (error) {
      res.status(500).json({ error: "Failed to create campaign" });
    }
  });

  // Update a campaign (owner brand or admin only)
  app.patch("/api/campaigns/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const existing = await storage.getCampaign(req.params.id);
      if (!existing) return res.status(404).json({ error: "Campaign not found" });
      const actor = await storage.getUser(sessionUserId);
      const brand = await storage.getBrand(existing.brandId);
      if (!actor?.isAdmin && brand?.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const campaign = await storage.updateCampaign(req.params.id, req.body, existing.brandId);
      if (!campaign) {
        return res.status(404).json({ error: "Campaign not found" });
      }
      res.json(campaign);
    } catch (error) {
      res.status(500).json({ error: "Failed to update campaign" });
    }
  });

  // Delete a campaign (owner brand or admin only)
  app.delete("/api/campaigns/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const existing = await storage.getCampaign(req.params.id);
      if (!existing) return res.status(404).json({ error: "Campaign not found" });
      const actor = await storage.getUser(sessionUserId);
      const brand = await storage.getBrand(existing.brandId);
      if (!actor?.isAdmin && brand?.ownerId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const deleted = await storage.deleteCampaign(req.params.id, existing.brandId);
      if (!deleted) {
        return res.status(404).json({ error: "Campaign not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Failed to delete campaign" });
    }
  });

  // ==================== DETECTION JOB ROUTES ====================

  /**
   * The video's editor (its creator) or an admin, else an error response.
   * Detection results are pre-publication product placements; they used to be
   * readable by anyone who knew a video id.
   */
  async function videoEditorOr403(req: Request, res: Response) {
    const uid = (req.session as any)?.userId;
    if (!uid) { res.status(401).json({ error: "Authentication required" }); return null; }
    const video = await storage.getVideo(req.params.id);
    if (!video) { res.status(404).json({ error: "Video not found" }); return null; }
    const actor = await storage.getUser(uid);
    if (!actor?.isAdmin && video.creatorId !== uid) { res.status(403).json({ error: "Forbidden" }); return null; }
    return { video, uid };
  }

  // ==================== DOWNLOAD FOR SOCIALS ====================
  // The published video as an MP4 with its carousel drawn on (server/shareClip.ts).
  // Rendering takes a few seconds to a couple of minutes, so it is a job: start
  // it, ask how it is going, then fetch the file. Editor only, like the rest of
  // a video's tools.

  /** What the clip shows: exactly what the player would, from the same rows and settings. */
  async function shareClipInput(video: { id: string; videoUrl: string; creatorId: string | null }) {
    const overlays = await storage.getVideoProductOverlays(video.id);
    const NAME_LIMIT = 25; // the player's cap, so names truncate the same way
    const products = overlays.map((o) => ({
      name: (o.name || "").length > NAME_LIMIT ? (o.name || "").slice(0, NAME_LIMIT - 1).trimEnd() + "…" : (o.name || ""),
      brandName: o.brandName || "",
      price: o.price ?? null,
      imageUrl: o.imageUrl ?? null,
      startTime: Number(o.startTime ?? 0) || 0,
      endTime: o.endTime == null ? null : Number(o.endTime),
      // The clip draws a button wherever the player does: a priced product, or
      // a link with its own button text (see linkButton in the embed).
      buyable: (o.priceCents != null && o.priceCents > 0) || (!!o.buttonLabel && !!o.productUrl),
      buttonLabel: o.buttonLabel || null,
      affiliate: o.source === "wink",
    }));
    const brandKit = video.creatorId ? await storage.getBrandKit(video.creatorId).catch(() => undefined) : undefined;
    const override = await storage.getVideoCarouselOverride(video.id).catch(() => undefined);
    return {
      videoUrl: video.videoUrl,
      products,
      settings: resolveEmbedSettings(brandKit ?? null, override ?? null),
      currency: embedCurrencySymbol(),
    };
  }

  const clipView = (j: { id: string; status: string; progress: number; error?: string }) => ({
    id: j.id, status: j.status, progress: j.progress,
    // The raw ffmpeg text helps nobody reading a toast; the log has it.
    ...(j.status === "failed" ? { error: "The video couldn't be prepared. Please try again in a minute." } : {}),
  });

  app.post("/api/videos/:id/share-clip", async (req, res) => {
    try {
      const ok = await videoEditorOr403(req, res);
      if (!ok) return;
      const { isAllowedVideoUrl, startClipJob } = await import("./shareClip");
      if (!ok.video.videoUrl || !isAllowedVideoUrl(ok.video.videoUrl)) {
        return res.status(409).json({ error: "This video is still being processed. Try again once it has finished." });
      }
      const job = startClipJob(ok.video.id, await shareClipInput(ok.video as any));
      res.json(clipView(job));
    } catch (error) {
      console.error("[ShareClip] start failed:", error);
      res.status(500).json({ error: "Couldn't start preparing the video" });
    }
  });

  app.get("/api/videos/:id/share-clip/:jobId", async (req, res) => {
    const ok = await videoEditorOr403(req, res);
    if (!ok) return;
    const { getClipJob } = await import("./shareClip");
    const job = getClipJob(req.params.jobId);
    if (!job || job.videoId !== ok.video.id) return res.status(404).json({ error: "Start it again" });
    res.json(clipView(job));
  });

  app.get("/api/videos/:id/share-clip/:jobId/file", async (req, res) => {
    const ok = await videoEditorOr403(req, res);
    if (!ok) return;
    const { getClipJob } = await import("./shareClip");
    const job = getClipJob(req.params.jobId);
    if (!job || job.videoId !== ok.video.id || job.status !== "ready") return res.status(404).json({ error: "Not ready" });
    const name = (ok.video.title || "video").replace(/[^\w\- ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "video";
    res.download(job.file, `${name}.mp4`);
  });

  // The latest detection job for a video, with its placements as a review
  // queue: product and brand joined, undecided first, most confident first.
  app.get("/api/videos/:id/detections", async (req, res) => {
    try {
      const ok = await videoEditorOr403(req, res);
      if (!ok) return;
      let job = await storage.getDetectionJobByVideoId(req.params.id);
      if (!job) {
        return res.json({ status: "none", results: [], counts: reviewCounts([]) });
      }
      // A scan runs inside the server process, so a deploy or crash mid-scan
      // left it "processing" forever and the uploader waiting on a spinner.
      // Anything running this long was cut off: say so, once, here.
      {
        const { isStalledScan, SCAN_STALLED_NOTE } = await import("@shared/detectionNotes");
        if (isStalledScan(job)) {
          job = (await storage.updateDetectionJob(job.id, {
            status: "failed", completedAt: new Date(), error: SCAN_STALLED_NOTE,
          } as any)) ?? { ...job, status: "failed", error: SCAN_STALLED_NOTE };
        }
      }

      const results = await storage.getDetectionResults(job.id);
      const enriched = await Promise.all(results.map(async (r) => {
        const product = await storage.getProduct(r.productId);
        const brand = await storage.getBrand(r.brandId);
        return {
          ...r,
          boundingBox: parseBoundingBox(r.boundingBox),
          product: product
            ? { id: product.id, name: product.name, imageUrl: product.imageUrl, price: product.price, productUrl: product.productUrl }
            : null,
          brandName: brand?.name ?? null,
        };
      }));
      res.json({ ...job, results: queueOrder(enriched), counts: reviewCounts(results) });
    } catch (error) {
      res.status(500).json({ error: "Failed to get detection status" });
    }
  });

  // A person's decision on one placement: accept, delete (reject), or send
  // back to pending, optionally correcting when it shows.
  app.patch("/api/videos/:id/detections/:resultId", async (req, res) => {
    try {
      const ok = await videoEditorOr403(req, res);
      if (!ok) return;
      const result = await storage.getDetectionResult(req.params.resultId);
      if (!result || result.videoId !== req.params.id) {
        return res.status(404).json({ error: "Placement not found" });
      }
      if (reviewLocked(result)) {
        return res.status(409).json({
          error: "This placement is already on the carousel. Edit or remove it in the overlay editor.",
        });
      }
      const review = parseReviewRequest(req.body, ok.video.durationSeconds);
      if ("error" in review) return res.status(400).json({ error: review.error });

      const updated = await storage.reviewDetectionResult(result.id, { ...review, reviewedBy: ok.uid });
      res.json({ ...updated, boundingBox: parseBoundingBox(updated?.boundingBox ?? null) });
    } catch (error) {
      res.status(500).json({ error: "Failed to review placement" });
    }
  });

  // Create detection job for a video — runs Gemini AI product detection.
  // Gated: detection triggers paid Gemini vision calls, so only the video's
  // creator (or an admin) may start it. Unauthenticated/foreign callers are
  // rejected before any job is created, and a missing video is a clean 404
  // (not a 500 from the createDetectionJob FK).
  app.post("/api/videos/:id/detections", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const video = await storage.getVideo(req.params.id);
      if (!video) return res.status(404).json({ error: "Video not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && video.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const { brandIds, videoTitle, videoDescription } = req.body;

      const job = await storage.createDetectionJob({
        videoId: req.params.id,
        selectedBrandIds: JSON.stringify(brandIds || []),
        frameSamplingRate: 1,
      });

      // Return immediately so the client can start polling
      res.status(201).json(job);

      // Run Gemini detection asynchronously (server/detectionRunner.ts).
      void runDetectionJob(job, req.params.id, { brandIds, videoTitle, videoDescription }, isBrandInventoryDiscoverable);
    } catch (error) {
      res.status(500).json({ error: "Failed to start detection" });
    }
  });

  // ==================== VIDEO PRODUCT OVERLAYS ====================

  // WINK hotels on videos: search, add to a carousel, and the BOOK NOW redirect.
  registerWinkRoutes(app);
  // A hotel's own booking platform: a preview, admin accounts only.
  registerBookingConnectionRoutes(app);

  app.get("/api/videos/:id/overlays", async (req, res) => {
    try {
      const overlays = await storage.getVideoProductOverlays(req.params.id);
      res.json(overlays);
    } catch {
      res.status(500).json({ error: "Failed to get overlays" });
    }
  });

  /**
   * An inventory product this user may put in a video, as overlay fields.
   * Theirs, or a brand whose inventory is open to discovery (the Marketplace).
   */
  async function inventoryProductFor(uid: string, productId: unknown) {
    if (typeof productId !== "string" || !productId) return null;
    const product = await storage.getProduct(productId);
    if (!product?.brandId) return null;
    const brand = await storage.getBrand(product.brandId);
    if (!brand) return null;
    if (brand.ownerId !== uid && !(await isBrandInventoryDiscoverable(brand.id))) return null;
    return {
      name: product.name,
      productUrl: product.productUrl ?? null,
      imageUrl: product.imageUrl ?? null,
      price: product.price != null ? String(product.price) : null,
      brandName: brand.name ?? null,
    };
  }

  app.post("/api/videos/:id/overlays", async (req, res) => {
    const uid = (req.session as any)?.userId;
    if (!uid) return res.status(401).json({ error: "Not authenticated" });
    const ownerVideo = await storage.getVideo(req.params.id);
    if (!ownerVideo) return res.status(404).json({ error: "Video not found" });
    const overlayActor = await storage.getUser(uid);
    if (!overlayActor?.isAdmin && ownerVideo.creatorId !== uid) return res.status(403).json({ error: "Forbidden" });
    try {
      let { name, productUrl, imageUrl, price, brandName } = req.body;
      const { buttonLabel, position, startTime, endTime, source, productId } = req.body;
      // Only the editorial login types a link (canAddFreeLinks). Everyone else
      // names an inventory product, and its link, price and picture come from
      // the brand's own row, never from the request.
      if (!canAddFreeLinks(overlayActor)) {
        const picked = await inventoryProductFor(uid, productId);
        if (!picked) {
          return res.status(403).json({ error: "Choose a product from a brand's inventory. Adding your own link is only on the MTRLZD editorial account." });
        }
        ({ name, productUrl, imageUrl, price, brandName } = picked);
      }
      if (!name) return res.status(400).json({ error: "name is required" });
      const link = normaliseLinkUrl(productUrl);
      if (productUrl && !link) return res.status(400).json({ error: "That link doesn't look like a web address" });
      const overlay = await storage.createVideoProductOverlay({
        videoId: req.params.id,
        productId: productId ?? null,
        name,
        productUrl: link,
        imageUrl: imageUrl ?? null,
        price: price ?? null,
        // Derived, not asked for. The typed price stays the display label; this
        // is the chargeable amount, and parsePriceToCents refuses anything that
        // is not unambiguously one number — see server/inVideoCheckout.ts.
        priceCents: parsePriceToCents(price),
        currency: getPlatformCurrency(),
        brandName: brandName ?? null,
        // Blank means "use the video's setting", not an empty button.
        buttonLabel: typeof buttonLabel === "string" && buttonLabel.trim() ? buttonLabel.trim().slice(0, 24) : null,
        position: position ?? "bottom",
        startTime: String(startTime ?? "0"),
        endTime: endTime != null ? String(endTime) : null,
        source: source ?? "manual",
      });
      res.status(201).json(overlay);
    } catch {
      res.status(500).json({ error: "Failed to create overlay" });
    }
  });

  app.patch("/api/videos/:id/overlays/:overlayId", async (req, res) => {
    const uid = (req.session as any)?.userId;
    if (!uid) return res.status(401).json({ error: "Not authenticated" });
    const ownerVideo = await storage.getVideo(req.params.id);
    if (!ownerVideo) return res.status(404).json({ error: "Video not found" });
    const overlayActor = await storage.getUser(uid);
    if (!overlayActor?.isAdmin && ownerVideo.creatorId !== uid) return res.status(403).json({ error: "Forbidden" });
    try {
      const id = parseInt(req.params.overlayId, 10);
      const { position, startTime, endTime, name, productUrl, imageUrl, price, brandName, buttonLabel } = req.body;
      const update: Record<string, unknown> = {};
      if (position !== undefined) update.position = position;
      if (startTime !== undefined) update.startTime = String(startTime);
      if (endTime !== undefined) update.endTime = endTime != null ? String(endTime) : null;
      // Placement, timing and button text are anyone's to change; what the
      // product IS (name, link, price, picture) only the editorial login edits.
      const editsProduct = [name, productUrl, imageUrl, price, brandName].some((v) => v !== undefined);
      if (editsProduct && !canAddFreeLinks(overlayActor)) {
        return res.status(403).json({ error: "Only the product's placement, timing and button text can be changed here." });
      }
      if (name !== undefined) update.name = name;
      if (productUrl !== undefined) {
        const link = normaliseLinkUrl(productUrl);
        if (productUrl && !link) return res.status(400).json({ error: "That link doesn't look like a web address" });
        update.productUrl = link;
      }
      if (imageUrl !== undefined) update.imageUrl = imageUrl;
      if (price !== undefined) {
        update.price = price;
        /**
         * priceCents follows the label, exactly as it does on create.
         *
         * It did not, and priceCents is the only thing the Buy button and the
         * in-video checkout read — the typed price is a display label. So
         * editing an overlay to add a price updated what was written on the
         * card and left it unbuyable, which looks identical to the feature
         * being broken. Clearing the price clears both.
         */
        update.priceCents = parsePriceToCents(price);
        update.currency = getPlatformCurrency();
      }
      if (brandName !== undefined) update.brandName = brandName;
      if (buttonLabel !== undefined) {
        update.buttonLabel =
          typeof buttonLabel === "string" && buttonLabel.trim() ? buttonLabel.trim().slice(0, 24) : null;
      }
      const updated = await storage.updateVideoProductOverlay(id, update as any);
      if (!updated) return res.status(404).json({ error: "Overlay not found" });
      res.json(updated);
    } catch {
      res.status(500).json({ error: "Failed to update overlay" });
    }
  });

  app.delete("/api/videos/:id/overlays/:overlayId", async (req, res) => {
    const uid = (req.session as any)?.userId;
    if (!uid) return res.status(401).json({ error: "Not authenticated" });
    const ownerVideo = await storage.getVideo(req.params.id);
    if (!ownerVideo) return res.status(404).json({ error: "Video not found" });
    const overlayActor = await storage.getUser(uid);
    if (!overlayActor?.isAdmin && ownerVideo.creatorId !== uid) return res.status(403).json({ error: "Forbidden" });
    try {
      const id = parseInt(req.params.overlayId, 10);
      await storage.deleteVideoProductOverlay(id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to delete overlay" });
    }
  });

  // Add ACCEPTED placements to the carousel. Pending and rejected ones never
  // become overlays; each accepted one is claimed before its overlay is made,
  // so importing twice (or concurrently) cannot duplicate it.
  app.post("/api/videos/:id/overlays/import-detections", async (req, res) => {
    const ok = await videoEditorOr403(req, res);
    if (!ok) return;
    try {
      // The latest scan only: what the review screen shows is what gets added.
      // Reading every scan of the video brought back accepted placements from
      // an older scan that nobody could see any more.
      const job = await storage.getDetectionJobByVideoId(req.params.id);
      const results = job ? importable(await storage.getDetectionResults(job.id)) : [];
      // A product already on this video's carousel from an earlier scan is not
      // added twice; its placement is still marked done.
      const onCarousel = new Set(
        (await storage.getVideoProductOverlays(req.params.id))
          .filter((o: any) => o.source === "ai" && o.productId)
          .map((o: any) => o.productId as string),
      );
      const created = [];
      for (const r of results) {
        if (!(await storage.claimDetectionImport(r.id))) continue;
        if (r.productId && onCarousel.has(r.productId)) continue;
        try {
          const product = r.productId ? await storage.getProduct(r.productId) : null;
          const brand = product?.brandId ? await storage.getBrand(product.brandId) : null;
          const overlay = await storage.createVideoProductOverlay({
            videoId: req.params.id,
            productId: r.productId,
            name: product?.name ?? "Detected Product",
            productUrl: product?.productUrl ?? null,
            imageUrl: product?.imageUrl ?? null,
            price: product?.price ?? null,
            // Same derivation as the manual path, so an AI-detected product is
            // buyable on the same terms — and refused on the same terms.
            priceCents: parsePriceToCents(product?.price ?? null),
            currency: getPlatformCurrency(),
            brandName: brand?.name ?? null,
            position: (req.body?.position ?? "bottom") as any,
            startTime: r.startTime ?? "0",
            // An end at or before the start means no timing was found (older
            // metadata-only scans stored 0 to 0): show it for the whole video.
            endTime: r.endTime != null && Number(r.endTime) > Number(r.startTime ?? 0) ? r.endTime : null,
            source: "ai",
          });
          created.push(overlay);
          if (r.productId) onCarousel.add(r.productId);
        } catch (err) {
          // Give the claim back so the next import retries this placement.
          await storage.releaseDetectionImport(r.id);
          throw err;
        }
      }
      res.json(created);
    } catch {
      res.status(500).json({ error: "Failed to import detections" });
    }
  });

  // ==================== VIDEO PUBLISH ROUTES ====================

  // Publish a video and generate embed code
  app.post("/api/videos/:id/publish", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const video = await storage.getVideo(req.params.id);
      if (!video) {
        return res.status(404).json({ error: "Video not found" });
      }
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && video.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const { widgetConfig } = req.body;
      
      // Generate embed code with UTM tracking
      const baseUrl = process.env.APP_URL || req.headers.origin || publicOrigin(req);
      const embedCode = generateEmbedCode(video.id, baseUrl, widgetConfig);

      // Create publish record
      const publishRecord = await storage.createVideoPublishRecord({
        videoId: video.id,
        embedCode,
        widgetConfig: widgetConfig ? JSON.stringify(widgetConfig) : null,
      });

      // Publish — through the transcode gate: a Bunny video still encoding
      // parks as "processing" and the webhook completes the promotion.
      {
        const { bunnyPublishGate } = await import("./bunnyService");
        await storage.updateVideo(video.id, { status: await bunnyPublishGate(video.videoUrl) });
      }

      res.json({
        embedCode: publishRecord.embedCode,
        embedCodeMinified: publishRecord.embedCodeMinified,
        utmCode: publishRecord.baseUtmCode,
        publishedAt: publishRecord.publishedAt,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to publish video" });
    }
  });

  // Get published video embed info
  app.get("/api/videos/:id/publish", async (req, res) => {
    try {
      const publishRecord = await storage.getVideoPublishRecord(req.params.id);
      if (!publishRecord) {
        return res.json({ published: false });
      }
      res.json({ published: true, ...publishRecord });
    } catch (error) {
      res.status(500).json({ error: "Failed to get publish info" });
    }
  });

  // ==================== AFFILIATE INVITATION ROUTES ====================

  // Get affiliate invitations sent by current user
  app.get("/api/affiliates/invitations", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const invitations = await storage.getAffiliateInvitations(user.id);
      res.json(invitations);
    } catch (error) {
      res.status(500).json({ error: "Failed to get affiliate invitations" });
    }
  });

  // Send affiliate invitation
  app.post("/api/affiliates/invite", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      
      const validatedData = insertAffiliateInvitationSchema.omit({ inviterId: true }).parse(req.body);
      const invitation = await storage.createAffiliateInvitation({
        ...validatedData,
        inviterId: user.id,
      });

      // Email the invitee with their accept link (carries the invite token so
      // they can accept via POST /api/affiliates/accept/:token), then mark "sent".
      if (isEmailConfigured()) {
        try {
          const acceptUrl = `${publicOrigin(req)}/affiliate/accept/${invitation.inviteToken}`;
          await sendAffiliateInvitationEmail({
            affiliateName: invitation.affiliateName,
            affiliateEmail: invitation.email,
            inviterName: user.displayName,
            commissionRate: invitation.commissionRate,
            message: invitation.message,
            acceptUrl,
          });
          await storage.updateAffiliateInvitationStatus(invitation.id, "sent");
        } catch (emailErr) {
          console.error("Affiliate invitation email failed:", emailErr);
        }
      }

      res.status(201).json(invitation);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create affiliate invitation" });
    }
  });

  // Bulk invite affiliates via CSV
  app.post("/api/affiliates/invite/bulk", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      const { invitations } = req.body;
      if (!Array.isArray(invitations) || invitations.length === 0) {
        return res.status(400).json({ error: "No invitations provided" });
      }

      if (invitations.length > 200) {
        return res.status(400).json({ error: "Maximum 200 invitations per batch" });
      }

      const validatedInvitations = invitations.map((inv: any) => ({
        inviterId: user.id,
        affiliateName: inv.affiliateName,
        email: inv.email,
        commissionRate: inv.commissionRate || "10.00",
        message: inv.message,
      }));

      const created = await storage.createAffiliateInvitationsBulk(validatedInvitations);

      // Email each invitee with their own accept link (best-effort per row).
      if (isEmailConfigured()) {
        for (const inv of created) {
          try {
            const acceptUrl = `${publicOrigin(req)}/affiliate/accept/${inv.inviteToken}`;
            await sendAffiliateInvitationEmail({
              affiliateName: inv.affiliateName,
              affiliateEmail: inv.email,
              inviterName: user.displayName,
              commissionRate: inv.commissionRate,
              message: inv.message,
              acceptUrl,
            });
            await storage.updateAffiliateInvitationStatus(inv.id, "sent");
          } catch (emailErr) {
            console.error(`Affiliate invitation email failed for ${inv.email}:`, emailErr);
          }
        }
      }

      res.status(201).json({ created: created.length, invitations: created });
    } catch (error) {
      res.status(500).json({ error: "Failed to bulk create affiliate invitations" });
    }
  });

  // Is a publisher invitation still open? Checked when the accept page opens.
  // Answers only valid / used / not found: never the invitee's email.
  app.get("/api/affiliates/accept/:token", async (req, res) => {
    try {
      const invitation = await storage.getAffiliateInvitationByToken(req.params.token);
      if (!invitation) return res.json({ valid: false, reason: "not_found" });
      if (invitation.status !== "pending" && invitation.status !== "sent") {
        return res.json({ valid: false, reason: "used" });
      }
      res.json({ valid: true });
    } catch {
      res.status(500).json({ error: "Failed to check invitation" });
    }
  });

  // Accept affiliate invitation (for affiliate login)
  app.post("/api/affiliates/accept/:token", async (req, res) => {
    try {
      const invitation = await storage.getAffiliateInvitationByToken(req.params.token);
      if (!invitation) {
        return res.status(404).json({ error: "Invitation not found" });
      }

      if (invitation.status !== "pending" && invitation.status !== "sent") {
        return res.status(400).json({ error: "Invitation already processed" });
      }

      // The invitee sets their own password (arriving via a valid invite token
      // means the email is verified). No more hardcoded/unhashed passwords.
      const { password } = req.body ?? {};
      if (!password || String(password).length < 6) {
        return res.status(400).json({ error: "A password of at least 6 characters is required" });
      }
      const existing = await storage.getUserByEmail(invitation.email);
      if (existing) {
        return res.status(409).json({ error: "An account with this email already exists. Please sign in." });
      }

      const affiliateUser = await storage.createUser({
        username: `affiliate_${invitation.email.split("@")[0]}_${Date.now()}`,
        password: await hashPassword(password),
        email: invitation.email,
        displayName: invitation.affiliateName,
        role: "affiliate",
        emailVerified: true,
      } as any);

      await storage.updateAffiliateInvitationStatus(invitation.id, "accepted", affiliateUser.id);

      res.json({ success: true, user: sanitizeUser(affiliateUser) });
    } catch (error) {
      console.error("Affiliate accept error:", error);
      res.status(500).json({ error: "Failed to accept invitation" });
    }
  });

  // ==================== CAMPAIGN AFFILIATES ROUTES ====================

  // Get affiliates for a video campaign
  app.get("/api/videos/:id/affiliates", async (req, res) => {
    try {
      // Commission rates, tracking codes and earnings: the video's creator or
      // an admin only (this was open to anyone).
      if (!(await videoEditorOr403(req, res))) return;
      const affiliates = await storage.getCampaignAffiliates(req.params.id);
      res.json(affiliates);
    } catch (error) {
      res.status(500).json({ error: "Failed to get campaign affiliates" });
    }
  });

  // Add affiliate to video campaign
  app.post("/api/videos/:id/affiliates", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const validatedData = insertCampaignAffiliateSchema.parse({
        videoId: req.params.id,
        ...req.body,
      });

      const video = await storage.getVideo(req.params.id);
      if (!video) {
        return res.status(404).json({ error: "Video not found" });
      }
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && video.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const assignment = await storage.createCampaignAffiliate(validatedData);

      // Generate personalized embed code for affiliate
      const baseUrl = process.env.APP_URL || req.headers.origin || publicOrigin(req);
      const embedCode = generateAffiliateEmbedCode(video.id, assignment.utmCode!, baseUrl);
      await storage.updateCampaignAffiliateStats(assignment.id, { embedCode });

      res.status(201).json({ ...assignment, embedCode });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to add affiliate to campaign" });
    }
  });

  // Get campaigns for affiliate user
  app.get("/api/affiliates/campaigns", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const campaigns = await storage.getCampaignAffiliatesByUser(user.id);
      res.json(campaigns);
    } catch (error) {
      res.status(500).json({ error: "Failed to get affiliate campaigns" });
    }
  });

  // ==================== GLOBAL VIDEO LIBRARY ROUTES ====================

  /** Whether this user may browse the whole library (see canBrowseLibrary). */
  async function libraryAccess(user: { id: string; role?: string | null; isAdmin?: boolean | null }) {
    const paid = user.role === "brand" && !user.isAdmin ? await storage.hasPaidPublishingFee(user.id) : false;
    return canBrowseLibrary(user, paid);
  }

  // What the library page should show: the library, or the way to unlock it.
  app.get("/api/library/access", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      res.json({ canBrowse: await libraryAccess(user), fee: LICENSE_FEE });
    } catch (error) {
      res.status(500).json({ error: "Failed to check library access" });
    }
  });

  /**
   * Send the owner of an unpaid listing to Stripe Checkout for the $49 fee.
   * The amount is the server's constant; nothing about price comes from the
   * request. Publishing happens in confirm-checkout or the webhook, never here.
   */
  async function startListingCheckout(req: any, user: { id: string; role?: string | null; email?: string | null; stripeCustomerId?: string | null }, listing: { id: string }, videoTitle: string | null | undefined) {
    const origin = publicOrigin(req);
    const back = listingReturnPath(user.role);
    const session = await stripeService.createPlatformFeeCheckout({
      amountCents: Math.round(LICENSE_FEE * 100),
      currency: getPlatformCurrency(),
      productName: videoTitle ? `Global Video Library listing: ${videoTitle}`.slice(0, 250) : "Global Video Library listing",
      customerId: user.stripeCustomerId ?? null,
      customerEmail: user.email ?? null,
      successUrl: `${origin}${back}?listing=${encodeURIComponent(listing.id)}&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${origin}${back}?listing_cancelled=1`,
      metadata: { purpose: LISTING_CHECKOUT_PURPOSE, listingId: listing.id, userId: user.id },
      // Collapses a double click into one session; a later retry gets a new one.
      idempotencyKey: `library-listing-${listing.id}-${Math.floor(Date.now() / 60_000)}`,
    });
    await storage.updateGlobalVideoListing(listing.id, { publishStatus: "pending_payment" });
    return session.url;
  }

  // Get all published listings in global library
  app.get("/api/library", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      const category = req.query.category as string | undefined;
      const all = await storage.getGlobalVideoListings(category);
      // Creators, and brands that haven't paid a $49 publishing fee yet, only get
      // their own listings back (any status, so the import sheet can say
      // "Listed" or offer to finish an unpaid one). Everyone else sees the paid
      // listings, never someone else's abandoned checkout.
      const listings = (await libraryAccess(user))
        ? all.filter((l) => l.publishStatus === "published" || l.creatorId === user.id)
        : all.filter((l) => l.creatorId === user.id);
      
      // Enrich with video details
      const enrichedListings = await Promise.all(
        listings.map(async (listing) => {
          const video = await storage.getVideo(listing.videoId);
          const creator = await storage.getUser(listing.creatorId);
          return {
            ...listing,
            video,
            creator: creator ? { displayName: creator.displayName, avatarUrl: creator.avatarUrl } : null,
          };
        })
      );
      
      res.json(enrichedListings);
    } catch (error) {
      res.status(500).json({ error: "Failed to get library listings" });
    }
  });

  // Add video to global library (creator pays listing fee)
  app.post("/api/library/list", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      const validatedData = insertGlobalVideoLibrarySchema.parse({
        ...req.body,
        creatorId: user.id,
      });

      const video = await storage.getVideo(validatedData.videoId);
      if (!video || video.creatorId !== user.id) {
        return res.status(404).json({ error: "Video not found or not owned by user" });
      }

      // Check if already listed
      const existingListing = await storage.getGlobalVideoListingByVideo(validatedData.videoId);
      if (existingListing) {
        return res.status(400).json({ error: "Video already listed in library" });
      }

      // ── Pay with wallet tokens ────────────────────────────────────────────
      // Balance is pre-checked BEFORE the listing row is created so the common
      // "not enough tokens" case doesn't leave an orphan listing behind (which
      // would then block a retry via the "already listed" check above). The
      // pre-check is advisory only — the authoritative check is inside the
      // transaction in spendTokens(); losing that race just means the listing
      // exists unpublished and can be retried via /api/library/:id/pay-with-tokens.
      const payWithTokens = req.body?.payWith === "tokens";
      if (payWithTokens) {
        const required = tokensForFee(LICENSE_FEE);
        if (required === null) {
          return res.status(409).json({
            error: "This listing fee cannot be paid with tokens",
            detail: `Fee of ${LICENSE_FEE} is not a whole multiple of the token value`,
          });
        }
        const balance = await storage.getTokenBalance(user.id);
        if (balance < required) {
          return res.status(402).json({ error: "Insufficient tokens", balance, required });
        }

        const tokenListing = await storage.createGlobalVideoListing(validatedData);
        const spend = await spendTokens(storage, {
          userId: user.id,
          tokens: required,
          reason: "spend_library_listing",
          spendRefType: "global_video_listing",
          spendRefId: tokenListing.id,
          description: "Global Video Library listing fee",
        });
        if (!spend.ok) {
          return res.status(402).json({
            error: "Token payment failed",
            reason: spend.error,
            listingId: tokenListing.id,
            detail: "The listing was saved unpublished. Retry with POST /api/library/:id/pay-with-tokens",
          });
        }

        const published = await storage.updateGlobalVideoListing(tokenListing.id, {
          publishStatus: "published",
          listedAt: new Date(),
        });
        // No paymentIntent key: a token listing has no PaymentIntent and must NOT
        // be routed through /confirm-payment, which would 402 on the Stripe check.
        return res.status(201).json({
          listing: published ?? tokenListing,
          paidWith: "tokens",
          tokensSpent: required,
          balanceAfter: spend.balanceAfter,
        });
      }

      if (req.body?.payWith === "card") {
        const cardListing = await storage.createGlobalVideoListing(validatedData);
        const checkoutUrl = await startListingCheckout(req, user, cardListing, video.title);
        return res.status(201).json({ listing: cardListing, checkoutUrl });
      }

      const listing = await storage.createGlobalVideoListing(validatedData);

      // Create Stripe payment intent for listing fee.
      // Currency omitted on purpose → falls back to getPlatformCurrency() ("usd").
      const paymentIntent = await stripeService.createPaymentIntent(
        LICENSE_FEE,
        undefined,
        { listingId: listing.id, userId: user.id, type: "library_listing" }
      );

      await storage.updateGlobalVideoListing(listing.id, {
        stripePaymentIntentId: paymentIntent.id,
        publishStatus: "pending_payment",
      });

      res.status(201).json({
        listing,
        paymentIntent: {
          clientSecret: paymentIntent.client_secret,
          amount: paymentIntent.amount,
        },
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error("Failed to create library listing:", error);
      res.status(500).json({ error: "Failed to create library listing" });
    }
  });

  // Confirm library listing payment. Must be the listing's owner, and the payment
  // is verified against Stripe — never trust the client to say it paid.
  app.post("/api/library/:id/confirm-payment", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const listing = await storage.getGlobalVideoListing(req.params.id);
      if (!listing) {
        return res.status(404).json({ error: "Listing not found" });
      }
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && listing.creatorId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      // The listing's PaymentIntent was recorded when the listing was created;
      // confirm with Stripe that it actually succeeded before publishing.
      if (!listing.stripePaymentIntentId) {
        return res.status(400).json({ error: "No payment on record for this listing" });
      }
      const intent = await stripeService.retrievePaymentIntent(listing.stripePaymentIntentId);
      if (!intent || intent.status !== "succeeded") {
        return res.status(402).json({ error: "Payment not completed" });
      }

      await storage.updateGlobalVideoListing(listing.id, {
        publishStatus: "published",
        listedAt: new Date(),
      });

      res.json({ success: true, listing: await storage.getGlobalVideoListing(listing.id) });
    } catch (error) {
      res.status(500).json({ error: "Failed to confirm payment" });
    }
  });

  // Pay an EXISTING unpaid listing by card (a token attempt that failed, or a
  // checkout that was closed before paying). Owner only.
  app.post("/api/library/:id/card-checkout", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const listing = await storage.getGlobalVideoListing(req.params.id);
      if (!listing) return res.status(404).json({ error: "Listing not found" });
      if (listing.creatorId !== user.id) return res.status(403).json({ error: "Forbidden" });
      if (listing.publishStatus === "published") return res.status(400).json({ error: "Listing already published" });
      const video = await storage.getVideo(listing.videoId);
      res.json({ checkoutUrl: await startListingCheckout(req, user, listing, video?.title) });
    } catch (error) {
      console.error("Library card checkout error:", error);
      res.status(500).json({ error: "Couldn't start the card payment" });
    }
  });

  // Back from Stripe Checkout: publish the listing if, and only if, Stripe says
  // this session paid the full fee for this listing. The webhook does the same
  // check, so a closed tab still ends with the listing live.
  app.post("/api/library/:id/confirm-checkout", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const listing = await storage.getGlobalVideoListing(req.params.id);
      if (!listing) return res.status(404).json({ error: "Listing not found" });
      if (listing.creatorId !== sessionUserId) return res.status(403).json({ error: "Forbidden" });
      if (listing.publishStatus === "published") return res.json({ success: true, listing, alreadyPaid: true });

      const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "";
      if (!sessionId.startsWith("cs_")) return res.status(400).json({ error: "Missing checkout session" });
      const session = await stripeService.retrieveCheckoutSession(sessionId);
      const check = checkListingCheckout(session, listing, {
        amountCents: Math.round(LICENSE_FEE * 100),
        currency: getPlatformCurrency(),
      });
      if (!check.ok) return res.status(402).json({ error: "Payment not completed", reason: check.reason });

      const published = await storage.updateGlobalVideoListing(listing.id, {
        publishStatus: "published",
        listedAt: new Date(),
        ...(check.paymentIntentId ? { stripePaymentIntentId: check.paymentIntentId } : {}),
      });
      res.json({ success: true, listing: published, paidWith: "card" });
    } catch (error) {
      console.error("Library checkout confirm error:", error);
      res.status(500).json({ error: "Couldn't confirm the payment" });
    }
  });

  // Pay an EXISTING unpublished listing with wallet tokens. Owner only — the
  // wallet debited is always the session user's, never a client-supplied id.
  // Exists so a token payment that failed midway through /api/library/list is
  // retryable instead of leaving the listing permanently stuck.
  app.post("/api/library/:id/pay-with-tokens", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const listing = await storage.getGlobalVideoListing(req.params.id);
      if (!listing) return res.status(404).json({ error: "Listing not found" });
      // Deliberately NOT admin-overridable: an admin must not spend someone
      // else's tokens. Owner only.
      if (listing.creatorId !== sessionUserId) return res.status(403).json({ error: "Forbidden" });
      if (listing.publishStatus === "published") {
        return res.status(400).json({ error: "Listing already published" });
      }

      const required = tokensForFee(LICENSE_FEE);
      if (required === null) {
        return res.status(409).json({ error: "This listing fee cannot be paid with tokens" });
      }

      const spend = await spendTokens(storage, {
        userId: sessionUserId,
        tokens: required,
        reason: "spend_library_listing",
        spendRefType: "global_video_listing",
        spendRefId: listing.id,
        description: "Global Video Library listing fee",
      });

      if (!spend.ok && spend.error === "duplicate_spend") {
        // Already paid for on a previous attempt — publish and report success.
        const published = await storage.updateGlobalVideoListing(listing.id, {
          publishStatus: "published",
          listedAt: listing.listedAt ?? new Date(),
        });
        return res.json({ success: true, listing: published, paidWith: "tokens", alreadyPaid: true });
      }
      if (!spend.ok) {
        return res.status(402).json({
          error: "Token payment failed",
          reason: spend.error,
          ...(spend.error === "insufficient_tokens"
            ? { balance: spend.balance, required: spend.required }
            : {}),
        });
      }

      const published = await storage.updateGlobalVideoListing(listing.id, {
        publishStatus: "published",
        listedAt: new Date(),
      });
      res.json({
        success: true,
        listing: published,
        paidWith: "tokens",
        tokensSpent: required,
        balanceAfter: spend.balanceAfter,
      });
    } catch (error) {
      console.error("Library token payment error:", error);
      res.status(500).json({ error: "Failed to pay with tokens" });
    }
  });

  // ==================== PLAYLIST ROUTES ====================

  // Get current user's playlists (with item count)
  app.get("/api/playlists", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const userPlaylists = await storage.getUserPlaylists(user.id);
      // Attach item counts
      const withCounts = await Promise.all(userPlaylists.map(async (pl) => {
        const items = await storage.getPlaylistItems(pl.id);
        return { ...pl, itemCount: items.length };
      }));
      res.json(withCounts);
    } catch {
      res.status(500).json({ error: "Failed to get playlists" });
    }
  });

  // Create a new playlist
  app.post("/api/playlists", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const validated = insertPlaylistSchema.parse({ ...req.body, userId: user.id });
      const pl = await storage.createPlaylist(validated);
      res.status(201).json(pl);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      res.status(500).json({ error: "Failed to create playlist" });
    }
  });

  // Get a playlist with enriched items
  app.get("/api/playlists/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const pl = await storage.getPlaylist(Number(req.params.id));
      if (!pl || pl.userId !== user.id) return res.status(404).json({ error: "Playlist not found" });
      const items = await storage.getPlaylistItems(pl.id);
      const enriched = await Promise.all(items.map(async (item) => {
        const listing = await storage.getGlobalVideoListing(item.listingId);
        const video = listing ? await storage.getVideo(listing.videoId) : null;
        const creator = listing ? await storage.getUser(listing.creatorId) : null;
        return {
          ...item,
          listing: listing ? { ...listing, video, creator: creator ? { displayName: creator.displayName, avatarUrl: creator.avatarUrl } : null } : null,
        };
      }));
      res.json({ ...pl, items: enriched });
    } catch {
      res.status(500).json({ error: "Failed to get playlist" });
    }
  });

  // Add videos to a playlist
  app.post("/api/playlists/:id/items", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      const pl = await storage.getPlaylist(Number(req.params.id));
      if (!pl || pl.userId !== user.id) return res.status(404).json({ error: "Playlist not found" });
      // A playlist is priced PER VIDEO, and it is priced ONCE. Adding videos after
      // it has been paid for is buying 100 licenses for the price of 1: the token
      // path debits at /checkout and the card path sizes its PaymentIntent there
      // too, and neither can be re-run afterwards (checkout 400s on a published
      // playlist), so the extra videos would simply be free. The contents are
      // frozen from the moment money is committed.
      if (isPlaylistLocked(pl.status)) {
        return res.status(409).json({ error: playlistLockedMessage(pl.status), status: pl.status });
      }
      const { listingIds, utmSource, utmMedium, utmCampaign, utmContent } = req.body;
      if (!Array.isArray(listingIds) || listingIds.length === 0) {
        return res.status(400).json({ error: "listingIds must be a non-empty array" });
      }
      const items = listingIds.map((listingId: string) => ({
        playlistId: pl.id,
        listingId,
        utmSource: utmSource || null,
        utmMedium: utmMedium || "video",
        utmCampaign: utmCampaign || pl.name,
        utmContent: utmContent || null,
      }));
      const created = await storage.addPlaylistItems(items);
      res.status(201).json(created);
    } catch {
      res.status(500).json({ error: "Failed to add items to playlist" });
    }
  });

  // Delete a playlist
  app.delete("/api/playlists/:id", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      await storage.deletePlaylist(Number(req.params.id), user.id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to delete playlist" });
    }
  });

  // Remove a single item from a playlist (owner or admin only)
  app.delete("/api/playlists/:id/items/:itemId", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const playlistId = Number(req.params.id);
      const playlist = await storage.getPlaylist(playlistId);
      if (!playlist) return res.status(404).json({ error: "Playlist not found" });
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && playlist.userId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      // Symmetrical with the add guard. Removing a video from a paid playlist would
      // shrink it below what was charged, and — because /checkout is keyed on the
      // playlist id and cannot be re-run — leave a permanent add/remove channel for
      // swapping the published contents after payment. Admins are exempt: a takedown
      // of infringing content must not be blocked by a billing rule.
      if (!actor?.isAdmin && isPlaylistLocked(playlist.status)) {
        return res.status(409).json({ error: playlistLockedMessage(playlist.status), status: playlist.status });
      }
      await storage.removePlaylistItem(Number(req.params.itemId), playlistId, playlist.userId);
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to remove item" });
    }
  });

  // ── Playlist checkout (create Stripe payment intent) ──────────────────

  /**
   * Update a playlist's APPEARANCE.
   *
   * ── Why this is not blocked when the playlist is published ────────────────
   * isPlaylistLocked exists because a playlist is priced PER VIDEO and paid for
   * once: adding items after payment would be free licenses. That reasoning is
   * about CONTENTS, and none of it applies to a border color.
   *
   * Locking styling would in fact break the main case for having it — a
   * publisher embeds the playlist, looks at it on their own site, and wants the
   * frame a shade darker. Refusing that would mean re-licensing every video to
   * change a corner radius.
   *
   * So: contents freeze on payment, appearance never does. This route accepts
   * ONLY styling fields, so it cannot be used to reach the columns that lock.
   */
  app.patch("/api/playlists/:id/style", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const playlistId = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(playlistId)) return res.status(400).json({ error: "Invalid playlist id" });

      const playlist = await storage.getPlaylist(playlistId);
      if (!playlist) return res.status(404).json({ error: "Playlist not found" });
      if (playlist.userId !== sessionUserId) {
        // Not 403 — a stranger should not learn that this id exists.
        return res.status(404).json({ error: "Playlist not found" });
      }

      /**
       * Sanitise BEFORE storing, not only when rendering.
       *
       * The embed sanitises on the way out, so a hostile value could never
       * reach a page. Storing it anyway would leave a payload sitting in the
       * database waiting for the next reader that forgets — and would make the
       * row lie about what the publisher will actually see.
       */
      const clean = sanitisePlaylistStyle(styleFromPlaylist(req.body ?? {}));

      const updated = await storage.updatePlaylist(playlistId, clean as any);
      res.json(updated);
    } catch (error) {
      console.error("Playlist style update error:", error);
      res.status(500).json({ error: "Failed to save playlist styling" });
    }
  });

  /** The resolved styling for one playlist, for the editor's preview. */
  app.get("/api/playlists/:id/style", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const playlistId = Number.parseInt(req.params.id, 10);
      const playlist = await storage.getPlaylist(playlistId);
      if (!playlist || playlist.userId !== sessionUserId) {
        return res.status(404).json({ error: "Playlist not found" });
      }
      res.json(resolvePlaylistStyle(playlist as any));
    } catch (error) {
      res.status(500).json({ error: "Failed to load playlist styling" });
    }
  });

  app.post("/api/playlists/:id/checkout", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      const playlistId = Number(req.params.id);
      const playlist = await storage.getPlaylist(playlistId);
      if (!playlist) return res.status(404).json({ error: "Playlist not found" });
      if (playlist.userId !== user.id) return res.status(403).json({ error: "Forbidden" });
      if (playlist.status === "published") return res.status(400).json({ error: "Playlist already published" });

      const items = await storage.getPlaylistItems(playlistId);
      if (items.length === 0) return res.status(400).json({ error: "Playlist has no videos" });

      // createPaymentIntent takes MAJOR UNITS (it multiplies by 100 internally).
      // This previously passed cents, which billed 100x — 4,500 for one video.
      // Playlist curation is charged per video at LICENSE_FEE_PER_VIDEO ($49).
      const totalAmount = items.length * LICENSE_FEE_PER_VIDEO;

      // ── Pay with wallet tokens ────────────────────────────────────────────
      // Curation is PER VIDEO, so a 5-video playlist costs 5 tokens. There is no
      // partial-token spend: the wallet deals in whole $49 units.
      if (req.body?.payWith === "tokens") {
        const perVideo = tokensForFee(LICENSE_FEE_PER_VIDEO);
        if (perVideo === null) {
          return res.status(409).json({
            error: "This curation fee cannot be paid with tokens",
            detail: `Per-video fee of ${LICENSE_FEE_PER_VIDEO} is not a whole multiple of the token value`,
          });
        }
        const required = perVideo * items.length;

        const spend = await spendTokens(storage, {
          userId: user.id,
          tokens: required,
          reason: "spend_playlist",
          spendRefType: "playlist",
          spendRefId: String(playlistId),
          description: `Playlist curation, ${items.length} video(s)`,
        });

        if (!spend.ok && spend.error === "insufficient_tokens") {
          return res.status(402).json({
            error: "Insufficient tokens",
            balance: spend.balance,
            required: spend.required,
            videoCount: items.length,
          });
        }
        if (!spend.ok && spend.error !== "duplicate_spend") {
          return res.status(400).json({ error: "Token payment failed", reason: spend.error });
        }
        if (!spend.ok && spend.error === "duplicate_spend") {
          // Already paid for on a previous attempt — but re-verify the playlist
          // hasn't GROWN since. If updatePlaylist failed after the debit committed
          // the playlist stays "draft" (and therefore unlocked), so videos could be
          // added and this path re-run to publish them all for the original price.
          // The card path guards exactly this by comparing the PaymentIntent amount.
          const paidEntry = await storage.getTokenLedgerEntryBySpendRef("playlist", String(playlistId));
          const paidFor = paidEntry ? Math.abs(paidEntry.deltaTokens) : 0;
          if (required > paidFor) {
            return res.status(409).json({
              error: "Playlist has more videos than were paid for",
              paidForTokens: paidFor,
              requiredTokens: required,
              videoCount: items.length,
            });
          }
        }
        // Safe to fall through: either we just debited, or the existing debit
        // covers the current video count. Publishing is idempotent.

        const tokenEmbedCode = buildPlaylistEmbedCode(playlistId, user.id);
        const publishedPlaylist = await storage.updatePlaylist(playlistId, {
          status: "published",
          embedCode: tokenEmbedCode,
          publishedAt: new Date(),
          licenseFeeTotal: totalAmount.toFixed(2),
        });

        return res.json({
          playlist: publishedPlaylist,
          embedCode: tokenEmbedCode,
          paidWith: "tokens",
          tokensSpent: spend.ok ? required : 0,
          alreadyPaid: !spend.ok,
          videoCount: items.length,
          // No clientSecret: nothing to confirm, the playlist is already published.
        });
      }

      // Currency omitted on purpose → falls back to getPlatformCurrency() ("usd").
      const paymentIntent = await stripeService.createPaymentIntent(totalAmount, undefined, {
        playlistId: String(playlistId),
        userId: user.id,
        videoCount: String(items.length),
      });

      const updated = await storage.updatePlaylist(playlistId, {
        status: "pending_payment",
        stripePaymentIntentId: paymentIntent.id,
        licenseFeeTotal: totalAmount.toFixed(2),
      });

      res.json({
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        totalCents: Math.round(totalAmount * 100),
        // `total` is the platform-currency amount. Kept alongside the legacy
        // `totalEur` alias so any client still reading the old field keeps working.
        total: totalAmount.toFixed(2),
        totalEur: totalAmount.toFixed(2),
        videoCount: items.length,
        playlist: updated,
      });
    } catch (err) {
      console.error("Playlist checkout error:", err);
      res.status(500).json({ error: "Failed to create payment intent" });
    }
  });

  // ── Confirm playlist payment → publish + generate embed code ──────────
  app.post("/api/playlists/:id/confirm-payment", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      const playlistId = Number(req.params.id);
      const playlist = await storage.getPlaylist(playlistId);
      if (!playlist) return res.status(404).json({ error: "Playlist not found" });
      if (playlist.userId !== user.id) return res.status(403).json({ error: "Forbidden" });
      if (playlist.status === "published") return res.status(400).json({ error: "Already published" });

      // PRE-EXISTING REVENUE BUG, fixed here alongside the token path: this
      // endpoint used to publish unconditionally — it never read
      // stripePaymentIntentId and never called Stripe — so any owner could POST
      // /checkout then /confirm-payment and publish for free. Adding a token gate
      // next to an already-open door would have been decoration, so the card
      // branch is verified the same way /api/library/:id/confirm-payment is
      // (routes.ts, retrievePaymentIntent + status === "succeeded").
      //
      // NOTE FOR THE CLIENT: playlists paid by CARD now require a real succeeded
      // PaymentIntent. There is no card UI in client/src today (nothing consumes
      // the returned clientSecret), so in practice the token path is the working
      // publish path until that UI lands.
      if (!playlist.stripePaymentIntentId) {
        return res.status(400).json({ error: "No payment on record for this playlist" });
      }
      const intent = await stripeService.retrievePaymentIntent(playlist.stripePaymentIntentId);
      if (!intent || intent.status !== "succeeded") {
        return res.status(402).json({ error: "Payment not completed" });
      }
      // Items can be added between /checkout and /confirm-payment. Without this,
      // an 8-video playlist could be published against a 1-video PaymentIntent.
      const confirmItems = await storage.getPlaylistItems(playlistId);
      const expectedCents = Math.round(confirmItems.length * LICENSE_FEE_PER_VIDEO * 100);
      if (intent.amount < expectedCents) {
        return res.status(402).json({
          error: "Payment does not cover the current playlist",
          paidCents: intent.amount,
          requiredCents: expectedCents,
          videoCount: confirmItems.length,
        });
      }

      const embedCode = buildPlaylistEmbedCode(playlistId, user.id);

      const updated = await storage.updatePlaylist(playlistId, {
        status: "published",
        embedCode,
        publishedAt: new Date(),
      });

      res.json({ playlist: updated, embedCode });
    } catch (err) {
      console.error("Confirm payment error:", err);
      res.status(500).json({ error: "Failed to confirm payment" });
    }
  });

  // ==================== VIDEO LICENSE PURCHASE ROUTES ====================

  // Purchase license for a video from global library
  app.post("/api/library/:id/purchase", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      const listing = await storage.getGlobalVideoListing(req.params.id);
      if (!listing || listing.publishStatus !== "published") {
        return res.status(404).json({ error: "Listing not found or not available" });
      }

      // The publisher's rate is the platform's to set, never the publisher's:
      // this used to take `commissionRate` from the request body (23 Oct 2026),
      // and that rate later overrides theirs on every sale from this licence.
      const cfg = resolveFeeConfig(await storage.getPlatformSettings());
      const { activeOverride } = await import("./partners");
      const commissionRate = userRateOr(activeOverride(user, new Date()), cfg.publisherPct).toFixed(2);

      const purchase = await storage.createVideoLicensePurchase({
        globalListingId: listing.id,
        affiliateId: user.id,
        licenseFee: listing.licenseFee,
        commissionRate,
      });

      // Create Stripe payment intent.
      // Currency omitted on purpose → falls back to getPlatformCurrency() ("usd").
      const paymentIntent = await stripeService.createPaymentIntent(
        Number(listing.licenseFee),
        undefined,
        { purchaseId: purchase.id, userId: user.id, type: "license_purchase" }
      );

      // PRE-EXISTING BUG, fixed here: the PaymentIntent id was never written back
      // onto the purchase (insertVideoLicensePurchaseSchema omits it), so
      // purchase.stripePaymentIntentId was always NULL and
      // /api/purchases/:id/confirm-payment hard-failed with "No payment on record
      // for this purchase" — i.e. a license purchase could never complete.
      // /api/library/list already persisted its intent id; this path did not.
      await storage.updateVideoLicensePurchaseStatus(purchase.id, "pending", paymentIntent.id);

      res.status(201).json({
        purchase,
        paymentIntent: {
          clientSecret: paymentIntent.client_secret,
          amount: paymentIntent.amount,
        },
      });
    } catch (error) {
      console.error("Failed to create license purchase:", error);
      res.status(500).json({ error: "Failed to create license purchase" });
    }
  });

  // Confirm license purchase payment. Must be the buyer, and the payment is
  // verified against Stripe — previously any anonymous caller could mark any
  // purchase "paid" with a client-supplied id, i.e. free licenses.
  app.post("/api/purchases/:id/confirm-payment", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const purchase = await storage.getVideoLicensePurchase(req.params.id);
      if (!purchase) {
        return res.status(404).json({ error: "Purchase not found" });
      }
      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && purchase.affiliateId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      // Verify against Stripe using the intent recorded on the purchase, not
      // whatever id the client sent.
      if (!purchase.stripePaymentIntentId) {
        return res.status(400).json({ error: "No payment on record for this purchase" });
      }
      const intent = await stripeService.retrievePaymentIntent(purchase.stripePaymentIntentId);
      if (!intent || intent.status !== "succeeded") {
        return res.status(402).json({ error: "Payment not completed" });
      }

      await storage.updateVideoLicensePurchaseStatus(purchase.id, "paid", purchase.stripePaymentIntentId);

      // Get listing and video for embed code generation
      const listing = await storage.getGlobalVideoListing(purchase.globalListingId);
      if (listing) {
        const baseUrl = process.env.APP_URL || req.headers.origin || publicOrigin(req);
        const embedCode = generateAffiliateEmbedCode(listing.videoId, purchase.utmCode!, baseUrl);
        
        // Update purchase with embed code
        const updatedPurchase = await storage.getVideoLicensePurchase(purchase.id);
        if (updatedPurchase) {
          // Also increment license count
          await storage.updateGlobalVideoListing(listing.id, {
            totalLicenses: (listing.totalLicenses || 0) + 1,
          });
        }
        
        res.json({ 
          success: true, 
          purchase: updatedPurchase,
          embedCode,
          utmCode: purchase.utmCode,
        });
      } else {
        res.json({ success: true, purchase: await storage.getVideoLicensePurchase(purchase.id) });
      }
    } catch (error) {
      res.status(500).json({ error: "Failed to confirm payment" });
    }
  });

  // Get affiliate's purchased licenses
  app.get("/api/affiliates/licenses", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const purchases = await storage.getVideoLicensePurchases(user.id);
      res.json(purchases);
    } catch (error) {
      res.status(500).json({ error: "Failed to get licenses" });
    }
  });

  // ==================== STRIPE ROUTES ====================

  // Get Stripe publishable key
  app.get("/api/stripe/config", async (req, res) => {
    try {
      const publishableKey = await getStripePublishableKey();
      res.json({ publishableKey });
    } catch (error) {
      res.status(500).json({ error: "Failed to get Stripe config" });
    }
  });

  // Create Stripe Connect account for affiliate payouts
  app.post("/api/stripe/connect/create", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      if (user.stripeConnectAccountId) {
        return res.json({ accountId: user.stripeConnectAccountId });
      }

      // A brand connects in order to SELL through in-video checkout, which needs
      // the `card_payments` capability as well as `transfers`. Publishers only
      // ever receive money, so they stay transfers-only and are asked for less
      // verification. Requested at creation because adding a capability later
      // means a second round of onboarding for the brand.
      const forSelling = user.role === "brand" || req.body?.forSelling === true;
      const account = await stripeService.createConnectAccount(user.email, user.id, forSelling);
      await storage.updateUser(user.id, { stripeConnectAccountId: account.id } as any);

      res.json({ accountId: account.id, forSelling });
    } catch (error) {
      res.status(500).json({ error: "Failed to create connect account" });
    }
  });

  // Create onboarding link for Stripe Connect
  app.post("/api/stripe/connect/onboarding", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const user = await storage.getUser(sessionUserId);
      if (!user || !user.stripeConnectAccountId) {
        return res.status(400).json({ error: "No connect account found" });
      }

      // REPLIT_DOMAINS was the only reference to it left in the codebase and it is
      // not set on this deployment (Vercel front end, Railway API), so this
      // produced "https://undefined/affiliate/settings" — Stripe's hosted
      // onboarding then had nowhere to return the creator to, and nobody could
      // finish connecting an account. Use the same convention as every other
      // redirect in this file.
      const baseUrl =
        process.env.APP_URL || req.headers.origin || publicOrigin(req);
      const accountLink = await stripeService.createConnectAccountLink(
        user.stripeConnectAccountId,
        `${baseUrl}/affiliate/settings`,
        `${baseUrl}/affiliate/settings?onboarded=true`
      );

      res.json({ url: accountLink.url });
    } catch (error) {
      res.status(500).json({ error: "Failed to create onboarding link" });
    }
  });

  // Get Stripe Connect account status
  app.get("/api/stripe/connect/status", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      if (!user.stripeConnectAccountId) {
        return res.json({ connected: false, onboarded: false });
      }

      const account = await stripeService.getConnectAccount(user.stripeConnectAccountId);
      // Same gate as the account.updated webhook (handleAccountUpdated) so the
      // status endpoint and the webhook agree on when an account is onboarded.
      //
      // `charges_enabled` is deliberately NOT required, and requiring it was a bug
      // that made this unsatisfiable. createConnectAccount requests the `transfers`
      // capability only — correctly, because money flows platform -> creator and a
      // creator never accepts card payments through us. charges_enabled reflects
      // whether the account can PROCESS charges, which needs `card_payments`, so on
      // a transfers-only account it stays false forever. Every affiliate therefore
      // stayed un-onboarded and executePayouts skipped all of them.
      //
      // What actually matters for being paid: Stripe will accept a transfer and
      // the creator can be paid out to their bank.
      const isOnboarded = account.payouts_enabled && account.details_submitted;

      // Selling readiness is separate: accepting a card needs `card_payments`,
      // which Stripe verifies on its own schedule. Read here as well as in the
      // webhook so a brand that never received the webhook can still see the
      // truth by opening the page.
      const canSell = !!account.charges_enabled;

      if (isOnboarded && !user.stripeConnectOnboarded) {
        await storage.updateUser(user.id, { stripeConnectOnboarded: true } as any);
      }
      if (canSell !== !!user.stripeConnectChargesEnabled) {
        await storage.updateUser(user.id, { stripeConnectChargesEnabled: canSell } as any);
      }

      res.json({
        connected: true,
        onboarded: isOnboarded,
        /** Can this account ACCEPT payments — required for in-video checkout. */
        canSell,
        accountId: user.stripeConnectAccountId,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to get connect status" });
    }
  });

  // ==================== USER PROFILE ROUTES ====================

  // Get user profile
  app.get("/api/profile", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const profile = await storage.getUserProfile(user.id);
      res.json(profile || { userId: user.id });
    } catch (error) {
      res.status(500).json({ error: "Failed to get profile" });
    }
  });

  // Update user profile
  app.put("/api/profile", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const validated = insertUserProfileSchema.partial().parse(req.body);
      const profile = await storage.updateUserProfile(user.id, validated);
      // The photo saved here is the one the sidebar, the phone menu and every
      // creator card show, and those read the account's avatar, not this
      // profile row. Until 17 Nov 2026 a new photo never reached them.
      const { avatarFromProfileMedia } = await import("./profileAvatar");
      const avatar = avatarFromProfileMedia(validated, user.avatarUrl ?? null);
      if (avatar !== undefined) await storage.updateUser(user.id, { avatarUrl: avatar } as any);
      res.json(profile);
    } catch (error) {
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  // ==================== TOKEN WALLET ROUTES ====================
  //
  // 1 token = $49 of PREPAID PLATFORM CREDIT. TOKENS ARE NEVER CASHABLE — see the
  // module doc at the top of server/wallet.ts for the full statement and for the
  // cash path (commissions → payouts → Stripe transfers) these routes do not touch.
  //
  // Every route below is session-authenticated and scoped to the CALLER'S OWN
  // wallet: the userId passed to the wallet is always `req.session.userId`, never
  // anything from the request body, params or query. Admin overrides are the only
  // exception and they live behind requireAdmin.

  // Wallet balance + full ledger history for the signed-in user.
  app.get("/api/wallet", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const entries = await storage.getTokenLedger(sessionUserId);
      const summary = summarizeLedger(entries);
      // Exact per-row value from ONE FIFO replay: a credit is worth its own grant
      // price, a debit is worth the lots it retired. Derived rather than read off
      // usd_value_cents so the rows sum to `balanceUsdCents` to the cent, even
      // when a spend straddled a reprice and its unit price had to be rounded.
      const rowValues = ledgerRowValues(entries);
      res.json({
        ...summary,
        // Per-row USD value is the row's OWN captured value, never today's price.
        entries: entries.map((e) => ({
          id: e.id,
          deltaTokens: e.deltaTokens,
          reason: e.reason,
          usdValueCents: e.usdValueCents,
          rowUsdCents: rowValues.get(e.id) ?? Math.abs(e.deltaTokens) * e.usdValueCents,
          description: e.description,
          attributionMethod: e.attributionMethod,
          sourceBrandId: e.sourceBrandId,
          attributedVideoId: e.attributedVideoId,
          spendRefType: e.spendRefType,
          spendRefId: e.spendRefId,
          createdAt: e.createdAt,
        })),
      });
    } catch (error) {
      console.error("Wallet read error:", error);
      res.status(500).json({ error: "Failed to get wallet" });
    }
  });

  // Balance-only view, for badges and dashboard tiles.
  app.get("/api/wallet/summary", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const entries = await storage.getTokenLedger(sessionUserId);
      res.json(summarizeLedger(entries));
    } catch (error) {
      res.status(500).json({ error: "Failed to get wallet summary" });
    }
  });

  /**
   * Subsidise the caller's own monthly subscription fee with tokens.
   *
   * Mechanism: a NEGATIVE Stripe customer balance transaction — a credit Stripe
   * drains automatically at the next invoice finalization. Not a coupon (recurs,
   * needs promo-code plumbing) and not a discounted price (forks the price
   * catalog). See stripeService.applyCustomerCreditCents for the sign warning.
   *
   * THIS HANDLER IS A THIN ADAPTER ON PURPOSE. All of the money logic — the
   * debit-then-Stripe ordering, the idempotency reuse rules and the compensating
   * refund that used to be an unbounded mint — lives in
   * server/subscriptionSubsidy.ts, behind injected dependencies, so the
   * Stripe-failure branch is reachable from a unit test instead of only from a
   * live Stripe outage. See tests/unit/wallet-subsidy-refund.test.ts.
   *
   * `idempotencyKey` is REQUIRED: (spend_ref_type, spend_ref_id) is UNIQUE, so a
   * double-submit with the same key returns the original result instead of
   * debiting twice. It is namespaced by user id so keys cannot collide across
   * accounts.
   */
  app.post("/api/wallet/subsidise-subscription", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      const body = z.object({
        tokens: z.number().int().positive().max(50),
        idempotencyKey: z.string().min(8).max(128),
      }).parse(req.body);

      if (!user.stripeCustomerId) {
        return res.status(400).json({
          error: "No billing account on file. Please subscribe first.",
        });
      }

      const result = await applyTokenSubsidy(
        {
          store: storage,
          applyCustomerCredit: (customerId, cents, description, key, metadata) =>
            stripeService.applyCustomerCreditCents(customerId, cents, description, key, metadata),
        },
        {
          // ALWAYS the session user — never anything from the body.
          userId: sessionUserId,
          stripeCustomerId: user.stripeCustomerId,
          tokens: body.tokens,
          idempotencyKey: body.idempotencyKey,
        },
      );

      switch (result.outcome) {
        case "applied":
          return res.json({
            success: true,
            tokensSpent: result.tokensSpent,
            creditCents: result.creditCents,
            balanceAfter: result.balanceAfter,
            stripeBalanceTxnId: result.stripeBalanceTxnId,
          });
        case "already_applied":
          return res.json({
            success: true,
            alreadyApplied: true,
            tokensSpent: result.tokensSpent,
            creditCents: result.creditCents,
            stripeBalanceTxnId: result.stripeBalanceTxnId,
          });
        case "already_refunded":
          // 409, not 200: this key is spent. The client rotates its key on this
          // code, which turns the refusal back into a retry the user can make.
          return res.status(409).json({
            error: "That attempt failed and your tokens were already refunded. Please try again. It will start a fresh application.",
            code: "spend_already_refunded",
            walletEntryId: result.walletEntryId,
            tokensRefunded: result.tokensRefunded,
          });
        case "key_conflict":
          return res.status(409).json({
            error: "This idempotency key was already used for a different number of tokens.",
            code: "idempotency_key_conflict",
            tokensOnRecord: result.tokensOnRecord,
          });
        case "insufficient_tokens":
          return res.status(402).json({
            error: "Insufficient tokens",
            balance: result.balance,
            required: result.required,
          });
        case "spend_failed":
          return res.status(400).json({ error: "Token spend failed", reason: result.reason });
        case "stripe_failed":
          return res.status(502).json({
            error: "Could not apply the credit with Stripe",
            tokensRefunded: result.tokensRefunded,
            walletEntryId: result.walletEntryId,
          });
      }
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Wallet subsidy error:", error);
      res.status(500).json({ error: "Failed to apply tokens" });
    }
  });

  // ==================== CREATOR REWARDS ROUTES (RETIRED) ====================
  //
  // creator_rewards is superseded by the token wallet above. Nothing has ever
  // written to it (createCreatorReward had zero callers), so these two readers
  // return [] / zeroes and exist only so the legacy client page keeps rendering
  // while it is repointed at /api/wallet.
  //
  // POST /api/rewards/:id/redeem HAS BEEN DELETED. It called
  // storage.redeemCreatorReward, an `UPDATE ... SET status = 'redeemed'` whose
  // WHERE clause had no predicate on the current status — so two concurrent
  // redeems of the same reward both "succeeded". That is exactly the double-spend
  // this wallet exists to prevent, and it had no client caller. Spending now
  // happens at the point of purchase, not as a standalone redeem.

  // Get creator rewards
  app.get("/api/rewards", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const rewards = await storage.getCreatorRewards(user.id);
      res.json(rewards);
    } catch (error) {
      res.status(500).json({ error: "Failed to get rewards" });
    }
  });

  // Get creator rewards summary
  app.get("/api/rewards/summary", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }
      const summary = await storage.getCreatorRewardsSummary(user.id);
      res.json(summary);
    } catch (error) {
      res.status(500).json({ error: "Failed to get rewards summary" });
    }
  });

  // POST /api/rewards/:id/redeem intentionally REMOVED — see the note above.

  // ==================== PUBLIC CONTACT FORM ====================

  app.post("/api/contact", async (req, res) => {
    try {
      const schema = z.object({
        firstName: z.string().min(1).max(100),
        surname: z.string().min(1).max(100),
        email: z.string().email(),
        role: z.enum(["creator", "brand", "publisher"]),
        igHandle: z.string().min(1).max(60),
        message: z.string().min(1).max(200),
      });
      const data = schema.parse(req.body);
      if (isEmailConfigured()) {
        await sendContactEnquiryEmail(data);
      }
      res.json({ success: true });
    } catch (err: any) {
      if (err?.name === "ZodError") {
        return res.status(400).json({ error: "Invalid form data", details: err.errors });
      }
      console.error("Contact form error:", err);
      res.status(500).json({ error: "Failed to send enquiry" });
    }
  });

  // ==================== ADMIN ROUTES ====================

  async function requireAdmin(req: any, res: any, next: any) {
    const userId = req.session?.userId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const user = await storage.getUser(userId);
    if (!user) return res.status(401).json({ error: "User not found" });
    if (!user.isAdmin) return res.status(403).json({ error: "Admin access required" });
    req.user = user;
    next();
  }

  // Guard user-scoped resources (payouts, commission ledgers): the caller must be
  // authenticated and either the owner (session user === the :param user id) or an
  // admin. `paramName` is the route param holding the target user/affiliate id.
  function requireSelfOrAdmin(paramName: string) {
    return async (req: any, res: any, next: any) => {
      const userId = req.session?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "User not found" });
      if (!canAccessUserResource(user, req.params[paramName])) {
        return res.status(403).json({ error: "Forbidden" });
      }
      req.user = user;
      next();
    };
  }

  // ==================== MAILBOX ====================

  // Fetch the raw source rows for a user's role and build the role-aware,
  // time-sorted mailbox feed. Shared by the notifications + unread-count routes
  // so the badge and the page always agree.
  async function loadMailboxNotifications(user: { id: string; role: string }) {
    const sources: MailboxSources = {};

    if (user.role === "affiliate") {
      sources.pubNotifs = await storage.getPublisherNotifications(user.id);
    } else if (user.role === "creator") {
      sources.outreaches = await storage.getBrandOutreachesByCreator(user.id) as any;
    } else if (user.role === "brand") {
      const { db } = await import("./db");
      const { creatorInvitations, brands: brandsTable } = await import("@shared/schema");
      const { eq, desc } = await import("drizzle-orm");
      const userBrands = await db.select().from(brandsTable).where(eq(brandsTable.ownerId, user.id));
      if (userBrands.length > 0) {
        const rows = await db.select().from(creatorInvitations)
          .where(eq(creatorInvitations.brandId, userBrands[0].id))
          .orderBy(desc(creatorInvitations.invitedAt))
          .limit(10);
        // `creator_invitations` timestamps its rows as `invitedAt`; expose it as
        // `createdAt` for the shared mailbox mapper.
        sources.invites = rows.map((inv) => ({ ...inv, createdAt: inv.invitedAt })) as any;
      }
    }

    return buildNotifications(user.role, sources);
  }

  // Get notifications from real platform activity
  app.get("/api/mailbox/notifications", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      const notifications = await loadMailboxNotifications(user);
      res.json(notifications);
    } catch (error) {
      console.error("Mailbox error:", error);
      res.json([]);
    }
  });

  // Unread count for the nav badge — mirrors the aggregate feed exactly so the
  // badge and the page never disagree across roles.
  app.get("/api/mailbox/unread-count", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      const notifications = await loadMailboxNotifications(user);
      res.json({ count: countUnread(notifications) });
    } catch (error) {
      console.error("Mailbox unread-count error:", error);
      res.json({ count: 0 });
    }
  });

  // Mark a single mailbox item read. Only `pub-<n>` (publisher_notifications)
  // has a persistable read flag; `outreach-`/`invite-` items are computed from
  // business state, so marking them is a no-op the client can safely fire.
  app.patch("/api/mailbox/notifications/:id/read", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const parsed = parseMailboxId(req.params.id);
      if (!parsed) return res.status(400).json({ error: "Invalid notification id" });

      if (parsed.source !== "pub" || parsed.numericId === undefined) {
        // Computed read-state (outreach/invitation) — nothing persistable.
        return res.json({ ok: true, persisted: false });
      }

      const notification = await storage.getPublisherNotification(parsed.numericId);
      if (!notification) return res.status(404).json({ error: "Notification not found" });

      const actor = await storage.getUser(sessionUserId);
      if (!actor?.isAdmin && notification.affiliateId !== sessionUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      await storage.markPublisherNotificationRead(parsed.numericId);
      res.json({ ok: true, persisted: true });
    } catch (error) {
      console.error("Mailbox mark-read error:", error);
      res.status(500).json({ error: "Failed to mark read" });
    }
  });

  // Mark all of the current user's persistable notifications read. Only the
  // affiliate publisher_notifications source has a real read flag; for other
  // roles this is a harmless no-op so the client can always call it.
  app.post("/api/mailbox/read-all", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });

      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      let updated = 0;
      if (user.role === "affiliate") {
        const pubNotifs = await storage.getPublisherNotifications(user.id);
        for (const pn of pubNotifs) {
          if (!(pn.isRead ?? false)) {
            await storage.markPublisherNotificationRead(pn.id);
            updated++;
          }
        }
      }
      res.json({ ok: true, updated });
    } catch (error) {
      console.error("Mailbox read-all error:", error);
      res.status(500).json({ error: "Failed to mark all read" });
    }
  });

  // ==================== ADMIN ROUTES ====================

  // ── Admin: token wallet override ──────────────────────────────────────────
  //
  // First-touch attribution (server/wallet.ts) is OUR rule, not the client's, and
  // it is a business call — so it has to be correctable by a human. Correcting it
  // means APPENDING two rows, never editing the original:
  //
  //     POST /api/admin/wallet/revoke  { userId: <wrong creator>, tokens: 1, note }
  //     POST /api/admin/wallet/grant   { userId: <right creator>, tokens: 1, note }
  //
  // Both go through the same locked, balance-re-verified path as a user spend, so
  // an override can never drive a balance negative. The one-token-per-brand unique
  // index only constrains `brand_conversion` rows, so the corrective pair inserts
  // cleanly beside the original mint and the audit trail stays intact.

  // Read any user's wallet (admin, read-only).
  app.get("/api/admin/wallet/:userId", requireAdmin, async (req, res) => {
    try {
      const entries = await storage.getTokenLedger(req.params.userId);
      res.json({ userId: req.params.userId, ...summarizeLedger(entries), entries });
    } catch (error) {
      res.status(500).json({ error: "Failed to read wallet" });
    }
  });

  app.post("/api/admin/wallet/grant", requireAdmin, async (req, res) => {
    try {
      const body = z.object({
        userId: z.string().min(1),
        tokens: z.number().int().positive().max(50),
        // Required, not optional: an unexplained grant of platform credit is not
        // something the ledger should be able to represent.
        note: z.string().min(3).max(500),
      }).parse(req.body);

      const target = await storage.getUser(body.userId);
      if (!target) return res.status(404).json({ error: "User not found" });

      const result = await creditTokens(storage, {
        userId: body.userId,
        tokens: body.tokens,
        reason: "admin_grant",
        description: "Admin grant / attribution override",
        adminNote: `${body.note} (by admin ${(req as any).user?.id})`,
      });
      if (!result.ok) return res.status(400).json({ error: "Grant failed", reason: result.error });

      console.log(`[Wallet] Admin ${(req as any).user?.id} granted ${body.tokens} token(s) to ${body.userId}`);
      res.json({ success: true, entry: result.entry, balanceAfter: result.balanceAfter });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Admin wallet grant error:", error);
      res.status(500).json({ error: "Failed to grant tokens" });
    }
  });

  app.post("/api/admin/wallet/revoke", requireAdmin, async (req, res) => {
    try {
      const body = z.object({
        userId: z.string().min(1),
        tokens: z.number().int().positive().max(50),
        note: z.string().min(3).max(500),
      }).parse(req.body);

      const result = await revokeTokens(storage, {
        userId: body.userId,
        tokens: body.tokens,
        description: "Admin revoke / attribution override",
        adminNote: `${body.note} (by admin ${(req as any).user?.id})`,
      });

      if (!result.ok) {
        if (result.error === "insufficient_tokens") {
          // The wrongly-credited user already spent it. The non-negative balance
          // invariant is absolute, so this is refused rather than forced through —
          // recovering already-consumed value is a business action, not a ledger edit.
          return res.status(409).json({
            error: "Cannot revoke: balance would go negative (tokens already spent)",
            balance: result.balance,
            required: result.required,
          });
        }
        return res.status(400).json({ error: "Revoke failed", reason: result.error });
      }

      console.log(`[Wallet] Admin ${(req as any).user?.id} revoked ${body.tokens} token(s) from ${body.userId}`);
      res.json({ success: true, entry: result.entry, balanceAfter: result.balanceAfter });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      console.error("Admin wallet revoke error:", error);
      res.status(500).json({ error: "Failed to revoke tokens" });
    }
  });

  // Admin dashboard overview stats
  app.get("/api/admin/dashboard", requireAdmin, async (req, res) => {
    try {
      const { db } = await import("./db");
      const { users, videos, brands, campaigns, brandSubscriptions } = await import("@shared/schema");
      const { sql, count } = await import("drizzle-orm");

      const [userCount] = await db.select({ count: count() }).from(users);
      const [videoCount] = await db.select({ count: count() }).from(videos);
      const [brandCount] = await db.select({ count: count() }).from(brands);
      const [campaignCount] = await db.select({ count: count() }).from(campaigns);

      // Count by role
      const roleCounts = await db.select({
        role: users.role,
        count: count(),
      }).from(users).groupBy(users.role);

      // Active subscriptions
      const [activeSubCount] = await db.select({ count: count() })
        .from(brandSubscriptions)
        .where(sql`${brandSubscriptions.status} = 'active'`);

      res.json({
        totalUsers: userCount?.count ?? 0,
        totalVideos: videoCount?.count ?? 0,
        totalBrands: brandCount?.count ?? 0,
        totalCampaigns: campaignCount?.count ?? 0,
        activeSubscriptions: activeSubCount?.count ?? 0,
        usersByRole: Object.fromEntries(roleCounts.map(r => [r.role, r.count])),
      });
    } catch (error) {
      console.error("Admin dashboard error:", error);
      res.status(500).json({ error: "Failed to load dashboard stats" });
    }
  });

  // Admin user list
  // ==================== ADMIN CRM (client, 22 Nov 2026) ====================
  // One table of every account with its type, status, admin notes, free
  // trial, videos, views, sales and revenue, and each partner's activity.

  app.get("/api/admin/crm", requireAdmin, async (_req, res) => {
    try {
      const { crmReport } = await import("./crm");
      res.json(await crmReport());
    } catch (error) {
      console.error("Admin CRM error:", error);
      res.status(500).json({ error: "Failed to load the CRM" });
    }
  });

  /** Admin: the company, the notes and Archived on one account. */
  app.patch("/api/admin/crm/:userId", requireAdmin, async (req, res) => {
    try {
      const body = req.body ?? {};
      const fields: { company?: string; notes?: string; archived?: boolean } = {};
      if (typeof body.company === "string") fields.company = body.company.slice(0, 120);
      if (typeof body.notes === "string") fields.notes = body.notes.slice(0, 4000);
      if (typeof body.archived === "boolean") fields.archived = body.archived;
      if (Object.keys(fields).length === 0) return res.status(400).json({ error: "Nothing to save" });
      const { setCrmFields } = await import("./crm");
      const ok = await setCrmFields(req.params.userId, fields);
      if (!ok) return res.status(404).json({ error: "Account not found" });
      res.json({ ok: true });
    } catch (error) {
      console.error("Admin CRM save error:", error);
      res.status(500).json({ error: "Failed to save" });
    }
  });

  /** Admin: switch a partner's status on (restarts the 60 days) or off. */
  app.post("/api/admin/crm/:userId/partner-status", requireAdmin, async (req, res) => {
    try {
      if (typeof req.body?.active !== "boolean") return res.status(400).json({ error: "active must be true or false" });
      const { setPartnerActive } = await import("./crm");
      const ok = await setPartnerActive(req.params.userId, req.body.active);
      if (!ok) return res.status(404).json({ error: req.body.active ? "This account has no partner deal" : "This account has no partner deal, or its partner status is already off" });
      res.json({ ok: true, active: req.body.active });
    } catch (error) {
      console.error("Admin partner status error:", error);
      res.status(500).json({ error: "Failed to save" });
    }
  });

  app.get("/api/admin/users", requireAdmin, async (req, res) => {
    try {
      const { db } = await import("./db");
      const { users } = await import("@shared/schema");
      const { desc } = await import("drizzle-orm");

      const allUsers = await db.select({
        id: users.id,
        username: users.username,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        isAdmin: users.isAdmin,
        sampleStats: users.sampleStats,
        freeAccess: users.freeAccess,
        /* So the client can see at a glance who converts, and when. A free
           account with no date is a permanent comp; one with a date is a
           festival account that starts paying on it. */
        freeAccessUntil: users.freeAccessUntil,
        emailVerified: users.emailVerified,
        createdAt: users.createdAt,
        commissionRateOverride: users.commissionRateOverride,
        commissionOverrideUntil: users.commissionOverrideUntil,
        stripeConnectAccountId: users.stripeConnectAccountId,
        stripeConnectOnboarded: users.stripeConnectOnboarded,
      }).from(users).orderBy(desc(users.createdAt));

      res.json(allUsers);
    } catch (error) {
      console.error("Admin users error:", error);
      res.status(500).json({ error: "Failed to load users" });
    }
  });

  // Admin: view/adjust platform fee & commission defaults
  app.get("/api/admin/settings/fees", requireAdmin, async (_req, res) => {
    try {
      res.json(resolveFeeConfig(await storage.getPlatformSettings()));
    } catch (error) {
      console.error("Get fee settings error:", error);
      res.status(500).json({ error: "Failed to load fee settings" });
    }
  });

  app.patch("/api/admin/settings/fees", requireAdmin, async (req, res) => {
    try {
      const patch: Record<string, string | null> = {};
      for (const key of ["marketplaceFeePct", "creatorPct", "publisherPct"] as const) {
        if (!(key in (req.body ?? {}))) continue;
        const raw = req.body[key];
        if (raw === null || raw === "") { patch[key] = null; continue; }
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > 100) {
          return res.status(400).json({ error: `Invalid ${key}: must be 0–100` });
        }
        patch[key] = n.toFixed(2);
      }
      const saved = await storage.updatePlatformSettings(patch);
      res.json(resolveFeeConfig(saved));
    } catch (error) {
      console.error("Update fee settings error:", error);
      res.status(500).json({ error: "Failed to update fee settings" });
    }
  });

  // Admin: approve a pending commission (makes it eligible for payout)
  app.post("/api/admin/commissions/:id/approve", requireAdmin, async (req, res) => {
    try {
      // Only pending -> approved is allowed. Without this guard a reversed/paid/rejected row
      // could be flipped back to approved and re-paid by the payout engine.
      const existing = await storage.getCommissionTransaction(req.params.id);
      if (!existing) return res.status(404).json({ error: "Commission not found" });
      if (existing.status !== "pending") {
        return res.status(409).json({ error: `Commission is ${existing.status} and cannot be approved` });
      }

      const updated = await storage.updateCommissionTransactionStatus(req.params.id, "approved");
      if (!updated) return res.status(404).json({ error: "Commission not found" });

      // Notify the affiliate that their commission was approved (best-effort).
      if (isEmailConfigured()) {
        try {
          const affiliate = await storage.getUser(updated.affiliateId);
          if (affiliate?.email) {
            await sendCommissionApprovedEmail({
              affiliateName: affiliate.displayName,
              affiliateEmail: affiliate.email,
              commissionAmount: formatMoney(updated.commissionAmount),
              saleAmount: formatMoney(updated.saleAmount),
              commissionRate: updated.commissionRate,
            });
          }
        } catch (emailErr) {
          console.error("Commission approved email failed:", emailErr);
        }
      }

      res.json(updated);
    } catch (error) {
      console.error("Approve commission error:", error);
      res.status(500).json({ error: "Failed to approve commission" });
    }
  });

  // Admin: list commissions by status (default "pending"), enriched with the
  // affiliate's name/email and sorted newest-first — drives the Money Ops
  // commissions table and the payout-run preview.
  app.get("/api/admin/commissions", requireAdmin, async (req, res) => {
    try {
      const status = String(req.query.status ?? "pending");
      const rows = await storage.getCommissionsByStatus(status);

      // Enrich each row with the affiliate's display name/email (batched lookups).
      const affiliateIds = Array.from(new Set(rows.map(r => r.affiliateId)));
      const affiliates = new Map<string, { displayName: string; email: string }>();
      await Promise.all(affiliateIds.map(async (id) => {
        const u = await storage.getUser(id);
        if (u) affiliates.set(id, { displayName: u.displayName, email: u.email });
      }));

      const enriched = rows
        .map(r => ({
          ...r,
          affiliateName: affiliates.get(r.affiliateId)?.displayName ?? "Unknown affiliate",
          affiliateEmail: affiliates.get(r.affiliateId)?.email ?? "",
        }))
        .sort((a, b) => {
          const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return tb - ta;
        });

      res.json(enriched);
    } catch (error) {
      console.error("Admin commissions error:", error);
      res.status(500).json({ error: "Failed to load commissions" });
    }
  });

  /**
   * Admin: what each brand owes in marketplace fees, ready to invoice.
   *
   * The fee is recorded per verified store order (server/feeAccruals.ts) rather
   * than collected automatically, because Materialized is not in the payment
   * path for a sale on a brand's own storefront — there is no Stripe
   * application fee to take. This endpoint is what turns that record into a
   * bill: pick a period, read the total per brand, raise the invoice.
   *
   * `?from=`/`?to=` are ISO dates. Voided (refunded) rows are already excluded.
   * Results are grouped per currency as well as per brand — summing cents
   * across currencies would be meaningless.
   */
  /**
   * Plan allowances — the numbers the overage job prices from.
   *
   * These ARE the product decision the client owes ("how many videos and views
   * each tier includes"): once a row exists the monthly job measures against
   * it, recording only, until billing_enabled is flipped after a reviewed
   * dry-run month. Bounds are sanity rails, not policy.
   */
  app.get("/api/admin/allowances", requireAdmin, async (_req, res) => {
    try {
      res.json(await storage.getPlanAllowances());
    } catch (error) {
      console.error("Allowances read error:", error);
      res.status(500).json({ error: "Failed to load allowances" });
    }
  });

  app.patch("/api/admin/allowances/:plan", requireAdmin, async (req, res) => {
    try {
      const plan = req.params.plan;
      if (!isPlanKey(plan)) {
        return res.status(400).json({ error: `plan must be one of: ${PLAN_KEYS.join(", ")}` });
      }
      const intOrNull = (v: unknown, name: string, max: number): number | null => {
        if (v == null || v === "") return null;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0 || n > max) {
          throw new Error(`${name} must be a whole number between 0 and ${max}`);
        }
        return n;
      };
      let a;
      try {
        a = {
          plan,
          includedVideos: intOrNull(req.body?.includedVideos, "includedVideos", 100000),
          includedViews: intOrNull(req.body?.includedViews, "includedViews", 1000000000),
          overagePerVideoCents: intOrNull(req.body?.overagePerVideoCents, "overagePerVideoCents", 100000),
          overagePer1000ViewsCents: intOrNull(req.body?.overagePer1000ViewsCents, "overagePer1000ViewsCents", 100000),
          billingEnabled: req.body?.billingEnabled === true,
        };
      } catch (e: any) {
        return res.status(400).json({ error: e.message });
      }
      res.json(await storage.upsertPlanAllowance(a));
    } catch (error) {
      console.error("Allowances update error:", error);
      res.status(500).json({ error: "Failed to save allowance" });
    }
  });

  /** Admin: recorded overage, newest first — the dry-run review and the billing ledger. */
  app.get("/api/admin/overage", requireAdmin, async (_req, res) => {
    try {
      const rows = await storage.listOverageCharges();
      const ids = Array.from(new Set(rows.map(r => r.userId)));
      const names = new Map<string, string>();
      await Promise.all(ids.map(async (id) => {
        const u = await storage.getUser(id);
        if (u) names.set(id, u.displayName ?? u.email);
      }));
      res.json(rows.map(r => ({ ...r, userName: names.get(r.userId) ?? "Unknown" })));
    } catch (error) {
      console.error("Overage list error:", error);
      res.status(500).json({ error: "Failed to load overage" });
    }
  });

  app.get("/api/admin/fee-accruals/summary", requireAdmin, async (req, res) => {
    try {
      const parseDate = (v: unknown): Date | undefined => {
        if (typeof v !== "string" || !v) return undefined;
        const d = new Date(v);
        return Number.isNaN(d.getTime()) ? undefined : d;
      };

      const rows = await storage.getFeeAccrualSummary({
        brandUserId: typeof req.query.brandUserId === "string" ? req.query.brandUserId : undefined,
        from: parseDate(req.query.from),
        to: parseDate(req.query.to),
      });

      res.json({
        rows,
        totals: rows.reduce((acc, r) => ({
          orders: acc.orders + r.orders,
          attributedOrders: acc.attributedOrders + r.attributedOrders,
          grossSalesCents: acc.grossSalesCents + r.grossSalesCents,
          marketplaceFeeCents: acc.marketplaceFeeCents + r.marketplaceFeeCents,
          platformCents: acc.platformCents + r.platformCents,
        }), { orders: 0, attributedOrders: 0, grossSalesCents: 0, marketplaceFeeCents: 0, platformCents: 0 }),
      });
    } catch (error) {
      console.error("Fee accrual summary error:", error);
      res.status(500).json({ error: "Failed to load fee accruals" });
    }
  });

  /**
   * Admin: raise a marketplace-fee invoice for one brand and period.
   *
   * Creates a DRAFT by default — nothing is billed until it is finalised, which
   * is a separate call, so the first invoices a brand receives get a human look
   * first. Pass `finalize: true` to issue it immediately.
   *
   * Safe to retry. The accruals are claimed before Stripe is called, so a second
   * concurrent request finds nothing to bill, and a run interrupted mid-flight
   * resumes onto the SAME Stripe invoice rather than creating a second one.
   */
  app.post("/api/admin/fee-invoices", requireAdmin, async (req, res) => {
    try {
      const { brandUserId, from, to, finalize, currency, daysUntilDue } = req.body ?? {};
      if (typeof brandUserId !== "string" || !brandUserId) {
        return res.status(400).json({ error: "brandUserId is required" });
      }
      const periodStart = new Date(from);
      const periodEnd = new Date(to);
      if (Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime())) {
        return res.status(400).json({ error: "from and to must be valid dates" });
      }
      if (periodEnd <= periodStart) {
        return res.status(400).json({ error: "to must be after from" });
      }

      const result = await generateFeeInvoice(storage, feeInvoiceStripeAdapter, {
        brandUserId,
        currency: typeof currency === "string" && currency ? currency : getPlatformCurrency(),
        periodStart,
        periodEnd,
        daysUntilDue: Number(daysUntilDue) || 14,
      });

      // Finalising is a SEPARATE call on purpose. It used to sit inside
      // generateFeeInvoice's try/catch, where any failure after the invoice was
      // sent released the accruals and let the next run bill them again.
      if (result.status === "invoiced" && finalize === true && result.stripeInvoiceId) {
        const fin = await finalizeFeeInvoice(storage, feeInvoiceStripeAdapter, result.feeInvoiceId!, result.stripeInvoiceId);
        if (!fin.ok) {
          // 207: the draft exists and may well have been SENT. Never reported as
          // a clean success, and never as a plain failure that invites a re-run.
          return res.status(207).json({ ...result, finalized: fin.finalized, needsAttention: fin.needsAttention, error: fin.error });
        }
        result.finalized = true;
        result.hostedInvoiceUrl = fin.hostedInvoiceUrl ?? result.hostedInvoiceUrl;
      }

      // A failed Stripe call is reported as 502, not 200 — the claim has been
      // released and the accruals are billable again, but the caller must not
      // read this as "invoiced".
      if (result.status === "failed") return res.status(502).json(result);
      res.json(result);
    } catch (error) {
      console.error("Fee invoice generation error:", error);
      res.status(500).json({ error: "Failed to generate fee invoice" });
    }
  });

  /** Admin: finalise a draft fee invoice, which is what actually sends it. */
  app.post("/api/admin/fee-invoices/:id/finalize", requireAdmin, async (req, res) => {
    try {
      const invoice = await storage.getFeeInvoice(req.params.id);
      if (!invoice) return res.status(404).json({ error: "Fee invoice not found" });
      if (!invoice.stripeInvoiceId) {
        return res.status(409).json({ error: "This invoice has no Stripe invoice yet" });
      }
      if (invoice.finalized) return res.json({ ok: true, alreadyFinalized: true });

      const final = await stripeService.finalizeFeeInvoice(invoice.stripeInvoiceId);
      if (!final.total) {
        // The zero-total trap: a finalised invoice with no lines is auto-marked
        // paid, so this would otherwise report success while nobody is billed.
        return res.status(500).json({
          error: `Invoice ${final.id} finalised with a zero total — the line item did not attach.`,
        });
      }
      await storage.markInvoiceFinalized(invoice.id, final.hosted_invoice_url ?? null);
      res.json({ ok: true, stripeInvoiceId: final.id, total: final.total, hostedInvoiceUrl: final.hosted_invoice_url });
    } catch (error) {
      console.error("Fee invoice finalize error:", error);
      res.status(500).json({ error: "Failed to finalize invoice" });
    }
  });

  /**
   * Admin: cancel a fee invoice and release its accruals.
   *
   * Needed because a draft voided in the Stripe dashboard would otherwise leave
   * its accruals permanently marked invoiced — a receivable stuck behind an
   * invoice that no longer exists.
   */
  app.post("/api/admin/fee-invoices/:id/release", requireAdmin, async (req, res) => {
    try {
      const invoice = await storage.getFeeInvoice(req.params.id);
      if (!invoice) return res.status(404).json({ error: "Fee invoice not found" });
      if (invoice.finalized) {
        return res.status(409).json({
          error: "This invoice has been finalised and sent. Void it in Stripe and credit the brand there.",
        });
      }
      const reason = typeof req.body?.reason === "string" ? req.body.reason : "released by admin";
      await storage.releaseInvoiceClaim(invoice.id, reason, "void");
      res.json({ ok: true, released: invoice.lineCount });
    } catch (error) {
      console.error("Fee invoice release error:", error);
      res.status(500).json({ error: "Failed to release invoice" });
    }
  });

  /**
   * Admin: fee invoices raised, newest first.
   *
   * Enriched with the brand's name here rather than in storage, matching
   * /api/admin/payouts: a fee invoice row carries only brandUserId, and an admin
   * deciding whether to charge someone needs to see who they are.
   */
  app.get("/api/admin/fee-invoices", requireAdmin, async (req, res) => {
    try {
      const rows = await storage.listFeeInvoices(
        typeof req.query.brandUserId === "string" ? req.query.brandUserId : undefined,
      );

      const userIds = Array.from(new Set(rows.map(r => r.brandUserId)));
      const brands = new Map<string, { name: string; email: string }>();
      await Promise.all(userIds.map(async (id) => {
        const u = await storage.getUser(id);
        if (u) brands.set(id, { name: u.displayName, email: u.email });
      }));

      res.json(rows.map(r => ({
        ...r,
        brandName: brands.get(r.brandUserId)?.name ?? "Unknown brand",
        brandEmail: brands.get(r.brandUserId)?.email ?? "",
      })));
    } catch (error) {
      console.error("Fee invoice list error:", error);
      res.status(500).json({ error: "Failed to load fee invoices" });
    }
  });

  /** Admin: the individual accrual rows, for reconciling a summary line. */
  app.get("/api/admin/fee-accruals", requireAdmin, async (req, res) => {
    try {
      const rows = await storage.listFeeAccruals({
        brandUserId: typeof req.query.brandUserId === "string" ? req.query.brandUserId : undefined,
        status: typeof req.query.status === "string" ? req.query.status : undefined,
        limit: Number(req.query.limit) || 200,
      });
      res.json(rows);
    } catch (error) {
      console.error("Fee accrual list error:", error);
      res.status(500).json({ error: "Failed to load fee accruals" });
    }
  });



  // ==================== CARD ON FILE (no subscription needed) ================
  //
  // A card could previously only be captured as a side effect of subscribing,
  // so an account on permanent free access had no payment method and overage
  // could never be charged to it. A free account is not a no-payment-method
  // account — the two got conflated because subscribing was the only path.

  /** Start Stripe Checkout in setup mode to vault a card. */
  app.post("/api/billing/payment-method/setup", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });

      // Reuse the customer if there is one; a second customer for the same
      // person splits their cards and invoices across two records.
      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripeService.createCustomer(user.email, user.id, user.displayName);
        customerId = customer.id;
        await storage.updateUser(user.id, { stripeCustomerId: customerId } as any);
      }

      const baseUrl = process.env.APP_URL || publicOrigin(req);
      const session = await stripeService.createCardSetupCheckout(
        customerId,
        `${baseUrl}/creator/more?card=saved`,
        `${baseUrl}/creator/more?card=cancelled`,
        { userId: user.id },
      );
      res.json({ url: session.url });
    } catch (error) {
      console.error("Card setup error:", error);
      res.status(500).json({ error: "Could not start card setup" });
    }
  });

  /** What card is on file, if any. */
  app.get("/api/billing/payment-method", async (req, res) => {
    try {
      const sessionUserId = (req.session as any)?.userId;
      if (!sessionUserId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(sessionUserId);
      if (!user) return res.status(401).json({ error: "User not found" });
      if (!user.stripeCustomerId) return res.json({ card: null });

      const card = await stripeService.getDefaultPaymentMethod(user.stripeCustomerId);
      res.json({ card });
    } catch (error) {
      console.error("Payment method read error:", error);
      res.status(500).json({ error: "Could not read payment method" });
    }
  });

  // ==================== VOUCHERS ====================
  //
  // Replaces one shared string in an env var that was the same for everyone,
  // uncapped, never expired, and revocable only by rotating it for everybody.

  /** Admin: mint a voucher. The code is generated unless one is supplied. */
  app.post("/api/admin/vouchers", requireAdmin, async (req, res) => {
    try {
      const {
        code, label, grantType, brandUserId, roleRestriction, maxRedemptions, expiresAt, freeDays,
      } = req.body ?? {};

      // Who the whole batch is being handed to. Set once at mint time so 80
      // codes do not have to be labelled one at a time afterwards.
      const assignedTo =
        typeof req.body?.assignedTo === "string" && req.body.assignedTo.trim()
          ? req.body.assignedTo.trim().slice(0, 200)
          : null;

      if (grantType && !["free_access", "waive_setup_fee"].includes(grantType)) {
        return res.status(400).json({ error: "grantType must be free_access or waive_setup_fee" });
      }
      if (roleRestriction && !["creator", "brand", "affiliate"].includes(roleRestriction)) {
        return res.status(400).json({ error: "roleRestriction must be a valid role" });
      }
      const cap = maxRedemptions == null || maxRedemptions === "" ? null : Number(maxRedemptions);
      if (cap != null && (!Number.isInteger(cap) || cap < 1)) {
        return res.status(400).json({ error: "maxRedemptions must be a whole number of 1 or more" });
      }
      // A bare day is the LAST day the code works; see shared/voucherDates.ts.
      const parsedExpiry = parseVoucherDate(expiresAt ?? null, "end");
      if (parsedExpiry && "error" in parsedExpiry) {
        return res.status(400).json({ error: "expiresAt must be a valid date" });
      }
      const expiry = parsedExpiry ?? null;

      // Festival codes are cut weeks before the doors open, so a mint needs to be
      // able to say when the batch starts working — not only when it stops.
      const days = freeDays == null || freeDays === "" ? null : Number(freeDays);
      if (days != null && (!Number.isInteger(days) || days < 1 || days > 365)) {
        return res.status(400).json({ error: "freeDays must be a whole number of days between 1 and 365" });
      }
      // Creator passes only mean something on a code a brand signs up with.
      const rawPasses = req.body?.creatorPasses;
      const creatorPasses = rawPasses == null || rawPasses === "" || roleRestriction !== "brand" ? null : Number(rawPasses);
      if (creatorPasses != null && (!Number.isInteger(creatorPasses) || creatorPasses < 0 || creatorPasses > 1000)) {
        return res.status(400).json({ error: "creatorPasses must be a whole number from 0 to 1000" });
      }

      const parsedFrom = parseVoucherDate(req.body?.activeFrom ?? null, "start");
      if (parsedFrom && "error" in parsedFrom) {
        return res.status(400).json({ error: "activeFrom must be a valid date" });
      }
      const activeFrom = parsedFrom ?? null;
      if (activeFrom && expiry && activeFrom.getTime() >= expiry.getTime()) {
        return res.status(400).json({ error: "The activation date must be before the expiry date" });
      }

      // Partner commissions (migration 0048): who to credit for whoever joins
      // with these codes, and a creator bonus for the creators who redeem them.
      let referrerUserId: string | null = null;
      const referrerEmail = typeof req.body?.referrerEmail === "string" ? req.body.referrerEmail.trim().toLowerCase() : "";
      if (referrerEmail) {
        const partner = await storage.getUserByEmail(referrerEmail);
        if (!partner) return res.status(400).json({ error: `No account uses ${referrerEmail}, so there's no partner to credit` });
        referrerUserId = partner.id;
      }
      const rawBonus = req.body?.creatorBonusPct;
      const creatorBonusPct = rawBonus == null || rawBonus === "" || (roleRestriction && roleRestriction !== "creator") ? null : Number(rawBonus);
      if (creatorBonusPct != null && !(creatorBonusPct > 0 && creatorBonusPct <= 8)) {
        return res.status(400).json({ error: "The creator bonus is a % from above 0 to 8" });
      }
      const rawMonths = req.body?.creatorBonusMonths;
      const creatorBonusMonths = creatorBonusPct == null ? null : rawMonths == null || rawMonths === "" ? 3 : Number(rawMonths);
      if (creatorBonusMonths != null && (!Number.isInteger(creatorBonusMonths) || creatorBonusMonths < 1 || creatorBonusMonths > 60)) {
        return res.status(400).json({ error: "The creator bonus lasts 1 to 60 months" });
      }

      /**
       * `quantity` mints N DISTINCT codes in one batch.
       *
       * The client's actual case: hand a partner 80 codes to distribute to their
       * network. That is not one code redeemable 80 times — a shared code cannot
       * be traced to a recipient or revoked for one of them, and once forwarded
       * it is forwarded everywhere. Both shapes are supported; maxRedemptions
       * still covers the shared-code case.
       */
      const quantity = Math.max(1, Math.min(Number(req.body?.quantity) || 1, MAX_BATCH));
      const custom = typeof code === "string" && code.trim() ? normaliseCode(code) : null;

      if (quantity > 1 && custom) {
        return res.status(400).json({
          error: "A custom code can only be used when minting one voucher.",
        });
      }

      let codes: string[];
      if (custom) {
        if (await storage.getVoucherByCode(custom)) {
          return res.status(409).json({ error: "That code already exists" });
        }
        codes = [custom];
      } else {
        try {
          codes = await mintCodes(quantity, async (c) => !!(await storage.getVoucherByCode(c)));
        } catch {
          return res.status(500).json({ error: "Could not generate a unique code" });
        }
      }

      const batchId = quantity > 1 ? crypto.randomUUID() : null;
      const created = [];

      for (const finalCode of codes) {
        created.push(await storage.createVoucher({
          code: finalCode,
          label: typeof label === "string" && label.trim() ? label.trim() : null,
          grantType: grantType ?? "free_access",
          brandUserId: typeof brandUserId === "string" && brandUserId ? brandUserId : null,
          roleRestriction: roleRestriction ?? null,
          maxRedemptions: cap,
          activeFrom,
          expiresAt: expiry,
          freeDays: days,
          creatorPasses,
          referrerUserId,
          creatorBonusPct: creatorBonusPct != null ? creatorBonusPct.toFixed(2) : null,
          creatorBonusMonths,
          createdBy: (req.session as any)?.userId ?? null,
          batchId,
          assignedTo,
        }));
      }

      res.status(201).json({ count: created.length, batchId, vouchers: created });
    } catch (error) {
      console.error("Voucher create error:", error);
      res.status(500).json({ error: "Failed to create voucher" });
    }
  });

  /** Admin: every voucher with how many of its seats are gone. */
  app.get("/api/admin/vouchers", requireAdmin, async (_req, res) => {
    try {
      const rows = await storage.listVouchers();
      res.json(rows.map((v) => ({
        ...v,
        seatsRemaining: v.maxRedemptions == null ? null : Math.max(0, v.maxRedemptions - v.redemptionCount),
      })));
    } catch (error) {
      console.error("Voucher list error:", error);
      res.status(500).json({ error: "Failed to load vouchers" });
    }
  });

  /**
   * Admin: set the active/expiry window across a whole batch.
   *
   * Batch-at-a-time because nobody dates 81 festival codes individually, which
   * is why 215 of 216 live vouchers had no expiry at all.
   *
   * Omitting a field leaves it untouched; sending null clears it. That
   * distinction is what makes "remove the expiry I set by mistake" expressible.
   */
  app.patch("/api/admin/vouchers/window", requireAdmin, async (req, res) => {
    try {
      const batchId = typeof req.body?.batchId === "string" ? req.body.batchId : undefined;
      const assignedTo = typeof req.body?.assignedTo === "string" ? req.body.assignedTo : undefined;
      if (!batchId && !assignedTo) {
        return res.status(400).json({ error: "Pass a batchId or an assignedTo to identify the batch" });
      }

      // `null` clears, a string sets, absent leaves alone — so the three cases
      // have to survive as three, rather than collapsing to truthy/falsy.
      // A bare day means that whole day; see shared/voucherDates.ts.
      const activeFrom = parseVoucherDate(req.body?.activeFrom, "start");
      const expiresAt = parseVoucherDate(req.body?.expiresAt, "end");
      for (const [name, v] of [["activeFrom", activeFrom], ["expiresAt", expiresAt]] as const) {
        if (v && "error" in v) return res.status(400).json({ error: `${name} ${v.error}` });
      }

      const from = activeFrom as Date | null | undefined;
      const until = expiresAt as Date | null | undefined;
      // A window that closes before it opens locks the batch out permanently and
      // gives no error at redemption beyond "not yet active" — refuse it here.
      if (from && until && from.getTime() >= until.getTime()) {
        return res.status(400).json({ error: "The activation date must be before the expiry date" });
      }

      const updated = await storage.setVoucherWindow(
        { batchId, assignedTo },
        { activeFrom: from, expiresAt: until },
      );
      res.json({ ok: true, updated });
    } catch (error) {
      console.error("Voucher window error:", error);
      res.status(500).json({ error: "Failed to set voucher dates" });
    }
  });

  /**
   * Admin: read the PARTNER column back from the organizer's spreadsheet.
   *
   * Takes rows of { code, partner } rather than a file — the CSV is parsed in
   * the browser, as the affiliate importer already does, so there is no upload
   * handling here and the admin sees what matched before anything is written.
   *
   * Unmatched codes are reported rather than silently dropped: a spreadsheet
   * that has been edited by a third party is exactly where a code gets mangled,
   * and "97 of 100 updated" with no list of the other three is not an answer.
   */
  app.post("/api/admin/vouchers/partners", requireAdmin, async (req, res) => {
    try {
      const raw = req.body?.entries;
      if (!Array.isArray(raw)) return res.status(400).json({ error: "entries must be an array" });
      if (raw.length > 2000) return res.status(400).json({ error: "Too many rows in one import (max 2000)" });

      const entries: Array<{ code: string; partner: string | null }> = [];
      for (const r of raw) {
        const code = typeof r?.code === "string" ? r.code.trim() : "";
        if (!code) continue;
        const partnerRaw = typeof r?.partner === "string" ? r.partner.trim() : "";
        // A blank cell means "the organizer did not fill this one in", which is
        // not the same as "clear the partner" — skip rather than wipe a value.
        if (!partnerRaw) continue;
        entries.push({ code, partner: partnerRaw.slice(0, 200) });
      }
      if (entries.length === 0) {
        return res.status(400).json({ error: "No rows with both a code and a partner" });
      }

      const result = await storage.setVoucherPartners(entries);
      res.json({ ok: true, ...result, submitted: entries.length });
    } catch (error) {
      console.error("Voucher partner import error:", error);
      res.status(500).json({ error: "Failed to import partners" });
    }
  });

  /** Admin: note who a code was handed to. Free text — most recipients have no account yet. */
  app.patch("/api/admin/vouchers/:id/assignee", requireAdmin, async (req, res) => {
    try {
      const raw = req.body?.assignedTo;
      const value = typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 200) : null;
      const ok = await storage.setVoucherAssignee(req.params.id, value);
      if (!ok) return res.status(404).json({ error: "Voucher not found" });
      res.json({ ok: true, assignedTo: value });
    } catch (error) {
      console.error("Voucher assignee error:", error);
      res.status(500).json({ error: "Failed to save" });
    }
  });

  /**
   * Admin: set the partner on one code.
   *
   * The CSV round trip stays for a batch coming back from an organizer, but the
   * client's festivals are "an ever changing arrangement of brands", so the
   * common case is editing one entry in the table rather than exchanging files.
   */
  app.patch("/api/admin/vouchers/:id/partner", requireAdmin, async (req, res) => {
    try {
      const raw = req.body?.partner;
      const value = typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 200) : null;
      const ok = await storage.setVoucherPartner(req.params.id, value);
      if (!ok) return res.status(404).json({ error: "Voucher not found" });
      res.json({ ok: true, partner: value });
    } catch (error) {
      console.error("Voucher partner error:", error);
      res.status(500).json({ error: "Failed to save" });
    }
  });

  /**
   * Admin: set who is credited with a code's sign-ups, by the partner's
   * account email, after the code exists (client, 20 Nov 2026: partners are
   * sent one shared code such as GUSHCLOUD26 before they have an account).
   * A blank email clears it. The credit is read at the moment of each sale,
   * so it covers the people who already joined with the code.
   */
  app.patch("/api/admin/vouchers/:id/referrer", requireAdmin, async (req, res) => {
    try {
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      let referrerUserId: string | null = null;
      if (email) {
        const partner = await storage.getUserByEmail(email);
        if (!partner) return res.status(400).json({ error: `No account uses ${email} yet. Ask them to sign up first, then add them here.` });
        referrerUserId = partner.id;
      }
      const ok = await storage.setVoucherReferrer(req.params.id, referrerUserId);
      if (!ok) return res.status(404).json({ error: "Voucher not found" });
      res.json({ ok: true, referrerEmail: email || null });
    } catch (error) {
      console.error("Voucher referrer error:", error);
      res.status(500).json({ error: "Failed to save" });
    }
  });

  /**
   * Admin: revoke. Sets a timestamp rather than deleting — the accounts already
   * created under this voucher keep their access and stay explicable.
   */
  /**
   * Admin: one action across many codes (the client's bulk-actions request,
   * 29 Sep 2026): change who a code is for, set its dates, revoke, or delete.
   *
   * Body: { ids: string[], action: "role" | "dates" | "revoke" | "delete",
   *         role?, activeFrom?, expiresAt? }. Days mean the whole day, New York
   * time, as everywhere else (shared/voucherDates.ts). A used code keeps its
   * role, and "delete" revokes it rather than erasing who signed up with it.
   */
  app.post("/api/admin/vouchers/bulk", requireAdmin, async (req, res) => {
    try {
      const ids: unknown = req.body?.ids;
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > 2000 || !ids.every((x) => typeof x === "string")) {
        return res.status(400).json({ error: "ids must be a list of 1 to 2000 voucher ids" });
      }
      const kind = req.body?.action;
      let action: VoucherBulkAction;
      if (kind === "role") {
        const role = req.body?.role;
        if (!["creator", "brand", "affiliate"].includes(role)) {
          return res.status(400).json({ error: "role must be creator, brand or affiliate" });
        }
        action = { kind: "role", role };
      } else if (kind === "dates") {
        const activeFrom = parseVoucherDate(req.body?.activeFrom, "start");
        const expiresAt = parseVoucherDate(req.body?.expiresAt, "end");
        for (const [name, v] of [["activeFrom", activeFrom], ["expiresAt", expiresAt]] as const) {
          if (v && "error" in v) return res.status(400).json({ error: `${name} ${v.error}` });
        }
        const from = activeFrom as Date | null | undefined;
        const until = expiresAt as Date | null | undefined;
        if (from === undefined && until === undefined) {
          return res.status(400).json({ error: "Give a start date, an expiry, or both" });
        }
        if (from && until && from.getTime() >= until.getTime()) {
          return res.status(400).json({ error: "The start date must be before the expiry date" });
        }
        action = { kind: "dates", activeFrom: from, expiresAt: until };
      } else if (kind === "revoke" || kind === "delete") {
        action = { kind };
      } else if (kind === "passes") {
        const raw = req.body?.passes;
        const passes = raw === null || raw === "" ? null : Number(raw);
        if (passes !== null && (!Number.isInteger(passes) || passes < 0 || passes > 1000)) {
          return res.status(400).json({ error: "passes must be a whole number from 0 to 1000, or empty for the default" });
        }
        action = { kind: "passes", passes };
      } else {
        return res.status(400).json({ error: "action must be role, dates, passes, revoke or delete" });
      }
      const result = await storage.bulkVoucherAction(Array.from(new Set(ids as string[])), action);
      res.json({ ok: true, ...result });
    } catch (error) {
      console.error("Voucher bulk action error:", error);
      res.status(500).json({ error: "Failed to update vouchers" });
    }
  });

  app.post("/api/admin/vouchers/:id/revoke", requireAdmin, async (req, res) => {
    try {
      const done = await storage.revokeVoucher(req.params.id);
      if (!done) return res.status(409).json({ error: "Voucher not found, or already revoked" });
      res.json({ ok: true });
    } catch (error) {
      console.error("Voucher revoke error:", error);
      res.status(500).json({ error: "Failed to revoke voucher" });
    }
  });

  /**
   * Public: check a code before submitting the signup form.
   *
   * Deliberately says only whether it is usable and what it grants — never who
   * it belongs to or how it was issued, since anyone can call this.
   */
  /**
   * The one-time admin setup fee — status and checkout.
   *
   * Separate from subscription checkout because the accounts that most need it
   * never reach one: a voucher holder's offer is "no subscription until the
   * date", and the client's rule is that only Creators get an entirely free
   * account.
   */
  /**
   * "Choose your plan" — the state where the only thing missing is money.
   *
   * A signup without a voucher gets no free period, so the account needs a
   * subscription. Nothing said so: the user paid the $29, landed in the portal
   * and found a working-looking product they were not entitled to use. The
   * client found this within an hour of her first real brand signup.
   *
   * Deliberately NOT shown while the setup fee is outstanding. Two payment
   * banners at once reads as two bills; the fee comes first and this appears
   * once it clears.
   */
  /**
   * The offer date this brand's invitations carry.
   *
   * The default copy in the invite form names a day, and naming the wrong one
   * is a promise in writing to somebody the brand is recruiting — so the screen
   * asks rather than hard-coding a constant that is only right for one festival.
   */
  app.get("/api/brands/invite-offer", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const own = await storage.getRedeemedVoucherForUser(userId);
      const end = liveInviteOfferEnd(own?.expiresAt ?? null);
      res.json({ endsAt: end.toISOString(), label: inviteOfferEndLabel(end) });
    } catch (error) {
      console.error("Invite offer error:", error);
      res.status(500).json({ error: "Failed to read the invitation offer date" });
    }
  });

  app.get("/api/subscription/prompt", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });

      const sub = await storage.getBrandSubscription(userId);
      const plan = planForRole(user.role);
      const feeOutstanding = owesSetupFee(user);

      const cardOutstanding = owesCardOnFile(user);
      res.json({
        needed: !isEntitled(user, sub) && !feeOutstanding && !cardOutstanding && !!plan,
        blockedByFeeFirst: feeOutstanding,
        blockedByCardFirst: cardOutstanding,
        role: user.role,
        roleLabel: roleLabel(user.role),
        plan,
        amount: plan ? planAmountMajor(plan) : null,
        freeUntil: user.freeAccessUntil ?? null,
        hasSubscription: !!(sub && (sub.status === "active" || sub.status === "trialing")),
      });
    } catch (error) {
      console.error("Subscription prompt error:", error);
      res.status(500).json({ error: "Failed to read subscription status" });
    }
  });

  /**
   * Start the subscription for whatever this role must buy.
   *
   * Role-aware rather than plan-from-the-client: the per-portal endpoints each
   * police their own allowlist, and a publisher had no endpoint at all. The
   * plan is decided server-side from the role so it cannot be swapped for a
   * cheaper tier in the request.
   */
  app.post("/api/subscription/checkout", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });

      const plan = planForRole(user.role);
      if (!plan) return res.status(400).json({ error: "No plan is defined for this account type" });

      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripeService.createCustomer(user.email ?? "", userId, user.displayName ?? undefined);
        customerId = customer.id;
        await storage.updateUser(userId, { stripeCustomerId: customerId });
      }

      const origin = req.headers.origin ?? publicOrigin(req);
      const home = portalHome(user.role);
      /* createSubscriptionCheckout, not the setup-fee variant: the $29 is
         collected separately now, and adding it here would bill it twice. */
      const session = await stripeService.createSubscriptionCheckout(
        customerId,
        plan,
        `${origin}${home}?subscription=success`,
        `${origin}${home}?subscription=cancelled`,
        { userId, plan },
      );
      res.json({ url: session.url, sessionId: session.id, plan });
    } catch (e: any) {
      console.error("Subscription checkout error:", e);
      res.status(500).json({ error: e?.message ?? "Failed to create checkout session" });
    }
  });

  /**
   * Card on file — the price of voucher free access.
   *
   * Status suppresses itself while the $29 is outstanding, keeping the
   * one-obligation-at-a-time rule: fee, then card, then (if applicable) plan.
   */
  app.get("/api/card/status", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });
      res.json({
        required: !!user.overageCardRequired,
        onFile: !!user.cardOnFile,
        outstanding: owesCardOnFile(user) && !owesSetupFee(user),
      });
    } catch (error) {
      console.error("Card status error:", error);
      res.status(500).json({ error: "Failed to read card status" });
    }
  });

  /**
   * The payout NUDGE — the client's distinction, 25 Sep: "payment method not
   * required — to ensure the platform can pay out affiliate commissions."
   * Informational, never blocking: it invites the earning roles to finish
   * Stripe Connect onboarding so their first commission has somewhere to go.
   * Stands down while a fee or card banner is up (one ask at a time), and
   * disappears for good once the account.updated webhook marks onboarding
   * complete. Brands are not nudged — their Connect setup is part of the
   * selling flow, asked for in context.
   */
  app.get("/api/payouts/nudge", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });

      const { hasFreeAccess } = await import("./entitlement");
      // Creators and Publishers, never brands or admins. The banner reads the
      // same rule and does not ask at all for an account outside it.
      const inAudience = isPayoutNudgeAudience(user);
      const feeOutstanding = owesSetupFee(user) && !hasFreeAccess(user);
      const cardOutstanding = owesCardOnFile(user) && !feeOutstanding;
      res.json({
        needed: inAudience && !user.stripeConnectOnboarded && !feeOutstanding && !cardOutstanding,
        onboarded: !!user.stripeConnectOnboarded,
      });
    } catch (error) {
      console.error("Payout nudge error:", error);
      res.status(500).json({ error: "Failed to read payout status" });
    }
  });

  app.post("/api/card/checkout", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });
      if (user.cardOnFile) return res.json({ alreadyOnFile: true });

      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripeService.createCustomer(user.email ?? "", userId, user.displayName ?? undefined);
        customerId = customer.id;
        await storage.updateUser(userId, { stripeCustomerId: customerId });
      }

      const origin = req.headers.origin ?? publicOrigin(req);
      const home = portalHome(user.role);
      const session = await stripeService.createCardSetupSession({
        customerId,
        successUrl: `${origin}${home}?card=saved`,
        cancelUrl: `${origin}${home}?card=cancelled`,
        metadata: { userId, purpose: "card_on_file" },
      });
      res.json({ url: session.url, sessionId: session.id });
    } catch (e: any) {
      console.error("Card setup checkout error:", e);
      res.status(500).json({ error: e?.message ?? "Failed to start card setup" });
    }
  });

  app.get("/api/setup-fee/status", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });
      const { hasFreeAccess } = await import("./entitlement");
      res.json({
        required: oweableRole(user.role),
        paid: !!user.setupFeePaid,
        waived: !!user.setupFeeWaived,
        // Deferred, not waived, while a trial or voucher window is active:
        // the banner stands down and returns the day the window lapses.
        outstanding: owesSetupFee(user) && !hasFreeAccess(user),
        amount: setupFeeMajor(),
        audience: setupFeeAudience(user.role),
      });
    } catch (error) {
      console.error("Setup fee status error:", error);
      res.status(500).json({ error: "Failed to read setup fee status" });
    }
  });

  app.post("/api/setup-fee/checkout", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(401).json({ error: "Not authenticated" });

      if (!oweableRole(user.role)) {
        return res.status(400).json({ error: "Creator accounts do not pay a setup fee" });
      }
      // Idempotent by design: a double click must not open a second charge.
      // Waived by a voucher counts as settled: never charge it.
      if (user.setupFeePaid || user.setupFeeWaived) return res.json({ alreadyPaid: true });

      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripeService.createCustomer(user.email ?? "", userId, user.displayName ?? undefined);
        customerId = customer.id;
        await storage.updateUser(userId, { stripeCustomerId: customerId });
      }

      const priceId = await stripeService.findOrCreateSetupFeePrice();
      const base = req.headers.origin ?? publicOrigin(req);
      const session = await stripeService.createCheckoutSession(
        customerId,
        priceId,
        `${base}/${user.role === "brand" ? "brand" : "affiliate"}?setup_fee=paid`,
        `${base}/${user.role === "brand" ? "brand" : "affiliate"}?setup_fee=cancelled`,
        "payment",
        // purpose is what the webhook keys off — mode alone is not enough,
        // since other one-time payments share it.
        { userId, purpose: "setup_fee" },
      );
      res.json({ url: session.url, sessionId: session.id });
    } catch (error) {
      console.error("Setup fee checkout error:", error);
      res.status(500).json({ error: "Failed to start setup fee checkout" });
    }
  });

  app.post("/api/vouchers/check", async (req, res) => {
    try {
      const raw = typeof req.body?.code === "string" ? req.body.code : "";
      if (!raw.trim()) return res.status(400).json({ error: "A code is required" });
      const role = typeof req.body?.role === "string" ? req.body.role : "creator";

      const voucher = await storage.getVoucherByCode(normaliseCode(raw));

      /**
       * The real count, not 0.
       *
       * This used to hardcode `redemptionCount: 0`, which made exhaustion the
       * one refusal this check could never return: a single-use code that had
       * already been taken answered "Voucher accepted", and the person only
       * found out at the end of the signup form. With 216 single-use codes going
       * out to two festivals, the code someone tries second is exactly the case.
       *
       * Redemption itself was never at risk — storage.redeemVoucher counts
       * inside the transaction under an advisory lock, and that is what actually
       * guards a seat. This is the pre-check agreeing with it.
       */
      const redemptionCount = voucher ? await storage.countVoucherRedemptions(voucher.id) : 0;
      const check = checkRedeemable(voucher, { role, redemptionCount });
      if (!check.ok) return res.status(404).json({ valid: false, message: check.message, reason: check.reason });

      const grants = grantsOf(check.voucher);
      res.json({
        valid: true,
        message: grants.freeAccess
          ? "Voucher accepted. This account will have free access."
          : "Voucher accepted. Your setup fee will be waived.",
      });
    } catch (error) {
      console.error("Voucher check error:", error);
      res.status(500).json({ error: "Could not check that code" });
    }
  });

  // Admin: full payout history, newest-first, enriched with the affiliate's name.
  app.get("/api/admin/payouts", requireAdmin, async (_req, res) => {
    try {
      const rows = await storage.getAllPayouts();

      const userIds = Array.from(new Set(rows.map(r => r.userId)));
      const names = new Map<string, string>();
      await Promise.all(userIds.map(async (id) => {
        const u = await storage.getUser(id);
        if (u) names.set(id, u.displayName);
      }));

      const enriched = rows.map(r => ({
        ...r,
        affiliateName: names.get(r.userId) ?? "Unknown affiliate",
      }));

      res.json(enriched);
    } catch (error) {
      console.error("Admin payouts error:", error);
      res.status(500).json({ error: "Failed to load payouts" });
    }
  });

  // Admin: run affiliate payouts — batch approved commissions per affiliate and
  // transfer to their Stripe Connect account (idempotent, min €0.50, onboarded only).
  app.post("/api/admin/payouts/run", requireAdmin, async (_req, res) => {
    try {
      // Same code path the scheduler uses — see server/payoutRunner.ts. Two
      // separate implementations of "move the money" would drift, and the one
      // that drifts is the unattended one nobody is watching.
      const summary = await runPayouts();

      // needsReconciliation means money LEFT but the ledger did not record it.
      // Reported as 207 so it cannot be mistaken for a clean run in a dashboard
      // or a log filter — it is the one outcome that needs a human before the
      // next run.
      if (summary.needsReconciliation.length) return res.status(207).json(summary);
      res.json(summary);
    } catch (error) {
      console.error("Payout run error:", error);
      res.status(500).json({ error: "Failed to run payouts" });
    }
  });

  /** Admin: the scheduled-run ledger — what ran, when, and what it did. */
  app.get("/api/admin/scheduled-runs", requireAdmin, async (req, res) => {
    try {
      const runs = await storage.listScheduledRuns(Number(req.query.limit) || 50);
      res.json({ enabled: schedulerEnabled(), runs });
    } catch (error) {
      console.error("Scheduled runs error:", error);
      res.status(500).json({ error: "Failed to load scheduled runs" });
    }
  });

  /**
   * Admin: one commission % for many people at once (client, 26 Oct 2026):
   * "Creators who tag MTRLZD in their social posts/stories will score 5%
   * additional affiliate commission ... user by user or bulk action".
   * The % is what they earn on their own sales, until the last day given (or
   * for good). Blank clears it, back to the default.
   */
  app.post("/api/admin/users/commission", requireAdmin, async (req, res) => {
    const { checkCommissionEdit } = await import("./partners");
    const check = checkCommissionEdit(req.body ?? {});
    if ("error" in check) return res.status(400).json({ error: check.error });
    const { db } = await import("./db");
    const { users } = await import("@shared/schema");
    const { inArray } = await import("drizzle-orm");
    const updated = await db.update(users)
      .set({ commissionRateOverride: check.pct, commissionOverrideUntil: check.until })
      .where(inArray(users.id, check.userIds))
      .returning({ id: users.id });
    res.json({ updated: updated.length });
  });

  // Admin update user
  app.patch("/api/admin/users/:id", requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { role, isAdmin, freeAccess, commissionRateOverride, sampleStats } = req.body;
      const patch: any = { role, isAdmin, freeAccess };
      // Sample figures on the account's dashboard, for demos (server/sampleStats.ts).
      if (typeof sampleStats === "boolean") patch.sampleStats = sampleStats;
      if ("commissionRateOverride" in (req.body ?? {})) {
        if (commissionRateOverride === null || commissionRateOverride === "") {
          patch.commissionRateOverride = null;
        } else {
          const n = Number(commissionRateOverride);
          if (!Number.isFinite(n) || n < 0 || n > 100) {
            return res.status(400).json({ error: "Invalid commissionRateOverride: must be 0–100" });
          }
          patch.commissionRateOverride = n.toFixed(2);
        }
        // A rate set here has no end date; an old end date would otherwise
        // switch a new rate straight off.
        patch.commissionOverrideUntil = null;
      }
      const updated = await storage.updateUser(id, patch as any);
      if (!updated) return res.status(404).json({ error: "User not found" });
      res.json(sanitizeUser(updated));
    } catch (error) {
      res.status(500).json({ error: "Failed to update user" });
    }
  });

  // Admin list all videos
  app.get("/api/admin/videos", requireAdmin, async (req, res) => {
    try {
      const { db } = await import("./db");
      const { videos, users } = await import("@shared/schema");
      const { desc, eq } = await import("drizzle-orm");

      const allVideos = await db.select({
        id: videos.id,
        title: videos.title,
        status: videos.status,
        totalViews: videos.totalViews,
        totalClicks: videos.totalClicks,
        totalRevenue: videos.totalRevenue,
        createdAt: videos.createdAt,
        creatorId: videos.creatorId,
      }).from(videos).orderBy(desc(videos.createdAt));

      // Enrich with creator names
      const enriched = await Promise.all(allVideos.map(async (v) => {
        const creator = await storage.getUser(v.creatorId);
        return { ...v, creatorName: creator?.displayName ?? "Unknown" };
      }));

      res.json(enriched);
    } catch (error) {
      res.status(500).json({ error: "Failed to load videos" });
    }
  });

  // Admin list all brands
  app.get("/api/admin/brands", requireAdmin, async (req, res) => {
    try {
      const allBrands = await storage.getBrands();
      // Whether each catalog is live for creators and the AI scan, by the same
      // rule they use, so a voucher or trial brand does not read "Off" here.
      const withLive = await Promise.all(allBrands.map(async (b) => ({
        ...b,
        catalogLive: await isBrandInventoryDiscoverable(b.id).catch(() => false),
      })));
      res.json(withLive);
    } catch (error) {
      res.status(500).json({ error: "Failed to load brands" });
    }
  });

  /**
   * Switch a brand's inventory on (or off) without a subscription.
   *
   * This is the admin-operated form of the client's "$29 admin fee, 30-day
   * window, no subscription" rule. The admin verifies the brand and settles the
   * $29 out of band, then grants the window here. The self-serve version was cut
   * after review found a creator could take ownership of another brand's
   * catalog through it — see the migration header and the git stash.
   *
   * Body: { days?: number }  — omit or pass 0/negative to REVOKE immediately.
   *       { note?: string }  — free text, e.g. the invoice reference.
   */
  app.put("/api/admin/brands/:id/inventory-access", requireAdmin, async (req, res) => {
    try {
      const brand = await storage.getBrand(req.params.id);
      if (!brand) return res.status(404).json({ error: "Brand not found" });

      const rawDays = req.body?.days;
      const days = rawDays === undefined || rawDays === null ? 0 : Number(rawDays);
      if (!Number.isFinite(days) || days > 365) {
        return res.status(400).json({ error: "days must be a number no greater than 365" });
      }

      // days <= 0 revokes. Writing a past timestamp rather than NULL keeps the
      // grant history readable ("was on until X") instead of erasing it.
      const until = days > 0
        ? new Date(Date.now() + days * 24 * 60 * 60 * 1000)
        : new Date(Date.now() - 1000);

      const note = typeof req.body?.note === "string" ? req.body.note.slice(0, 500) : null;
      const adminId = (req.session as any)?.userId ?? null;

      const updated = await storage.updateBrand(brand.id, {
        inventoryAccessUntil: until,
        inventoryAccessGrantedBy: adminId,
        inventoryAccessNote: note,
      } as any);

      console.log(
        `[Admin] Inventory access for brand ${brand.id} (${brand.name}) ` +
        `${days > 0 ? `granted ${days}d until ${until.toISOString()}` : "REVOKED"} by ${adminId}`,
      );
      res.json({
        brand: updated,
        inventoryAccessUntil: until,
        active: days > 0,
        note,
      });
    } catch (error) {
      console.error("[Admin] inventory-access update failed:", error);
      res.status(500).json({ error: "Failed to update inventory access" });
    }
  });

  // GET all outreach requests (admin pipeline view)
  app.get("/api/admin/pipeline", requireAdmin, async (req, res) => {
    try {
      const all = await storage.getAllBrandOutreaches();
      const enriched = await Promise.all(all.map(async (o) => {
        const creator = o.creatorId ? await storage.getUser(o.creatorId) : null;
        let videoViews = 0;
        let videoClicks = 0;
        if (o.videoId) {
          const events = await storage.getAnalyticsEvents(o.videoId);
          videoViews = events.filter(e => e.eventType === "view").length;
          videoClicks = events.filter(e => e.eventType === "click").length;
        }
        return {
          ...o,
          creatorName: creator?.displayName ?? "Unknown Creator",
          creatorEmail: creator?.email ?? null,
          videoViews,
          videoClicks,
        };
      }));
      res.json(enriched);
    } catch (err) {
      console.error("Admin pipeline error:", err);
      res.status(500).json({ error: "Failed to fetch pipeline" });
    }
  });

  // PATCH admin updates (notes, agreement status, subscription)
  app.patch("/api/admin/pipeline/:id", requireAdmin, async (req, res) => {
    try {
      const { adminNotes, agreementStartedAt, agreementSignedAt, brandSubscribedAt, status } = req.body;
      const updates: any = {};
      if (adminNotes !== undefined) updates.adminNotes = adminNotes;
      if (agreementStartedAt !== undefined) updates.agreementStartedAt = agreementStartedAt ? new Date(agreementStartedAt) : null;
      if (agreementSignedAt !== undefined) updates.agreementSignedAt = agreementSignedAt ? new Date(agreementSignedAt) : null;
      if (brandSubscribedAt !== undefined) updates.brandSubscribedAt = brandSubscribedAt ? new Date(brandSubscribedAt) : null;
      if (status !== undefined) updates.status = status;
      const updated = await storage.updateBrandOutreachAdmin(req.params.id, updates);
      if (!updated) return res.status(404).json({ error: "Outreach not found" });
      res.json(updated);
    } catch (err) {
      console.error("Admin patch error:", err);
      res.status(500).json({ error: "Failed to update outreach" });
    }
  });

  // POST send automated follow-up email
  app.post("/api/admin/pipeline/:id/follow-up", requireAdmin, async (req, res) => {
    try {
      const { followUpType } = req.body;
      const outreach = await storage.getBrandOutreach(req.params.id);
      if (!outreach) return res.status(404).json({ error: "Outreach not found" });

      const baseUrl = process.env.BASE_URL ?? req.get("host") ?? "join.materialized.com";
      const subscribeUrl = `https://${baseUrl}/brand`;
      // When DOCUSIGN_* is unset this returns the exact static fallback
      // (process.env.DOCUSIGN_SIGNING_URL ?? "https://app.docusign.com/templates");
      // when configured it mints a real embedded-signing envelope URL. Never throws.
      const signCompleteUrl = `https://${baseUrl}/brand-outreach/signed/${outreach.id}`;
      const docuSignUrl = await resolveSigningUrl(outreach, signCompleteUrl);

      const events = outreach.videoId ? await storage.getAnalyticsEvents(outreach.videoId) : [];
      const videoViews = events.filter(e => e.eventType === "view").length;
      const videoClicks = events.filter(e => e.eventType === "click").length;

      if (!isEmailConfigured()) {
        await storage.recordOutreachFollowUp(outreach.id, followUpType);
        return res.json({ success: true, emailSent: false, message: "Follow-up recorded (email not configured)" });
      }

      switch (followUpType) {
        case "docusign_reminder":
          await sendDocuSignReminderEmail({
            prContactName: outreach.prContactName,
            prContactEmail: outreach.prContactEmail,
            brandName: outreach.brandName,
            videoTitle: outreach.videoTitle ?? "Your shoppable video",
            docuSignUrl,
          });
          break;
        case "results_excitement":
          await sendVideoResultsExcitementEmail({
            prContactName: outreach.prContactName,
            prContactEmail: outreach.prContactEmail,
            brandName: outreach.brandName,
            videoTitle: outreach.videoTitle ?? "Your shoppable video",
            videoViews,
            videoClicks,
            subscribeUrl,
          });
          break;
        case "global_pitch":
          await sendGlobalPitchEmail({
            prContactName: outreach.prContactName,
            prContactEmail: outreach.prContactEmail,
            brandName: outreach.brandName,
            subscribeUrl,
          });
          break;
        case "subscription_nudge":
          await sendSubscriptionNudgeEmail({
            prContactName: outreach.prContactName,
            prContactEmail: outreach.prContactEmail,
            brandName: outreach.brandName,
            subscribeUrl,
          });
          break;
        default:
          return res.status(400).json({ error: "Unknown follow-up type" });
      }

      await storage.recordOutreachFollowUp(outreach.id, followUpType);
      res.json({ success: true, emailSent: true });
    } catch (err) {
      console.error("Follow-up email error:", err);
      res.status(500).json({ error: "Failed to send follow-up" });
    }
  });

  // POST make a user admin (for bootstrapping — protected by a secret header)
  app.post("/api/admin/make-admin", async (req, res) => {
    const bootstrapSecret = process.env.ADMIN_BOOTSTRAP_SECRET;
    if (!bootstrapSecret) {
      return res.status(403).json({ error: "Bootstrap not configured" });
    }
    const secret = req.headers["x-admin-secret"];
    if (!secret || secret !== bootstrapSecret) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: "userId required" });
    try {
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "User not found" });
      const [updated] = await (await import("./db")).db
        .update((await import("@shared/schema")).users)
        .set({ isAdmin: true })
        .where((await import("drizzle-orm")).eq((await import("@shared/schema")).users.id, userId))
        .returning();
      res.json({ success: true, user: sanitizeUser(updated) });
    } catch (err) {
      res.status(500).json({ error: "Failed to make admin" });
    }
  });

  // ==================== VIDEO CATEGORIES ROUTES ====================

  // Get available video categories
  app.get("/api/video-categories", async (req, res) => {
    res.json(VIDEO_CATEGORY_OPTIONS);
  });

  // ─── Brand Billing & Account Routes ─────────────────────────────────────────

  // Subscription
  app.get("/api/brand/subscription", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const sub = await storage.getBrandSubscription(userId);
      res.json(sub || null);
    } catch (e) { res.status(500).json({ error: "Failed to fetch subscription" }); }
  });

  /**
   * ADMIN ONLY — grant/adjust a subscription without payment.
   *
   * This used to take the SESSION user and a client-supplied body, so any logged-in
   * user could PUT {plan:"pro", status:"active"} and hand themselves a free
   * subscription: entitlement keys off subscription STATUS, so that is full paid
   * access for nothing. No client ever called it (the app only ever GETs this
   * path), so it was pure attack surface.
   *
   * Kept rather than deleted because a manual grant is genuinely needed — comping
   * an account, restoring after a billing incident, or switching on a demo brand
   * so its inventory is discoverable. `userId` names the target; omit it to act on
   * yourself.
   */
  app.put("/api/brand/subscription", requireAdmin, async (req, res) => {
    try {
      const targetUserId = (req.body?.userId as string | undefined) ?? (req.session as any)?.userId;
      if (!targetUserId) return res.status(400).json({ error: "userId is required" });
      const target = await storage.getUser(targetUserId);
      if (!target) return res.status(404).json({ error: "User not found" });
      const parsed = insertBrandSubscriptionSchema.parse({ ...req.body, userId: targetUserId });
      const sub = await storage.upsertBrandSubscription(parsed);
      console.log(`[Admin] Subscription for ${targetUserId} set to ${parsed.plan}/${parsed.status}`);
      res.json(sub);
    } catch (e) { res.status(400).json({ error: "Invalid data" }); }
  });

  // Subscription → Stripe Checkout (creates recurring plan)
  app.post("/api/brand/subscription/checkout", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const { plan } = req.body;
      // Must NOT accept 'creator' — a brand buying the $149 tier would receive the
      // full Brand/Publisher feature set (entitlement keys off status, not tier).
      if (!isAllowedPlan(plan, BRAND_PLANS)) {
        return res.status(400).json({ error: `Plan must be one of: ${BRAND_PLANS.join(", ")}` });
      }

      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "User not found" });

      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripeService.createCustomer(user.email ?? "", userId, user.name ?? undefined);
        customerId = customer.id;
        await storage.updateUser(userId, { stripeCustomerId: customerId });
      }

      const origin = req.headers.origin ?? publicOrigin(req);
      const session = await stripeService.createSubscriptionCheckout(
        customerId,
        plan,
        `${origin}/brand/settings/subscription?checkout=success`,
        `${origin}/brand/settings/subscription?checkout=cancelled`,
        { userId, plan },
      );

      res.json({ url: session.url, sessionId: session.id });
    } catch (e: any) {
      console.error("Subscription checkout error:", e);
      res.status(500).json({ error: e?.message ?? "Failed to create checkout session" });
    }
  });

  // Subscription → Stripe Customer Portal (manage / cancel)
  app.post("/api/brand/subscription/portal", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const user = await storage.getUser(userId);
      if (!user?.stripeCustomerId) {
        return res.status(400).json({ error: "No billing account on file. Please subscribe first." });
      }

      const origin = req.headers.origin ?? publicOrigin(req);
      const portal = await stripeService.createBillingPortal(
        user.stripeCustomerId,
        `${origin}/brand/settings/subscription`,
      );

      res.json({ url: portal.url });
    } catch (e: any) {
      console.error("Billing portal error:", e);
      res.status(500).json({ error: e?.message ?? "Failed to open billing portal" });
    }
  });

  // Subscription → Surplus invoice (one-time overage charge)

  // Billing records (history + transactions)
  app.get("/api/brand/billing-records", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const type = req.query.type as string | undefined;
      const records = await storage.getBrandBillingRecords(userId, type);
      res.json(records);
    } catch (e) { res.status(500).json({ error: "Failed to fetch billing records" }); }
  });

  app.post("/api/brand/billing-records", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const parsed = insertBrandBillingRecordSchema.parse({ ...req.body, userId });
      const record = await storage.createBrandBillingRecord(parsed);
      res.json(record);
    } catch (e) { res.status(400).json({ error: "Invalid data" }); }
  });

  // Resolve the hosted Stripe invoice URL for a billing record (owner only)
  app.get("/api/brand/billing-records/:id/invoice-url", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid record id" });

      const record = await storage.getBrandBillingRecord(id);
      if (!record) return res.status(404).json({ error: "Billing record not found" });
      if (record.userId !== userId) return res.status(403).json({ error: "Forbidden" });

      // Prefer a cached hosted URL, then fall back to resolving it from Stripe.
      if (record.hostedInvoiceUrl) {
        return res.json({ url: record.hostedInvoiceUrl });
      }
      if (!record.stripeInvoiceId) {
        return res.status(404).json({ error: "No downloadable invoice for this record" });
      }

      const stripe = await getUncachableStripeClient();
      const invoice = await stripe.invoices.retrieve(record.stripeInvoiceId);
      if (!invoice.hosted_invoice_url) {
        return res.status(404).json({ error: "Invoice has no hosted URL" });
      }
      res.json({ url: invoice.hosted_invoice_url });
    } catch (e: any) {
      console.error("Resolve invoice URL error:", e);
      res.status(500).json({ error: e?.message ?? "Failed to resolve invoice URL" });
    }
  });

  // Payout method
  app.get("/api/brand/payout-method", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const method = await storage.getBrandPayoutMethod(userId);
      res.json(method || null);
    } catch (e) { res.status(500).json({ error: "Failed to fetch payout method" }); }
  });

  app.put("/api/brand/payout-method", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const parsed = insertBrandPayoutMethodSchema.parse({ ...req.body, userId });
      const method = await storage.upsertBrandPayoutMethod(parsed);
      res.json(method);
    } catch (e) { res.status(400).json({ error: "Invalid data" }); }
  });

  // Billing profile (address + business info)
  app.get("/api/brand/billing-profile", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const profile = await storage.getBrandBillingProfile(userId);
      res.json(profile || null);
    } catch (e) { res.status(500).json({ error: "Failed to fetch billing profile" }); }
  });

  app.put("/api/brand/billing-profile", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const parsed = insertBrandBillingProfileSchema.parse({ ...req.body, userId });
      const profile = await storage.upsertBrandBillingProfile(parsed);
      res.json(profile);
    } catch (e) { res.status(400).json({ error: "Invalid data" }); }
  });

  // API Keys
  app.get("/api/brand/api-keys", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const keys = await storage.getBrandApiKeys(userId);
      res.json(keys);
    } catch (e) { res.status(500).json({ error: "Failed to fetch API keys" }); }
  });

  app.post("/api/brand/api-keys", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const { name } = req.body;
      if (!name) return res.status(400).json({ error: "Key name required" });
      const rawKey = `mat_${crypto.randomUUID().replace(/-/g, "")}`;
      const prefix = rawKey.slice(0, 12);
      const encoder = new TextEncoder();
      const data = encoder.encode(rawKey);
      const hashBuffer = await crypto.subtle.digest("SHA-256", data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const keyHash = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
      const key = await storage.createBrandApiKey({ userId, name, keyPrefix: prefix, keyHash, isActive: true });
      res.json({ ...key, rawKey });
    } catch (e) { res.status(400).json({ error: "Failed to create API key" }); }
  });

  app.delete("/api/brand/api-keys/:id", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      await storage.revokeBrandApiKey(Number(req.params.id), userId);
      res.json({ success: true });
    } catch (e) { res.status(500).json({ error: "Failed to revoke key" }); }
  });

  // ==================== WISHLIST ROUTES ====================

  app.get("/api/wishlist", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const items = await storage.getUserWishlist(userId);
      const allListings = await storage.getGlobalVideoListings();
      const listingMap = new Map(allListings.map(l => [l.id, l]));
      const enriched = await Promise.all(items.map(async (item) => {
        const listing = listingMap.get(item.globalListingId);
        if (!listing) return null;
        const video = listing.videoId ? await storage.getVideo(listing.videoId) : null;
        const creator = listing.creatorId ? await storage.getUser(listing.creatorId) : null;
        return {
          wishlistId: item.id,
          globalListingId: item.globalListingId,
          addedAt: item.createdAt,
          listing: {
            ...listing,
            video: video ? { id: video.id, title: video.title, thumbnailUrl: video.thumbnailUrl, videoUrl: video.videoUrl } : null,
            creator: creator ? { displayName: creator.displayName, avatarUrl: creator.avatarUrl } : null,
          },
        };
      }));
      res.json(enriched.filter(Boolean));
    } catch (e) { res.status(500).json({ error: "Failed to get wishlist" }); }
  });

  app.post("/api/wishlist/:listingId", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const { listingId } = req.params;
      const already = await storage.isInWishlist(userId, listingId);
      if (already) return res.json({ wishlisted: true });
      const entry = await storage.addToWishlist({ userId, globalListingId: listingId });
      res.status(201).json(entry);
    } catch (e) { res.status(500).json({ error: "Failed to add to wishlist" }); }
  });

  app.delete("/api/wishlist/:listingId", async (req, res) => {
    try {
      const userId = (req.session as any)?.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      await storage.removeFromWishlist(userId, req.params.listingId);
      res.json({ success: true });
    } catch (e) { res.status(500).json({ error: "Failed to remove from wishlist" }); }
  });

  // ─────────────────────────────────────────────────────────────────────────────

  // Dev/test-only: retrieve Stripe plan price configs for integration tests
  if (process.env.NODE_ENV !== "production") {
    /**
     * Shared admin auth guard for all /api/dev/* endpoints.
     * Requires a valid session with isAdmin=true.
     * In automated CI/integration tests, supply cookie from login response.
     */
    const requireDevAdmin = async (req: Request, res: Response): Promise<boolean> => {
      const sessionUserId = (req.session as any)?.userId as string | undefined;
      if (!sessionUserId) {
        res.status(401).json({ error: "Authentication required for dev endpoints" });
        return false;
      }
      const adminUser = await storage.getUser(sessionUserId);
      if (!adminUser?.isAdmin) {
        res.status(403).json({ error: "Admin access required for dev endpoints" });
        return false;
      }
      return true;
    }

    app.post("/api/dev/stripe/ensure-plans", async (req, res) => {
      if (!await requireDevAdmin(req, res)) return;
      try {
        const priceIds = await Promise.all(
          PLAN_KEYS.map(async (planKey) => [planKey, await stripeService.findOrCreateSubscriptionPrice(planKey)] as const),
        );
        res.json(Object.fromEntries(priceIds));
      } catch (e: any) {
        res.status(500).json({ error: e?.message ?? "Failed to ensure plans" });
      }
    });

    app.get("/api/dev/stripe/plans", async (req, res) => {
      if (!await requireDevAdmin(req, res)) return;
      try {
        const stripe = await getUncachableStripeClient();
        const allPrices = await stripe.prices.list({ active: true, limit: 100, expand: ["data.product"] });
        const plans: Record<string, unknown>[] = [];
        for (const price of allPrices.data) {
          const planName =
            (price.metadata as Record<string, string>)?.plan ||
            ((price.product as Stripe.Product)?.metadata as Record<string, string>)?.plan;
          if (!isPlanKey(planName)) continue;
          plans.push({
            id: price.id,
            plan: planName,
            unit_amount: price.unit_amount,
            currency: price.currency,
            recurring: price.recurring,
            metadata: price.metadata,
            product_id: typeof price.product === "string" ? price.product : (price.product as Stripe.Product).id,
          });
        }
        res.json({ plans });
      } catch (e: any) {
        res.status(500).json({ error: e?.message ?? "Failed to retrieve plans" });
      }
    });

    function makeEvent(type: string, obj: Record<string, unknown>): Stripe.Event {
      return {
        id: `evt_sim_${Date.now()}`,
        object: "event",
        type: type as Stripe.Event["type"],
        data: { object: obj as unknown as Stripe.Event.Data["object"] },
        livemode: false,
        created: Math.floor(Date.now() / 1000),
        api_version: "2024-06-20",
        pending_webhooks: 0,
        request: null,
      } as unknown as Stripe.Event;
    }

    /**
     * Webhook simulation harness — fires Stripe events through dispatchStripeEvent and
     * returns the resulting DB subscription row so tests can assert state transitions.
     * Requires admin session. Non-production only.
     *
     * POST /api/dev/stripe/simulate-webhook
     * Body:
     *   { userId, plan?, eventType? }
     *
     * eventType defaults to "checkout.session.completed" which creates a real Stripe
     * subscription via tok_visa and fires the event.
     *
     * For lifecycle transition events the user must already have an active subscription
     * in the DB (run checkout.session.completed first):
     *   - "invoice.payment_failed"        → status becomes past_due
     *   - "customer.subscription.deleted" → status becomes cancelled
     *   - "invoice.payment_succeeded"     → re-activates (status active)
     */
    app.post("/api/dev/stripe/simulate-webhook", async (req, res) => {
      if (!await requireDevAdmin(req, res)) return;
      try {
        const { userId, plan = "starter", eventType = "checkout.session.completed" } = req.body as {
          userId: string;
          plan?: PlanKey;
          eventType?: string;
        };
        if (!userId) return res.status(400).json({ error: "userId is required" });
        if (!isPlanKey(plan)) {
          return res.status(400).json({ error: `Plan must be one of: ${PLAN_KEYS.join(", ")}` });
        }

        const user = await storage.getUser(userId);
        if (!user) return res.status(404).json({ error: "User not found" });

        const stripe = await getUncachableStripeClient();

        let customerId = user.stripeCustomerId;
        if (!customerId) {
          const customer = await stripe.customers.create({ email: user.email ?? "", metadata: { userId } });
          customerId = customer.id;
          await storage.updateUser(userId, { stripeCustomerId: customerId });
        }

        if (eventType === "checkout.session.completed") {
          const allPrices = await stripe.prices.list({ active: true, limit: 100 });
          const price = allPrices.data.find(
            (p) => (p.metadata as Record<string, string>)?.plan === plan
          );
          if (!price) return res.status(404).json({ error: `No Stripe price found for plan: ${plan}` });

          const pm = await stripe.paymentMethods.create({ type: "card", card: { token: "tok_visa" } });
          await stripe.paymentMethods.attach(pm.id, { customer: customerId });
          await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: pm.id } });

          const subscription = await stripe.subscriptions.create({
            customer: customerId,
            items: [{ price: price.id }],
            metadata: { userId, plan },
            expand: ["latest_invoice.payment_intent"],
          });
          const periodEnd = (subscription.items.data[0] as Stripe.SubscriptionItem).current_period_end;

          await dispatchStripeEvent(makeEvent("checkout.session.completed", {
            id: `cs_sim_${Date.now()}`,
            object: "checkout.session",
            mode: "subscription",
            customer: customerId,
            subscription: subscription.id,
            metadata: { userId, plan },
            status: "complete",
          }));

          const sub = await storage.getBrandSubscription(userId);
          return res.json({ dispatched: true, stripeSubscriptionId: subscription.id, periodEnd, subscription: sub });
        }

        const existingSub = await storage.getBrandSubscription(userId);
        const subscriptionId = existingSub?.stripeSubscriptionId;

        if (eventType === "invoice.payment_failed") {
          await dispatchStripeEvent(makeEvent("invoice.payment_failed", {
            object: "invoice",
            customer: customerId,
            subscription: subscriptionId ?? null,
          }));
        } else if (eventType === "customer.subscription.deleted") {
          await dispatchStripeEvent(makeEvent("customer.subscription.deleted", {
            object: "subscription",
            id: subscriptionId ?? `sub_sim_${Date.now()}`,
            customer: customerId,
            status: "canceled",
            items: { data: [{ price: { metadata: { plan: existingSub?.plan ?? plan } } }] },
          }));
        } else if (eventType === "invoice.payment_succeeded") {
          await dispatchStripeEvent(makeEvent("invoice.payment_succeeded", {
            object: "invoice",
            customer: customerId,
            subscription: subscriptionId ?? null,
          }));
        } else if (eventType === "customer.subscription.updated") {
          if (!subscriptionId) return res.status(400).json({ error: "No existing subscription to update" });
          const allPrices = await stripe.prices.list({ active: true, limit: 100 });
          const targetPrice = allPrices.data.find(
            (p) => (p.metadata as Record<string, string>)?.plan === plan
          );
          if (targetPrice && subscriptionId) {
            const stripeSub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["items.data.price"] });
            const existingItem = stripeSub.items.data[0];
            if (existingItem.price.id !== targetPrice.id) {
              await stripe.subscriptions.update(subscriptionId, {
                items: [{ id: existingItem.id, price: targetPrice.id }],
                metadata: { userId, plan },
              });
            }
          }
          const updatedStripeSub = await stripe.subscriptions.retrieve(subscriptionId!, {
            expand: ["items.data.price.product"],
          });
          await dispatchStripeEvent(makeEvent("customer.subscription.updated", {
            object: "subscription",
            id: subscriptionId,
            customer: customerId,
            status: updatedStripeSub.status,
            metadata: { userId, plan },
            items: {
              data: [{
                price: {
                  metadata: { plan },
                  product: { name: PLAN_CONFIG[plan].name },
                },
              }],
            },
          }));
        } else {
          return res.status(400).json({ error: `Unsupported eventType: ${eventType}` });
        }

        const sub = await storage.getBrandSubscription(userId);
        return res.json({ dispatched: true, stripeSubscriptionId: subscriptionId ?? null, subscription: sub });
      } catch (e: any) {
        console.error("[Dev] simulate-webhook error:", e?.message);
        res.status(500).json({ error: e?.message ?? "Failed to simulate webhook" });
      }
    });

    app.get("/api/dev/stripe/checkout-session/:sessionId", async (req, res) => {
      if (!await requireDevAdmin(req, res)) return;
      try {
        const stripe = await getUncachableStripeClient();
        const session = await stripe.checkout.sessions.retrieve(req.params.sessionId, {
          expand: ["line_items", "line_items.data.price.product"],
        });
        res.json({
          id: session.id,
          mode: session.mode,
          status: session.status,
          currency: session.currency,
          metadata: session.metadata,
          line_items: session.line_items?.data.map((item) => ({
            amount_total: item.amount_total,
            currency: item.currency,
            quantity: item.quantity,
            price: {
              id: item.price?.id,
              unit_amount: item.price?.unit_amount,
              currency: item.price?.currency,
              recurring: item.price?.recurring,
              metadata: item.price?.metadata,
            },
          })),
        });
      } catch (e: any) {
        res.status(500).json({ error: e?.message ?? "Failed to retrieve session" });
      }
    });
  }


  // ==================== IN-VIDEO CHECKOUT (public, no auth) ==================
  //
  // The shopper buys from the video overlay. This is the path where the 15% is
  // genuinely RETAINED: the platform creates the charge on the brand's connected
  // account, Stripe routes the brand their share and withholds our fee in the
  // same movement, and the brand stays merchant of record.
  //
  // Public because the embed runs on the brand's own site with no session. That
  // is why the PRICE IS READ FROM THE DATABASE and never from the request — a
  // public endpoint that trusts a client-supplied amount is one where the
  // shopper decides what to pay.
  app.post("/api/embed/:videoId/checkout", async (req, res) => {
    try {
      const { videoId } = req.params;
      const overlayId = Number(req.body?.overlayId);
      if (!Number.isInteger(overlayId)) {
        return res.status(400).json({ error: "overlayId is required" });
      }

      const video = await storage.getVideo(videoId);
      if (!video) return res.status(404).json({ error: "Video not found" });

      const overlays = await storage.getVideoProductOverlays(videoId);
      const overlay = overlays.find((o) => o.id === overlayId);
      if (!overlay) return res.status(404).json({ error: "Product not found" });

      // The brand being paid is the overlay's product owner. Resolved from the
      // product, not from the request.
      const product = overlay.productId ? await storage.getProduct(overlay.productId) : null;
      const brandId = product?.brandId ?? null;
      const brand = brandId ? await storage.getBrand(brandId) : null;
      const brandUser = brand?.ownerId ? await storage.getUser(brand.ownerId) : null;

      if (!brandUser) {
        return res.status(409).json({
          error: "This product is not linked to a brand that can take payments.",
          reason: "brand_not_ready",
        });
      }

      const ref = typeof req.body?.ref === "string" ? req.body.ref : (video.utmCode ?? null);
      const resolved = ref ? await storage.resolveUtmToAffiliate(ref) : null;
      const hasPublisher = !!(resolved?.affiliateId && resolved.affiliateId !== video.creatorId);

      const cfg = resolveFeeConfig(await storage.getPlatformSettings());
      // Charged in US dollars at the day's rate (server/fx.ts); the brand's own
      // price and currency are kept on the order and shown alongside.
      const { usdRate, toChargeAmount, chargeLabel, money } = await import("./fx");
      const pricedIn = (overlay.currency ?? getPlatformCurrency()).toLowerCase();
      const charge = overlay.priceCents != null && Number.isInteger(overlay.priceCents) && overlay.priceCents > 0
        ? toChargeAmount(overlay.priceCents, pricedIn, await usdRate(pricedIn))
        : null;
      const quote = quoteCheckout(
        {
          overlayId: overlay.id,
          videoId,
          name: overlay.name,
          imageUrl: overlay.imageUrl,
          priceCents: charge ? charge.amountCents : (overlay.priceCents ?? null),
          currency: charge ? charge.currency : pricedIn,
        },
        {
          brandUserId: brandUser.id,
          stripeAccountId: brandUser.stripeConnectAccountId ?? null,
          chargesEnabled: !!brandUser.stripeConnectChargesEnabled,
        },
        {
          marketplaceFeePct: cfg.marketplaceFeePct,
          creatorPct: cfg.creatorPct,
          publisherPct: cfg.publisherPct,
        },
        { hasPublisher },
      );

      if (!quote.ok) {
        return res.status(409).json({ error: quote.message, reason: quote.reason });
      }

      const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get("host")}`;
      const nonce = crypto.randomUUID();
      const session = await stripeService.createInVideoCheckout({
        brandAccountId: brandUser.stripeConnectAccountId!,
        productName: overlay.name,
        imageUrl: overlay.imageUrl,
        amountCents: quote.amountCents,
        applicationFeeCents: quote.applicationFeeCents,
        currency: quote.currency,
        description: charge?.original
          ? `Priced at ${money(charge.original.amountCents, charge.original.currency)}, charged in US dollars at today's rate.`
          : undefined,
        returnUrl: `${baseUrl}/embed/${videoId}/order-complete?session_id={CHECKOUT_SESSION_ID}`,
        metadata: {
          kind: "in_video_order",
          ...(charge?.original ? {
            pricedAmountCents: String(charge.original.amountCents),
            pricedCurrency: charge.original.currency,
            fxRate: String(charge.original.rate),
          } : {}),
          videoId,
          overlayId: String(overlay.id),
          brandUserId: brandUser.id,
          ...(video.creatorId ? { creatorId: video.creatorId } : {}),
          ...(resolved?.affiliateId ? { affiliateId: resolved.affiliateId } : {}),
          ...(ref ? { ref } : {}),
        },
        idempotencyKey: checkoutIdempotencyKey(videoId, overlay.id, nonce),
      });

      // Recorded as pending BEFORE the shopper pays, so the webhook has a row to
      // flip and cannot race ahead of us.
      await storage.createVideoOrder({
        videoId,
        overlayId: overlay.id,
        brandUserId: brandUser.id,
        creatorId: video.creatorId ?? null,
        affiliateId: resolved?.affiliateId ?? null,
        attributionRef: ref,
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: null,
        currency: quote.currency,
        amountCents: quote.amountCents,
        applicationFeeCents: quote.applicationFeeCents,
      } as any);

      res.json({
        clientSecret: session.client_secret, sessionId: session.id,
        priceLabel: charge ? chargeLabel({ ...charge, amountCents: quote.amountCents }) : null,
        converted: !!charge?.original,
      });
    } catch (error) {
      console.error("In-video checkout error:", error);
      res.status(500).json({ error: "Could not start checkout" });
    }
  });

  // ==================== EMBED ROUTES (public, no auth) ====================


  /**
   * THE PLAYLIST EMBED SCRIPT.
   *
   * buildPlaylistEmbedCode has been handing publishers a <script> tag pointing
   * at this path since the Replit migration, and the path did not exist — from
   * a placeholder domain that nobody owns. Every published playlist embed
   * fetched a missing script from the wrong host and rendered nothing, quietly,
   * because a failed async script only complains to a console the publisher is
   * not watching.
   *
   * Served as JavaScript so it can be dropped into any page. It finds its own
   * mount points by data-playlist attribute, so one script tag serves however
   * many playlists appear on a page.
   */
  app.get("/embed/playlist.js", async (req, res) => {
    res.set("Content-Type", "application/javascript");
    res.set("Cache-Control", "public, max-age=300");

    const idRaw = (req.query.id as string) || "";
    const playlistId = Number.parseInt(idRaw, 10);

    // Without ?id= the script still serves: it reads the id from the mount
    // div, which is how the generated embed code is shaped.
    const bootOnly = !Number.isInteger(playlistId) || playlistId <= 0;
    if (bootOnly) {
      const apiBase = publicOrigin(req);
      return res.send(playlistBootstrapScript(apiBase));
    }

    try {
      const playlist = await storage.getPlaylist(playlistId);
      // Only a PUBLISHED playlist renders. A draft is unpaid work in progress
      // and must not be embeddable by guessing an id.
      if (!playlist || playlist.status !== "published") {
        return res.send(`console.warn("[Materialized] Playlist ${playlistId} is not published");`);
      }

      const style = resolvePlaylistStyle(playlist as any);
      const styles = playlistFrameStyles(style);
      const flags = playlistPlaybackFlags(style);
      const apiBase = publicOrigin(req);

      const items = await storage.getPlaylistItems(playlistId);
      const resolved: any[] = [];

      for (const item of items) {
        const listing = await storage.getGlobalVideoListing(item.listingId);
        if (!listing) continue;
        const video = await storage.getVideo(listing.videoId);
        if (!video) continue;

        // PER VIDEO, not per playlist: a playlist mixes creators, and the
        // carousel must wear the brand of whoever made that video.
        const kit = await storage.getBrandKit(video.creatorId).catch(() => undefined);
        const override = await storage.getVideoCarouselOverride(video.id).catch(() => undefined);
        const carousel = widgetInlineStyles(resolveEmbedSettings(kit ?? null, override ?? null));

        // The item's own UTM — this is how the publisher's repost is
        // attributed, so it follows the item and never the playlist.
        const utm = item.utmCode || "";
        const overlays = await storage.getVideoProductOverlays(video.id);

        resolved.push({
          videoId: video.id,
          title: (video.title || "").replace(/[<>"'&]/g, ""),
          videoUrl: videoDeliveryUrl(video.videoUrl, "embed"),
          utm,
          carousel,
          products: overlays.map((o) => ({
            name: (o.name || "").replace(/[<>"'&]/g, ""),
            imageUrl: o.imageUrl,
            price: o.price,
            productUrl: appendUtm(o.productUrl, utm),
          })),
        });
      }

      res.send(playlistRenderScript({
        playlistId, apiBase, styles, flags, items: resolved,
        logoUrl: style.logoUrl,
      }));
    } catch (err) {
      console.error("[Playlist embed] failed:", err);
      res.send(`console.error("[Materialized] Playlist embed failed to load");`);
    }
  });

  // Serve embed iframe page
  app.get("/embed/:videoId", async (req, res) => {
    try {
      const video = await storage.getVideo(req.params.videoId);
      if (!video) return res.status(404).send("Video not found");

      const utm = (req.query.utm as string) || video.utmCode || "";
      const overlays = await storage.getVideoProductOverlays(video.id);
      /**
       * 25 characters, the client's number. Capped HERE rather than only in CSS:
       * ellipsis-by-width depends on the card, which now varies with the stage
       * size, so two viewers could see the same product truncated differently.
       * A character count reads the same everywhere.
       */
      const NAME_LIMIT = 25;
      const capName = (n: string) => (n.length > NAME_LIMIT ? n.slice(0, NAME_LIMIT - 1).trimEnd() + "…" : n);

      const products = overlays.map(o => ({
        name: capName((o.name || "").replace(/[<>"'&]/g, "")),
        imageUrl: o.imageUrl,
        price: o.price,
        productUrl: appendUtm(o.productUrl, utm),
        brandName: (o.brandName || "").replace(/[<>"'&]/g, ""),
        // For the in-video buy button. `buyable` is decided here, from the
        // stored price — never from anything the page can influence. The
        // AMOUNT is deliberately not sent: the checkout endpoint re-reads it
        // from the database, so nothing on this page can change what is charged.
        overlayId: o.id,
        // Sent with a click so the creator dashboard can rank products by clicks.
        productId: o.productId ?? null,
        buyable: o.priceCents != null && o.priceCents > 0,
        // A paid link (a WINK hotel). WINK's Demand Partner Agreement s.9:
        // the commercial relationship must be disclosed wherever a property
        // is promoted, so the card says so itself and no creator has to.
        affiliate: o.source === "wink",
        // A hotel's BOOK NOW opens its booking page over the video (see
        // openBook in the page), when the player is big enough to book in.
        booking: o.source === "wink" && !!o.productUrl,
        // A link with no price and its own button text (the client's APPLY NOW
        // to the sign-up page) gets a button too, which just opens the link.
        linkButton: !(o.priceCents != null && o.priceCents > 0) && !!o.buttonLabel && !!o.productUrl,
        /**
         * WHEN this product is on screen.
         *
         * These were never sent. Every overlay was appended at load and left
         * there, so two products with non-overlapping windows — 5-20s and
         * 22-40s — both showed from the first frame, side by side, under one
         * long panel. The editor stores the times, shows them, and the player
         * ignored them: "Timeline Overlays control exact timing" had never been
         * true at playback.
         */
        startTime: Number(o.startTime ?? 0) || 0,
        endTime: o.endTime == null ? null : Number(o.endTime),
        buttonLabel: (o.buttonLabel || "").replace(/[<>"'&]/g, "") || null,
      }));

      const apiBase = publicOrigin(req);

      /**
       * THE CAROUSEL'S APPEARANCE.
       *
       * Until now this page ignored every styling setting: the strip was pinned
       * bottom in hard-coded CSS, the button was a hard-coded #1351aa, and the
       * label read "Buy" whatever the creator chose. The embed is the ONLY
       * place a viewer sees a carousel, so a brand could style theirs, watch
       * the preview change, publish, and find the platform's default blue on
       * their own site.
       *
       * resolveEmbedSettings sanitises as it merges — these values are
       * creator-controlled text and this markup is served inside a brand's page.
       */
      const brandKit = await storage.getBrandKit(video.creatorId).catch(() => undefined);
      const carouselOverride = await storage.getVideoCarouselOverride(video.id).catch(() => undefined);
      const carousel = resolveEmbedSettings(brandKit ?? null, carouselOverride ?? null);
      // Declare any uploaded typeface this carousel names, or the browser has
      // never heard of the family and silently renders system-ui.
      const fontFaces = await embedFontFaceCss(carousel, (id) => storage.getBrandFontById(id));

      res.set("Content-Type", "text/html");
      res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${(video.title || "Materialized Video").replace(/[<>"'&]/g, "")}</title>
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    /* The stage is the VIDEO, not the iframe.
       #player used to fill the viewport with the video letterboxed inside it by
       object-fit, and every overlay — carousel, checkout, end screen — anchored
       to the iframe. On a 9:16 Reels clip in a 16:9 embed that is 474px of black
       bar each side: a "left" carousel sat entirely on the bar, and even the
       bottom strip was only 27% over the picture. Measured on the live embed.
       So body does the centring and #player is sized to the video's own aspect
       by fitPlayer() below, which puts every overlay back on the footage for any
       shape of video. */
    /* Transparent, not black: a vertical video in a wider embed box would
       otherwise sit in a black frame on the brand's page (client, 10 Nov 2026).
       The stage below is the video, so nothing else needs a background. */
    html,body{background:transparent}
    body{overflow:hidden;font-family:-apple-system,sans-serif;width:100vw;height:100vh;display:flex;align-items:center;justify-content:center;margin:0}
    /* Falls back to the full frame until loadedmetadata arrives, so a slow or
       failed video shows the loader where it always was rather than collapsing
       the stage to nothing. fitPlayer() replaces these with explicit pixels. */
    #player{position:relative;display:flex;align-items:center;justify-content:center;width:100vw;height:100vh;max-width:100vw;max-height:100vh}
    video{width:100%;height:100%;object-fit:contain;display:block}
    #loader{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:10}
    .spinner{width:40px;height:40px;border:3px solid rgba(255,255,255,0.2);border-top-color:#677A67;border-radius:50%;animation:spin 0.8s linear infinite}
    @keyframes spin{to{transform:rotate(360deg)}}
    /* ── The carousel's design (30 Sep 2026: "more premium and high quality
       and refined") ──────────────────────────────────────────────────────
       A glass dock that floats over the footage and is as big as its
       products, square product shots with a hairline edge, a clear type
       hierarchy (spaced brand, lighter name, crisp price), a slim button, and
       cards that rise in when their moment comes. Sizes come from --card-*
       variables that fitPlayer() sets from the video's own size. Everything a
       creator chooses (colours, fonts, sizes, toggles, position) is layered
       on by the per-video block after this, so none of it is decided here. */
    #carousel{position:absolute;bottom:var(--edge,12px);left:50%;right:auto;transform:translateX(-50%);display:flex;gap:var(--gap,6px);overflow-x:auto;padding:var(--card-pad,6px);scrollbar-width:none;z-index:5;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;animation:mtz-fade .35s ease-out}
    #carousel::-webkit-scrollbar{display:none}
    /* No products yet, no panel. The container is styled — background, radius,
       padding — from the video's carousel settings, so an empty one still
       painted a translucent slab over the footage with nothing in it. */
    #carousel:empty{display:none}
    .product-card{flex:0 0 auto;position:relative;display:flex;flex-direction:column;width:var(--card-w,96px);padding:var(--card-pad,6px);text-decoration:none;color:inherit;cursor:pointer;scroll-snap-align:start;-webkit-tap-highlight-color:transparent;transition:transform .3s cubic-bezier(.2,.8,.2,1),background-color .3s;animation:mtz-rise .45s cubic-bezier(.2,.8,.2,1) backwards}
    @media (hover:hover){
      .product-card:hover{transform:translateY(-2px);background-color:rgba(255,255,255,.06)}
      .product-card:hover .thumb img{transform:scale(1.05)}
    }
    .product-card:active{transform:scale(.97)}
    .product-card:focus-visible{outline:2px solid rgba(255,255,255,.85);outline-offset:2px}
    .product-card .thumb{position:relative;width:100%;aspect-ratio:1/1;overflow:hidden;background:rgba(255,255,255,.08)}
    .product-card .thumb img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .6s cubic-bezier(.2,.8,.2,1)}
    /* The photo's hairline edge. It was an inset shadow on .thumb, which is
       painted UNDER the photo, so it never showed. Mid-grey, so it reads on a
       white product shot and on a dark one alike. */
    .product-card .thumb::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px rgba(128,128,128,.26);pointer-events:none}
    /* ── "This opens" (4 Dec 2026) ─────────────────────────────────────────
       A card with a button says it can be pressed. A card that is only a link
       said so by lifting under the pointer, and a phone has no pointer: there
       it was a picture with a name. So a link-only card carries an arrow chip,
       on the corner of its photo, or under its text when there is no photo
       (or photos are switched off). On a touch screen the chip beats twice as
       the card arrives, then stays still. It is decoration for the link the
       whole card already is: aria-hidden, and it takes no clicks. */
    .go-chip{position:relative;flex:0 0 auto;display:flex;align-items:center;justify-content:center;border-radius:50%;pointer-events:none}
    .go-chip svg{width:54%;height:54%;display:block}
    .thumb .go-chip{position:absolute;z-index:1;right:max(3px,6cqw);bottom:max(3px,6cqw);width:clamp(15px,24cqw,28px);height:clamp(15px,24cqw,28px);color:#fff;background:rgba(14,14,18,.52);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.32),0 1px 3px rgba(0,0,0,.3)}
    .go-row{display:none;flex:1 1 auto;align-items:flex-end;justify-content:flex-end;padding-top:6px}
    .product-card.no-thumb .go-row{display:flex}
    .go-row .go-chip{width:var(--chip,16px);height:var(--chip,16px);background:rgba(128,128,128,.28);background:color-mix(in srgb,currentColor 16%,transparent);box-shadow:inset 0 0 0 .5px rgba(128,128,128,.5);box-shadow:inset 0 0 0 .5px color-mix(in srgb,currentColor 34%,transparent)}
    @media (hover:hover){.product-card:hover .go-chip{transform:scale(1.08)}}
    .go-chip{transition:transform .2s cubic-bezier(.2,.8,.2,1)}
    @media (hover:none){
      /* The press is the only feedback a finger gets: make it show. */
      .product-card:active{background-color:rgba(128,128,128,.2)}
      .go-chip{animation:mtz-beat .9s cubic-bezier(.4,0,.2,1) .55s 2}
    }
    @keyframes mtz-beat{0%,100%{transform:scale(1)}45%{transform:scale(1.16)}}
    /* The brand line truncates exactly like the product name. It never had a
       base rule at all — only color and font from the per-video block — so a
       long brand ran the full width of the strip and three cards' worth of
       "MATERIALIZED FASHION" collided into one another. */
    .product-brand{margin-top:calc(var(--card-pad,6px) + 1px);font-weight:600;letter-spacing:.12em;text-transform:uppercase;opacity:.62;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;line-height:1.3}
    /* The client asked for 5px more air between the brand line and the title,
       and again before the button. The card has no fixed height, so it grows to
       take it rather than squeezing the text. */
    /* Two lines, as fashion sites set product names: one line cut "Sage Linen
       Blazer" to "Sage Linen Bl…". Always two lines tall, so cards align. */
    /* Long words break at a hyphen ("Trave-liGo"), never mid-word with no
       mark ("TraveliG / o"), which reads as broken. */
    .product-name{margin-top:calc(clamp(2px,0.5vw,4px) + 5px);font-weight:500;letter-spacing:-.005em;line-height:1.25;min-height:2.5em;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:break-word;-webkit-hyphens:auto;hyphens:auto}
    /* A short stage (a landscape video in a small frame) gets a compact card:
       no brand line and no height held for a second line of name, so the
       products don't cover the picture. */
    #player.compact .product-brand{display:none}
    /* One line when the name fits on one, two when it does not: a single
       clamped line cut "Silver Pumps" to "Silver…" on a phone (4 Dec 2026). */
    #player.compact .product-name{min-height:1.25em;margin-top:4px}
    #player.compact .buy-btn{margin-top:0}
    /* One line always: "from $1,240" wrapping made its card taller than the rest. */
    .product-price{margin-top:2px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.01em;opacity:.9;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    /* Takes up the height difference between cards, so every button in a row
       sits on the same line, with at least 8px above it (5px when compact). */
    .card-spacer{flex:1 1 auto;min-height:8px}
    #player.compact .card-spacer{min-height:5px}
    .product-card .buy-btn{margin-top:0}
    /* A dock with more cards than fit fades at the edge it scrolls toward,
       so the cut-off card reads as "more this way", not as broken. */
    #carousel.fade-r{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 28px),transparent)}
    #carousel.fade-l{-webkit-mask-image:linear-gradient(90deg,transparent,#000 28px);mask-image:linear-gradient(90deg,transparent,#000 28px)}
    #carousel.fade-l.fade-r{-webkit-mask-image:linear-gradient(90deg,transparent,#000 28px,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(90deg,transparent,#000 28px,#000 calc(100% - 28px),transparent)}
    #carousel.fade-b{-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(180deg,#000 calc(100% - 28px),transparent)}
    #carousel.fade-t{-webkit-mask-image:linear-gradient(180deg,transparent,#000 28px);mask-image:linear-gradient(180deg,transparent,#000 28px)}
    #carousel.fade-t.fade-b{-webkit-mask-image:linear-gradient(180deg,transparent,#000 28px,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(180deg,transparent,#000 28px,#000 calc(100% - 28px),transparent)}
    .buy-btn{margin-top:8px;width:100%;height:var(--btn-h,24px);display:flex;align-items:center;justify-content:center;border:0;padding:0 8px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 1px 2px rgba(0,0,0,.3);transition:filter .2s,transform .18s cubic-bezier(.2,.8,.2,1),background-color .12s ease-out,color .12s ease-out}
    /* Hovered, the button grows and flicks to its hover colours (client, 2 Dec
       2026). The colours are per video, from embedCarouselCss. Only where there
       is a real pointer: on a phone a hover state sticks after the tap. */
    @media (hover:hover){.buy-btn:hover,.product-card:hover span.buy-btn{transform:scale(1.06)}}
    .buy-btn:active,.product-card:active span.buy-btn{transform:scale(.97)}
    /* The end-of-video list (commerce off): the last frame frosted, a small
       heading, one glass row per product. */
    #end-list{position:absolute;inset:0;z-index:6;display:none;flex-direction:column;align-items:center;justify-content:center;padding:var(--edge,12px);background:linear-gradient(180deg,rgba(0,0,0,.5),rgba(0,0,0,.78));-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);overflow-y:auto;animation:mtz-fade .4s ease-out}
    #end-list .end-title{font-size:calc(var(--card-brand,8px) * 1.15);letter-spacing:.2em;text-transform:uppercase;font-weight:600;color:rgba(255,255,255,.72);margin-bottom:12px}
    #end-list .end-rows{width:100%;max-width:440px;display:flex;flex-direction:column;gap:8px}
    .end-row{display:flex;align-items:center;gap:12px;padding:8px;border-radius:14px;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,.09);text-decoration:none;color:inherit;animation:mtz-rise .45s cubic-bezier(.2,.8,.2,1) backwards;transition:background-color .2s}
    .end-row:hover{background:rgba(255,255,255,.13)}
    .end-row .product-brand{margin-top:0}
    .end-row .product-name{min-height:0;-webkit-line-clamp:1;margin-top:2px}
    /* ── Paid-link disclosure (WINK hotels; WINK's Demand Partner Agreement
       s.9). A frosted pill on the photo's corner, sized from the PHOTO (a
       container query), not the screen, so it is the same proportion on a
       phone and a 4K monitor. Under 64px of photo it reads "Ad", which fits
       where "Affiliate" would be squeezed. With photos switched off, the
       .aff-text line under the price carries it instead (embedCarousel.ts). */
    .product-card .thumb{container-type:inline-size}
    .aff-tag{position:absolute;top:max(3px,6cqw);left:max(3px,6cqw);z-index:1;display:inline-flex;align-items:center;padding:.3em .62em;border-radius:999px;background:rgba(14,14,18,.46);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.28),0 1px 3px rgba(0,0,0,.22);color:rgba(255,255,255,.96);font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-weight:600;font-size:9px;font-size:clamp(6.5px,11.5cqw,10px);line-height:1;letter-spacing:.02em;white-space:nowrap;pointer-events:none}
    .aff-tag .aff-short{display:none}
    @container (max-width:63.9px){.aff-tag .aff-long{display:none}.aff-tag .aff-short{display:inline}}
    .aff-text{display:none;margin-top:3px;font-size:calc(var(--card-price,10px) * .82);font-weight:500;letter-spacing:.02em;opacity:.6;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .end-row .aff-text{display:block;margin-top:3px}
    .end-thumb{width:52px;height:52px;object-fit:cover;border-radius:10px;flex:0 0 auto;box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}
    .end-cta{width:auto;flex:0 0 auto;margin-top:0;padding:0 14px}
    @keyframes mtz-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
    @keyframes mtz-fade{from{opacity:0}to{opacity:1}}
    @media (prefers-reduced-motion:reduce){.product-card,#carousel,.go-chip{animation:none}.product-card,.product-card .thumb img,.go-chip{transition:none}}
    /* The checkout sits OVER the video, inside the same frame — the shopper
       never leaves the brand's page. */
    #pay{position:absolute;inset:0;background:rgba(12,14,16,.92);z-index:20;display:none;overflow-y:auto;padding:12px}
    #pay.open{display:block}
    #pay-close{position:absolute;top:8px;right:10px;z-index:21;border:0;background:rgba(255,255,255,.9);border-radius:999px;width:26px;height:26px;font-size:15px;line-height:1;cursor:pointer}
    #pay-inner{background:#fff;border-radius:10px;max-width:460px;margin:26px auto;overflow:hidden}
    #pay-err{color:#fff;text-align:center;font-size:12px;padding:18px;font-family:-apple-system,sans-serif}
    #pay-note{display:none;color:#fff;text-align:center;font-size:12px;margin:22px auto -14px;max-width:460px;font-family:-apple-system,sans-serif;opacity:.85}
    /* In-video booking (client, 2 Dec 2026): BOOK NOW on a hotel card opens the
       hotel's booking page over the video, inside the same frame, as checkout
       does for a product. The page is the booking partner's own, so dates,
       rooms and payment are theirs; the bar above it is ours. */
    #book{position:absolute;inset:0;z-index:20;display:none;flex-direction:column;background:#0c0e10;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    #book.open{display:flex;animation:mtz-book-in .22s cubic-bezier(.2,.8,.2,1)}
    @keyframes mtz-book-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
    #book-bar{flex:0 0 auto;display:flex;align-items:center;gap:10px;min-height:40px;padding:6px 8px 6px 12px;color:#fff;border-bottom:1px solid rgba(255,255,255,.12)}
    #book-name{flex:1 1 auto;min-width:0;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #book-aff{flex:0 0 auto;font-size:10px;letter-spacing:.04em;text-transform:uppercase;padding:3px 8px;border-radius:999px;background:rgba(255,255,255,.12);color:rgba(255,255,255,.85)}
    #book-out{flex:0 0 auto;font-size:11px;color:rgba(255,255,255,.8);text-decoration:underline;text-underline-offset:2px;white-space:nowrap}
    #book-out:hover{color:#fff}
    #book-close{flex:0 0 auto;border:0;background:rgba(255,255,255,.92);color:#111;border-radius:999px;width:28px;height:28px;font-size:16px;line-height:1;cursor:pointer}
    #book-close:focus-visible,#book-out:focus-visible{outline:2px solid #fff;outline-offset:2px}
    #book-body{position:relative;flex:1 1 auto;min-height:0;background:#fff}
    #book-frame{position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff}
    #book-load{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#fff;color:#555;font-size:12px;gap:10px}
    #book-load.done{display:none}
    #book-load i{width:16px;height:16px;border-radius:50%;border:2px solid rgba(0,0,0,.15);border-top-color:#111;animation:mtz-book-spin .8s linear infinite}
    @keyframes mtz-book-spin{to{transform:rotate(360deg)}}
    @media (max-width:419px){#book-aff{display:none}}
    @media (prefers-reduced-motion:reduce){#book.open{animation:none}#book-load i{animation:none}.buy-btn{transition:none}}
    /* ── This video's carousel styling, generated from the brand kit and any
          per-video override. Everything below has been through
          sanitiseSettings; see server/embedCarousel.ts. ─────────────────── */
${fontFaces}
${embedCarouselCss(carousel)}
  </style>
  ${embedGoogleFontLinks(carousel)}
</head>
<body>
  <div id="player">
    <div id="loader"><div class="spinner"></div></div>
    <div id="playbtn" style="display:none;position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:11;cursor:pointer;width:72px;height:72px;background:rgba(255,255,255,.9);border-radius:50%;align-items:center;justify-content:center" onclick="document.getElementById('vid').play();this.style.display='none'">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="#333" style="margin-left:4px"><polygon points="5,3 19,12 5,21"/></svg>
    </div>
    <!-- No loop when commerce is off: the end-of-video product list is
         triggered by "ended", which a looping video never emits. -->
    <video id="vid" muted ${carousel.commerceEnabled ? "loop" : ""} playsinline preload="auto"></video>
    <div id="carousel"></div>
    <div id="pay">
      <button id="pay-close" onclick="closePay()" aria-label="Close">&times;</button>
      <div id="pay-note"></div>
      <div id="pay-inner"><div id="checkout"></div></div>
      <div id="pay-err" style="display:none"></div>
    </div>
    <div id="book" role="dialog" aria-modal="true" aria-label="Book your stay">
      <div id="book-bar">
        <span id="book-name"></span>
        <span id="book-aff" title="Paid link: bookings through it earn a commission">Affiliate link</span>
        <a id="book-out" target="_blank" rel="noopener">Open in a new tab</a>
        <button id="book-close" type="button" onclick="closeBook()" aria-label="Close booking">&times;</button>
      </div>
      <div id="book-body">
        <div id="book-load"><i></i><span>Loading rooms and rates</span></div>
        <iframe id="book-frame" title="Hotel booking" allow="payment *" referrerpolicy="strict-origin-when-cross-origin"></iframe>
      </div>
    </div>
  </div>
  <script>
    var utm="${utm.replace(/[<>"'\\]/g, "")}",videoId="${video.id}",apiBase="${apiBase}",CURRENCY_SYMBOL="${embedCurrencySymbol()}",PK="${process.env.STRIPE_PUBLISHABLE_KEY || ""}",BUY_LABEL=${JSON.stringify(carousel.buttonLabel)},COMMERCE_ON=${carousel.commerceEnabled};
    // A price typed as a number gets the currency sign; a label that already
    // says what it is ("from $142" on a WINK hotel, "£20") is shown as it is.
    function priceText(v){v=String(v);return /^[0-9]/.test(v)?CURRENCY_SYMBOL+v:v;}
    var AFF_LABEL="Affiliate",AFF_TITLE="Paid link: bookings through it earn a commission";
    var vid=document.getElementById("vid");
    // Transformed server-side by videoDeliveryUrl — the raw original is never
    // sent to the browser, and the embed and the widget can no longer drift to
    // different widths the way two hand-rolled string replaces did.
    var rawUrl="${videoDeliveryUrl(video.videoUrl, "embed").replace(/[<>"'\\]/g, "")}";
    vid.src=rawUrl;
    vid.addEventListener("playing",function(){
      document.getElementById("loader").style.display="none";
      document.getElementById("playbtn").style.display="none";
    });
    /**
     * Ask to play straight away, and again when the browser says it can.
     *
     * This used to wait for "canplay" before calling play(). iPhone Safari
     * does not buffer a video until it has been asked to play, so "canplay"
     * never came and the loader span for ever, on the player's own page and
     * inside every embed (seen 3 Dec 2026 on a real iPhone and the simulator;
     * desktop browsers buffer first, so it only ever showed on phones). A
     * muted, inline video is allowed to start without a tap. When the phone
     * refuses anyway (Low Power Mode), the loader gives way to the play
     * button; a play() cut short by a deliberate pause is not a refusal.
     */
    function tryPlay(){
      var p=vid.play();
      if(p&&p.catch)p.catch(function(e){
        if(e&&e.name==="AbortError")return;
        document.getElementById("loader").style.display="none";
        document.getElementById("playbtn").style.display="flex";
      });
    }
    vid.addEventListener("canplay",function(){
      document.getElementById("loader").style.display="none";
      tryPlay();
    });
    tryPlay();
    var products=${JSON.stringify(products)};
    /**
     * Fit the stage to the video's aspect ratio inside the iframe.
     *
     * Without this the overlays anchor to the iframe while the picture is
     * letterboxed inside it, so their position means nothing on any video whose
     * shape does not match the embed box — which is every phone video in a
     * default 16:9 embed.
     */
    function fitPlayer(){
      var p=document.getElementById("player"),v=document.getElementById("vid");
      if(!v.videoWidth||!v.videoHeight)return;
      var ar=v.videoWidth/v.videoHeight,W=window.innerWidth,H=window.innerHeight;
      var w=W,h=W/ar;
      if(h>H){h=H;w=H*ar;}
      p.style.width=w+"px";p.style.height=h+"px";

      /**
       * Cards are sized from the STAGE, not the viewport.
       *
       * They used to be clamp(...,18vw,...). Once the stage became the video
       * rather than the whole frame, a 9:16 clip in a 450px-tall embed left a
       * 207px stage inside an 800px viewport — so 18vw still resolved against
       * 800 and three 120px cards were laid into 207px of space. Two of them
       * were sliced in half, which reads as broken rather than scrollable.
       */
      /* Sized from the smaller of the stage's width and 1.25x its height, so a
         landscape video on a phone (390x220) gets a carousel in proportion to
         its short side instead of one that covers most of the picture. The
         same numbers are used for the downloaded clip (server/shareClip.ts). */
      var base=Math.min(w,h*1.25),c=function(lo,v,hi){return Math.max(lo,Math.min(hi,v))+"px"};
      // Width from the stage, and never so tall a card that the dock covers
      // more than about a third of a landscape frame.
      // 58px at the least: below that a button cannot hold "BOOK NOW" at a
      // readable size.
      p.style.setProperty("--card-w", c(58,Math.min(w*0.24,h*0.15),128));
      p.classList.toggle("compact", h<320);
      p.style.setProperty("--card-pad", c(4,base*0.012,7));
      p.style.setProperty("--gap", c(3,base*0.01,6));
      p.style.setProperty("--edge", c(8,base*0.03,16));
      // Upper limits let a full-screen desktop player have cards in
      // proportion to it (they stopped at 104px, a postage stamp at 1920px).
      p.style.setProperty("--card-brand", c(6.5,base*0.021,9));
      p.style.setProperty("--card-name", c(8.5,base*0.03,13));
      p.style.setProperty("--card-price", c(8,base*0.028,12));
      p.style.setProperty("--card-buy", c(7,base*0.022,10.5));
      p.style.setProperty("--btn-h", c(18,base*0.062,30));
      p.style.setProperty("--chip", c(15,base*0.046,22));
    }
    (function(){
      var v=document.getElementById("vid");
      v.addEventListener("loadedmetadata",fitPlayer);
      window.addEventListener("resize",fitPlayer);
      if(v.videoWidth)fitPlayer();
    })();

    var carousel=document.getElementById("carousel");
    function spacer(){var s=document.createElement("span");s.className="card-spacer";s.setAttribute("aria-hidden","true");return s;}
    /** The arrow chip of a link-only card (see "This opens" in the styles). */
    function goChip(){var g=document.createElement("span");g.className="go-chip";g.setAttribute("aria-hidden","true");g.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8.5 7H17v8.5"/></svg>';return g;}
    /** Each card with the window it belongs to. See syncOverlays below. */
    var timedCards=[];
    products.forEach(function(p){
      var a=document.createElement("a");
      a.href=p.productUrl||"#";a.target="_blank";a.rel="noopener";a.className="product-card";
      // The product shot sits in a square frame, cropped to fill it.
      if(p.imageUrl){var th=document.createElement("div");th.className="thumb";var img=document.createElement("img");img.src=p.imageUrl;img.alt=p.name;img.loading="lazy";img.decoding="async";th.appendChild(img);a.appendChild(th);}
      // Paid link: the label sits on the photo, or above the text when there is none.
      if(p.affiliate&&p.imageUrl){var at=document.createElement("span");at.className="aff-tag";at.title=AFF_TITLE;at.setAttribute("aria-label",AFF_TITLE);at.innerHTML='<span class="aff-long">'+AFF_LABEL+'</span><span class="aff-short">Ad</span>';a.querySelector(".thumb").appendChild(at);}
      // The brand line. brandTitleColor had nothing of its own to color, so
      // it had been pointed at the price — which is what the client saw as
      // "Brand Title color changes the Price color".
      if(p.brandName){var bd=document.createElement("div");bd.className="product-brand";bd.textContent=p.brandName;a.appendChild(bd);}
      var nameDiv=document.createElement("div");nameDiv.className="product-name";nameDiv.textContent=p.name;a.appendChild(nameDiv);
      if(p.price){var priceDiv=document.createElement("div");priceDiv.className="product-price";priceDiv.textContent=priceText(p.price);a.appendChild(priceDiv);}
      // The disclosure as text, shown when there is no photo to carry the pill.
      if(p.affiliate){var tx=document.createElement("div");tx.className="aff-text";tx.textContent=AFF_LABEL+" link";tx.title=AFF_TITLE;if(!p.imageUrl)tx.style.display="block";a.appendChild(tx);}
      if(!p.imageUrl)a.classList.add("no-thumb");
      // Only a link, no button: the arrow chip says the card opens. One on
      // the photo, and one under the text for when there is no photo to carry
      // it (the styles show whichever applies).
      if(p.productUrl&&!p.buyable&&!p.linkButton){
        a.classList.add("go-card");
        var gth=a.querySelector(".thumb");if(gth)gth.appendChild(goChip());
        var gr=document.createElement("span");gr.className="go-row";gr.appendChild(goChip());a.appendChild(gr);
      }
      a.addEventListener("click",function(ev){
        track("click",p.productId?{productId:p.productId}:null);
        // A hotel books inside the video. A modified click (new tab, new
        // window) or a player too small to book in keeps the plain link.
        if(p.booking&&!ev.metaKey&&!ev.ctrlKey&&!ev.shiftKey&&!ev.altKey&&ev.button===0&&canBookHere()){ev.preventDefault();openBook(p,a);}
      });
      carousel.appendChild(a);
      // Remembered with its window so timeupdate can show and hide it.
      timedCards.push({el:a,start:Number(p.startTime)||0,end:p.endTime==null?Infinity:Number(p.endTime)});

      // Buy in-video. Only rendered when the SERVER said this product has a
      // price; the amount itself is never sent from here.
      if(p.buyable){
        var b=document.createElement("button");
        // The creator's chosen label, not the word "Buy" — this was hard-coded
        // here, so the Button Label setting changed the preview and nothing else.
        // This product's own label when it has one; the video's setting otherwise.
        a.appendChild(spacer());
        b.className="buy-btn";b.type="button";b.textContent=p.buttonLabel||BUY_LABEL;
        b.addEventListener("click",function(ev){ev.preventDefault();ev.stopPropagation();openPay(p.overlayId);});
        a.appendChild(b);
      }else if(p.linkButton){
        // Inside the card's link, so a tap goes where the card goes.
        a.appendChild(spacer());
        var lb=document.createElement("span");
        lb.className="buy-btn";lb.textContent=p.buttonLabel;
        a.appendChild(lb);
      }
    });

    /**
     * Every button label fits its button, whatever the screen and whatever
     * the creator typed ("BOOK NOW" in a 44px card spilled out of both sides).
     * A label that is too wide first loses its wide letter-spacing and side
     * padding, then shrinks just enough to fit, never below 6px. Measured with
     * the text left-aligned, because centred overflow hides on the left.
     * Re-run whenever the dock changes size: cards appearing at their moment,
     * a resize, or the creator's font finishing loading.
     */
    function fitButtons(){
      fitNames();
      fitBrands();
      var bs=carousel.querySelectorAll(".product-card .buy-btn");
      for(var i=0;i<bs.length;i++){
        var b=bs[i];
        if(!b.offsetParent)continue;
        b.style.letterSpacing="";b.style.paddingLeft="";b.style.paddingRight="";b.style.fontSize="";
        b.style.justifyContent="flex-start";
        var over=b.scrollWidth>b.clientWidth+0.5;
        if(over){
          b.style.letterSpacing=".02em";b.style.paddingLeft="4px";b.style.paddingRight="4px";
          if(b.scrollWidth>b.clientWidth+0.5){
            var fs=parseFloat(getComputedStyle(b).fontSize)||9;
            var room=b.clientWidth-8,need=b.scrollWidth-8;
            if(need>0)b.style.fontSize=Math.max(7,Math.floor(fs*room/need*10)/10)+"px";
          }
        }
        b.style.justifyContent="";
      }
    }
    /**
     * A name whose longest word is wider than the card ("TraveliGo" in a
     * narrow card) is set a little smaller, down to 8px, so the word fits on
     * its line instead of being split with no hyphen. Most names are never
     * touched: only a word that cannot fit triggers it.
     */
    /** Width of the longest word of a name, however the browser has wrapped it. */
    function longestWord(n){
      var t=n.firstChild,txt=t.textContent||"",at=0,widest=0,words=txt.split(" ");
      for(var k=0;k<words.length;k++){
        var len=words[k].length;
        // A word with its own hyphen ("Hand-rolled") may break there; judge its parts.
        var parts=words[k].split("-"),off=at;
        for(var q=0;q<parts.length;q++){
          var pl=parts[q].length+(q<parts.length-1?1:0);
          if(pl>3){var rg=document.createRange();rg.setStart(t,off);rg.setEnd(t,off+pl);
            var rs=rg.getClientRects(),wsum=0;for(var z=0;z<rs.length;z++)wsum+=rs[z].width;
            if(wsum>widest)widest=wsum;}
          off+=pl;
        }
        at+=len+1;
      }
      return widest;
    }
    function fitNames(){
      var ns=carousel.querySelectorAll(".product-card .product-name");
      for(var i=0;i<ns.length;i++){
        var n=ns[i];
        if(!n.offsetParent||!n.firstChild)continue;
        n.style.fontSize="";
        var room=n.clientWidth;if(!room)continue;
        // Shrink and re-measure until the longest word sits on one line: a
        // single scale is not exact, since a split word is measured in pieces.
        for(var pass=0;pass<5;pass++){
          var widest=longestWord(n);
          if(widest<=room-1)break;
          var fs=parseFloat(getComputedStyle(n).fontSize)||10;
          if(fs<=8)break;
          n.style.fontSize=Math.max(8,Math.floor(fs*Math.min(0.97,(room-2)/widest)*10)/10)+"px";
        }
      }
    }
    /**
     * The brand line is never cut off (10 Dec 2026: "MATERIALIZED FASHION"
     * read "MATERIALIZ..." in the larger serif of the default card). A brand
     * too wide for its card first gives up a little size (to 85%) to stay on
     * one line; a brand of several words then takes a second line, as a
     * magazine would set it; only if two lines are still not enough does it
     * shrink further, down to 60% and never below 7px, breaking inside a word
     * as the very last resort.
     */
    function fitBrands(){
      var bs=carousel.querySelectorAll(".product-card .product-brand");
      for(var i=0;i<bs.length;i++){
        var b=bs[i];
        if(!b.offsetParent)continue;
        b.style.fontSize="";b.style.whiteSpace="";b.style.overflowWrap="";b.style.textOverflow="";
        if(b.scrollWidth<=b.clientWidth+0.5)continue;
        var base=parseFloat(getComputedStyle(b).fontSize)||10,floor=Math.max(7,base*0.6),fs=base;
        var over=function(){return b.scrollWidth>b.clientWidth+0.5;};
        var shrinkTo=function(min){
          for(var pass=0;pass<6&&over()&&fs>min;pass++){
            var cs=getComputedStyle(b),pad=(parseFloat(cs.paddingLeft)||0)+(parseFloat(cs.paddingRight)||0);
            fs=Math.max(min,Math.floor(fs*Math.min(0.97,(b.clientWidth-pad)/(b.scrollWidth-pad))*10)/10);
            b.style.fontSize=fs+"px";
          }
        };
        shrinkTo(Math.max(floor,base*0.85));
        if(!over())continue;
        if((b.textContent||"").trim().indexOf(" ")>-1){
          // Two lines at most: shrink while a third line or a too-long word remains.
          b.style.whiteSpace="normal";b.style.textOverflow="clip";
          var lines=function(){var lh=parseFloat(getComputedStyle(b).lineHeight)||fs*1.1;return Math.round(b.clientHeight/lh);};
          for(var k=0;k<8&&(lines()>2||over())&&fs>floor;k++){fs=Math.max(floor,Math.round(fs*0.94*10)/10);b.style.fontSize=fs+"px";}
        }else{
          shrinkTo(floor);
        }
        if(over()){b.style.whiteSpace="normal";b.style.overflowWrap="anywhere";b.style.textOverflow="clip";}
      }
    }
    /** The edge fade, only on the side(s) there is more to scroll to. */
    function updateFades(){
      var col=getComputedStyle(carousel).flexDirection==="column";
      var pos=col?carousel.scrollTop:carousel.scrollLeft;
      var max=col?carousel.scrollHeight-carousel.clientHeight:carousel.scrollWidth-carousel.clientWidth;
      carousel.classList.toggle(col?"fade-t":"fade-l",max>2&&pos>2);
      carousel.classList.toggle(col?"fade-b":"fade-r",max>2&&pos<max-2);
      carousel.classList.remove(col?"fade-l":"fade-t");carousel.classList.remove(col?"fade-r":"fade-b");
    }
    carousel.addEventListener("scroll",updateFades,{passive:true});
    if(window.ResizeObserver){new ResizeObserver(function(){fitButtons();updateFades();}).observe(carousel);}
    window.addEventListener("resize",function(){fitButtons();updateFades();});
    if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitButtons);
    requestAnimationFrame(function(){fitButtons();updateFades();});

    /**
     * Show each product only during its own seconds.
     *
     * The whole strip used to appear at the first frame and stay to the last.
     * The panel is hidden outright when nothing is due, rather than left as an
     * empty bar over the footage — the container carries the background, so an
     * empty one is a smear across the picture.
     *
     * Driven by timeupdate, which fires roughly 4x a second: cheap for a
     * handful of cards, and it follows scrubbing for free.
     */
    function syncOverlays(){
      var t=vid.currentTime,any=false,shown=0,arrived=false;
      for(var i=0;i<timedCards.length;i++){
        var c=timedCards[i],on=t>=c.start&&t<c.end;
        // Cards arriving together rise in one after another.
        if(on&&c.el.style.display==="none"){c.el.style.animationDelay=(shown*60)+"ms";arrived=true;}
        c.el.style.display=on?"":"none";
        if(on){any=true;shown++;}
      }
      carousel.style.display=any?"":"none";
      // A hidden card cannot be measured, so its name and button are fitted
      // when it arrives. The resize observer does not cover this: a card that
      // takes over from one of the same size leaves the panel's size as it
      // was, and its long word was split ("Membershi / p", 4 Dec 2026).
      if(arrived){fitButtons();updateFades();}
    }
    if(timedCards.length){
      vid.addEventListener("timeupdate",syncOverlays);
      vid.addEventListener("seeked",syncOverlays);
      vid.addEventListener("loadedmetadata",syncOverlays);
      syncOverlays();
    }

    // ── In-video checkout ───────────────────────────────────────────────────
    // Stripe's embedded Checkout, mounted over the video. Stripe.js loads only
    // when someone actually presses Buy, so a video nobody buys from costs the
    // host page nothing.
    var _checkout=null;
    function payError(msg){
      document.getElementById("checkout").innerHTML="";
      var e=document.getElementById("pay-err");
      e.textContent=msg;e.style.display="block";
      document.getElementById("pay").classList.add("open");
    }
    function closePay(){
      document.getElementById("pay").classList.remove("open");
      document.getElementById("pay-err").style.display="none";
      document.getElementById("pay-note").style.display="none";
      if(_checkout){try{_checkout.destroy()}catch(e){}_checkout=null;}
      vid.play().catch(function(){});
    }
    /**
     * In-video booking. The booking page needs room to pick dates and pay, so
     * a small player (a 560x315 embed, a narrow phone column) opens it in a
     * new tab as before.
     */
    var BOOK_MIN_W=340,BOOK_MIN_H=440,_bookFrom=null;
    function canBookHere(){var r=document.getElementById("player").getBoundingClientRect();return r.width>=BOOK_MIN_W&&r.height>=BOOK_MIN_H;}
    function openBook(p,from){
      var box=document.getElementById("book"),frame=document.getElementById("book-frame"),load=document.getElementById("book-load");
      _bookFrom=from||null;
      vid.pause();
      document.getElementById("book-name").textContent=p.name||"Book your stay";
      document.getElementById("book-out").href=p.productUrl;
      load.classList.remove("done");
      frame.onload=function(){load.classList.add("done");};
      frame.src=p.productUrl;
      box.classList.add("open");
      document.getElementById("book-close").focus();
    }
    function closeBook(){
      var box=document.getElementById("book");
      if(!box.classList.contains("open"))return;
      box.classList.remove("open");
      // Unload the booking page, so it stops running behind the video.
      var frame=document.getElementById("book-frame");frame.onload=null;frame.src="about:blank";
      vid.play().catch(function(){});
      if(_bookFrom&&_bookFrom.focus){try{_bookFrom.focus()}catch(e){}}
      _bookFrom=null;
    }
    document.addEventListener("keydown",function(ev){if(ev.key==="Escape")closeBook();});
    function loadStripeJs(){
      return new Promise(function(res,rej){
        if(window.Stripe)return res();
        var sc=document.createElement("script");
        sc.src="https://js.stripe.com/v3/";sc.onload=res;sc.onerror=rej;
        document.head.appendChild(sc);
      });
    }
    function openPay(overlayId){
      if(!PK){return payError("Payments are not configured for this site yet.");}
      vid.pause();
      document.getElementById("pay").classList.add("open");
      track("checkout_open");
      fetch(apiBase+"/api/embed/"+videoId+"/checkout",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({overlayId:overlayId,ref:utm})
      })
      .then(function(r){return r.json().then(function(j){return{ok:r.ok,body:j}})})
      .then(function(res){
        if(!res.ok||!res.body.clientSecret){
          // A refusal is a real condition — no price set, or the brand is not
          // approved by Stripe to accept payments. Say so rather than failing
          // silently with a spinner.
          throw new Error(res.body.error||"Checkout is unavailable for this product.");
        }
        // Charged in dollars: show both, e.g. "$54.85 (€49.00) · in US dollars".
        if(res.body.converted&&res.body.priceLabel){
          var n=document.getElementById("pay-note");
          n.textContent=res.body.priceLabel+" · charged in US dollars at today's rate";n.style.display="block";
        }
        return loadStripeJs().then(function(){
          return Stripe(PK).initEmbeddedCheckout({clientSecret:res.body.clientSecret});
        }).then(function(c){_checkout=c;c.mount("#checkout");});
      })
      .catch(function(e){payError(e.message||"Checkout is unavailable right now.");});
    }
    /**
     * COMMERCE OFF — the client's rule: nothing over the video while it plays,
     * and "a final summary of products List format at the end of the video
     * playback with button-text to click".
     *
     * Built from the same product data the carousel uses, and styled by the
     * same sanitised settings, so turning commerce off changes WHEN products
     * appear rather than whether they can be styled.
     */
    if(!COMMERCE_ON){
      var endList=document.createElement("div");
      endList.id="end-list";
      var endTitle=document.createElement("div");endTitle.className="end-title";endTitle.textContent="Shop the video";endList.appendChild(endTitle);
      var endRows=document.createElement("div");endRows.className="end-rows";endList.appendChild(endRows);
      products.forEach(function(p){
        var row=document.createElement("a");
        row.href=p.productUrl||"#";row.target="_blank";row.rel="noopener";
        row.className="end-row";row.style.animationDelay=(endRows.childElementCount*70)+"ms";
        /**
         * The SAME show/hide toggles as the in-video carousel.
         *
         * The client: "Can the selected Show thumbnail, Show Price, Show
         * Title, etc also be visible in List form on the final screen after
         * video playback." So every element carries the class whose generated
         * rule already carries her toggle, rather than being re-decided here —
         * one set of switches, two places they appear.
         */
        if(p.imageUrl){
          var th=document.createElement("img");
          th.className="end-thumb";th.src=p.imageUrl;th.alt="";
          row.appendChild(th);
        }
        var left=document.createElement("div");left.style.cssText="min-width:0;flex:1";
        if(p.brandName){var bn=document.createElement("div");bn.className="product-brand";bn.textContent=p.brandName;left.appendChild(bn);}
        var n=document.createElement("div");n.className="product-name";n.textContent=p.name;left.appendChild(n);
        if(p.price){var pr=document.createElement("div");pr.className="product-price";pr.textContent=priceText(p.price);left.appendChild(pr);}
        if(p.affiliate){var ai=document.createElement("div");ai.className="aff-text";ai.textContent=AFF_LABEL+" link";ai.title=AFF_TITLE;left.appendChild(ai);}
        row.appendChild(left);
        var cta=document.createElement("span");
        cta.className="buy-btn end-cta";
        // NO inline display: the .buy-btn rule carries display:none when Show
        // Button is off, and an inline display would override it — the toggle
        // would work in the carousel and be silently ignored here.
        cta.textContent=p.buttonLabel||BUY_LABEL;
        row.appendChild(cta);
        row.addEventListener("click",function(){track("click",p.productId?{productId:p.productId}:null)});
        endRows.appendChild(row);
      });
      document.getElementById("player").appendChild(endList);
      vid.addEventListener("ended",function(){
        // display is set here rather than in CSS because the stylesheet hides
        // #carousel wholesale when commerce is off; this element is separate.
        endList.style.display="flex";
      });
      vid.addEventListener("play",function(){ endList.style.display="none"; });
    }

    function track(type,extra){
      fetch(apiBase+"/api/analytics/events",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(Object.assign({videoId:videoId,eventType:type,utmCode:utm,
          referrerDomain:document.referrer?new URL(document.referrer).hostname:""},extra||{}))
      }).catch(function(){});
    }
    track("view");
    // Watch time for the creator dashboard (server/watchTime.ts).
    ${watchTrackerJs()}
    matWatch(vid,apiBase,videoId,utm);
  </script>
</body>
</html>`);
    } catch (error) {
      res.status(500).send("Failed to load embed");
    }
  });

  // Serve embed widget JavaScript
  app.get("/embed/:videoId/widget.js", async (req, res) => {
    try {
      const video = await storage.getVideo(req.params.videoId);
      if (!video) {
        res.set("Content-Type", "application/javascript");
        return res.send("console.error('[Materialized] Video not found');");
      }

      const utm = (req.query.utm as string) || video.utmCode || "";
      const overlays = await storage.getVideoProductOverlays(video.id);
      const products = overlays.map(o => ({
        name: (o.name || "").replace(/"/g, '\\"'),
        // The widget rendered no brand line, so brandTitleColor had nothing to
        // color here either. Same fix as the iframe embed.
        brandName: (o.brandName || "").replace(/[<>"'&]/g, ""),
        imageUrl: o.imageUrl,
        price: o.price,
        productUrl: appendUtm(o.productUrl, utm),
        productId: o.productId ?? null,
        affiliate: o.source === "wink",
      }));

      const apiBase = publicOrigin(req);
      const safeVideoUrl = (video.videoUrl || "").replace(/"/g, '\\"');

      // Same resolution and sanitising as the iframe embed, so the two surfaces
      // cannot disagree about what a carousel looks like.
      const widgetKit = await storage.getBrandKit(video.creatorId).catch(() => undefined);
      const widgetOverride = await storage.getVideoCarouselOverride(video.id).catch(() => undefined);
      const widgetSettings = resolveEmbedSettings(widgetKit ?? null, widgetOverride ?? null);
      const widgetStyles = widgetInlineStyles(widgetSettings);
      // The brand's page has none of our fonts: ask Google for the title font
      // (the default is Instrument Serif since 10 Dec 2026), once per page.
      const widgetFontHref = googleFontStylesheet(widgetSettings.titleFont);

      res.set("Content-Type", "application/javascript");
      res.set("Cache-Control", "public, max-age=300");
      res.set("Access-Control-Allow-Origin", "*");
      res.send(`(function(){
  var videoId="${video.id}",utm="${utm.replace(/"/g, "")}",apiBase="${apiBase}",CURRENCY_SYMBOL="${embedCurrencySymbol()}";
  function priceText(v){v=String(v);return /^[0-9]/.test(v)?CURRENCY_SYMBOL+v:v;}
  var AFF_LABEL="Affiliate",AFF_TITLE="Paid link: bookings through it earn a commission";
  /** Once per page: the paid-link pill (mtz- names so a host page's CSS cannot collide). */
  function addAffStyles(){
    if(document.getElementById("mtz-aff-css"))return;
    var st=document.createElement("style");st.id="mtz-aff-css";
    st.textContent='.mtz-aff-wrap{position:relative;container-type:inline-size;line-height:0}'
      +'.mtz-aff-wrap>img{display:block}'
      +'.mtz-aff-tag{position:absolute;top:max(3px,6cqw);left:max(3px,6cqw);display:inline-flex;align-items:center;padding:.3em .62em;border-radius:999px;background:rgba(14,14,18,.46);-webkit-backdrop-filter:blur(10px) saturate(1.4);backdrop-filter:blur(10px) saturate(1.4);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.28),0 1px 3px rgba(0,0,0,.22);color:rgba(255,255,255,.96);font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-weight:600;font-size:9px;font-size:clamp(6.5px,11.5cqw,10px);line-height:1;letter-spacing:.02em;white-space:nowrap;pointer-events:none}'
      +'.mtz-aff-short{display:none}'
      +'@container (max-width:63.9px){.mtz-aff-long{display:none}.mtz-aff-short{display:inline}}';
    document.head.appendChild(st);
  }
  var el=document.getElementById("vc-widget-"+videoId);
  if(!el){console.error("[Materialized] Widget container not found");return;}
  el.style.position="relative";el.style.width="100%";el.style.maxWidth="640px";
  el.style.aspectRatio="16/9";el.style.background="#000";el.style.borderRadius="12px";
  el.style.overflow="hidden";
  // Take the video's own shape once it is known, so a vertical video is not
  // cropped into 16:9 or framed in black.
  function fitShape(){if(!v.videoWidth||!v.videoHeight)return;
    el.style.aspectRatio=v.videoWidth+"/"+v.videoHeight;
    el.style.maxWidth=v.videoWidth<v.videoHeight?"360px":"640px";el.style.background="transparent";}
  var v=document.createElement("video");
  var vsrc="${videoDeliveryUrl(safeVideoUrl, "embed")}";
  v.src=vsrc;v.muted=true;v.loop=true;v.playsInline=true;v.preload="auto";
  v.style.cssText="width:100%;height:100%;object-fit:cover;";
  v.addEventListener("canplay",function(){v.play().catch(function(){});});
  v.addEventListener("loadedmetadata",fitShape);
  el.appendChild(v);
  // iPhone Safari does not buffer until asked to play, so "canplay" alone
  // never comes there: ask now as well (see the embed page's tryPlay).
  v.play().catch(function(){});
  var products=${JSON.stringify(products)};
  var WSTYLE=${JSON.stringify(widgetStyles)};
  var FONT_HREF=${JSON.stringify(widgetFontHref)};
  if(FONT_HREF&&!document.querySelector('link[href="'+FONT_HREF+'"]')){var fl=document.createElement("link");fl.rel="stylesheet";fl.href=FONT_HREF;document.head.appendChild(fl);}
  // Photos switched off: the paid-link label goes in text instead of on the photo.
  var NO_THUMB=/display:none/.test(WSTYLE.image);
  if(products.length){
    var c=document.createElement("div");
    // Generated from this creator's brand kit and any per-video override,
    // sanitised — the widget used to hard-code all of this, so a brand using
    // the script embed rather than the iframe got platform defaults whatever
    // they chose.
    c.style.cssText=WSTYLE.container;
    products.forEach(function(p){
      var a=document.createElement("a");
      a.href=p.productUrl||"#";a.target="_blank";a.rel="noopener";
      a.style.cssText=WSTYLE.card;
      if(p.imageUrl){
        var img=document.createElement("img");img.src=p.imageUrl;img.alt=p.name;img.style.cssText=WSTYLE.image;
        if(p.affiliate&&!NO_THUMB){
          // The same frosted pill as the iframe embed, on the photo's corner.
          // The photo goes in a wrapper so the pill can sit on it; the
          // wrapper is the size container the pill scales from.
          addAffStyles();
          var wrap=document.createElement("div");wrap.className="mtz-aff-wrap";
          wrap.appendChild(img);
          var at=document.createElement("span");at.className="mtz-aff-tag";at.title=AFF_TITLE;at.setAttribute("aria-label",AFF_TITLE);
          at.innerHTML='<span class="mtz-aff-long">'+AFF_LABEL+'</span><span class="mtz-aff-short">Ad</span>';
          wrap.appendChild(at);a.appendChild(wrap);
        }else{a.appendChild(img);}
      }
      if(p.affiliate&&(!p.imageUrl||NO_THUMB)){var tx=document.createElement("div");tx.textContent=AFF_LABEL+" link";tx.title=AFF_TITLE;tx.style.cssText="margin-top:3px;font-size:10px;font-weight:500;opacity:.6;white-space:nowrap";a.appendChild(tx);}
      if(p.brandName){var bd=document.createElement("div");bd.style.cssText=WSTYLE.brand;bd.textContent=p.brandName;a.appendChild(bd);}
      var nd=document.createElement("div");nd.style.cssText=WSTYLE.name;
      nd.textContent=p.name||"";a.appendChild(nd);
      if(p.price){var pd=document.createElement("div");pd.style.cssText=WSTYLE.price;pd.textContent=priceText(p.price);a.appendChild(pd);}
      a.addEventListener("click",function(){track("click",p.productId?{productId:p.productId}:null)});
      c.appendChild(a);
    });
    el.appendChild(c);
  }
  function track(type,extra){
    var body=JSON.stringify(Object.assign({videoId:videoId,eventType:type,utmCode:utm,
      referrerDomain:location.hostname},extra||{}));
    if(navigator.sendBeacon){navigator.sendBeacon(apiBase+"/api/analytics/events",new Blob([body],{type:"application/json"}));}
    else{fetch(apiBase+"/api/analytics/events",{method:"POST",headers:{"Content-Type":"application/json"},body:body}).catch(function(){});}
  }
  track("view");
  // Watch time for the creator dashboard (server/watchTime.ts).
  ${watchTrackerJs()}
  matWatch(v,apiBase,videoId,utm);
})();`);
    } catch (error) {
      res.set("Content-Type", "application/javascript");
      res.send("console.error('[Materialized] Widget error');");
    }
  });

  return httpServer;
}

/**
 * Playlist embed snippet. Extracted so the card branch and the token branch of
 * playlist publishing emit byte-identical markup — two copies of this string
 * would silently drift.
 */
/**
 * The embed code a publisher copies out of the app.
 *
 * ── What was wrong with it ───────────────────────────────────────────────────
 * The base URL fell back to "https://your-app.replit.dev" — a placeholder from
 * the Replit build, for a domain nobody owns. REPLIT_DEV_DOMAIN is not set in
 * production, so that fallback was what every publisher actually received. The
 * script it pointed at did not exist either. Both faults were invisible from
 * inside the app, because nothing here ever loads the embed.
 *
 * PUBLIC_EMBED_ORIGIN allows an override; otherwise it is the canonical host,
 * which is also the one Stripe posts to and the one the session cookie is
 * bound to (see the note in server/index.ts).
 *
 * `data-user` is gone. It published a user id into markup on third-party sites
 * and the renderer never needed it — the playlist id is enough to look up
 * everything, from the server, where it cannot be tampered with.
 */
/** The creator hears whether the brand they asked said yes or no. */
/**
 * Up to five product names from the carousels on an account's own videos, for
 * a demo account's best-sellers card (server/sampleStats.ts): the names are
 * the account's own, only the figures beside them are made up.
 */
async function carouselProductNames(userId: string): Promise<string[]> {
  try {
    const { db } = await import("./db");
    const { sql } = await import("drizzle-orm");
    const r = await db.execute(sql`
      select o.name from video_product_overlays o
      join videos v on v.id = o.video_id
      where v.creator_id = ${userId} and o.name is not null and o.name <> ''
      group by o.name order by count(*) desc, min(o.id) limit 5`);
    return (r.rows as { name: string }[]).map((x) => x.name);
  } catch (err) {
    console.error("[sample stats] product names:", (err as Error)?.message);
    return [];
  }
}

async function notifyCreatorOfAnswer(
  req: Request, outreach: { brandName: string; videoTitle: string | null }, creator: { email: string; displayName: string | null } | undefined,
  accepted: boolean, note = "",
): Promise<void> {
  if (!creator?.email || !isEmailConfigured()) return;
  await sendOutreachAnswerEmail({
    to: creator.email,
    creatorName: creator.displayName ?? "",
    brandName: outreach.brandName,
    videoTitle: outreach.videoTitle,
    accepted,
    note,
    dashboardUrl: `${publicOrigin(req)}/creator/my-videos`,
  });
}

function buildPlaylistEmbedCode(playlistId: number, _userId: string): string {
  const baseUrl = (process.env.PUBLIC_EMBED_ORIGIN || "https://www.mtrlzd.com").replace(/\/$/, "");
  return `<!-- Materialized playlist -->\n<div id="mat-playlist-${playlistId}" data-playlist="${playlistId}"></div>\n<script src="${baseUrl}/embed/playlist.js" async></script>`;
}

// Helper function to generate embed code
function generateEmbedCode(videoId: string, baseUrl: string, config?: any): string {
  const cleanBase = baseUrl.replace(/\/$/, "");
  return `<!-- Materialized Video Commerce Widget -->
<div id="vc-widget-${videoId}" data-video-id="${videoId}"></div>
<script src="${cleanBase}/embed/${videoId}/widget.js" async></script>
<script>
  window.vcWidgetConfig = ${JSON.stringify(config || {})};
</script>`;
}

function generateAffiliateEmbedCode(videoId: string, utmCode: string, baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/$/, "");
  return `<!-- Materialized Video Commerce Widget - Affiliate -->
<div id="vc-widget-${videoId}" data-video-id="${videoId}" data-utm="${utmCode}"></div>
<script src="${cleanBase}/embed/${videoId}/widget.js?utm=${utmCode}" async></script>`;
}

// Classify a User-Agent string into a coarse device bucket for analytics.
// Tablets are checked before phones because tablet UAs (e.g. iPad, Android
// tablets) frequently also contain "mobile"-adjacent tokens.
function classifyDevice(userAgent: string | undefined): "Mobile" | "Desktop" | "Tablet" | null {
  if (!userAgent) return null;
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|(android(?!.*mobile))|kindle|silk|playbook/.test(ua)) return "Tablet";
  if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini|windows phone/.test(ua)) return "Mobile";
  return "Desktop";
}

// Derive a 2-letter country code from CDN/proxy geo headers when the deployment
// target provides them (Cloudflare, Vercel, generic). Returns null when unknown
// so the column stays NULL rather than storing a placeholder.
/**
 * Currency symbol for prices rendered inside embed widgets.
 *
 * These overlays are what an end customer sees on a third-party site, and both
 * embed scripts hardcoded the euro sign while Stripe has always billed in
 * PLATFORM_CURRENCY (USD by default). Derived from the same setting rather than
 * written twice, so the shopper and the charge agree.
 */
function embedCurrencySymbol(): string {
  const symbols: Record<string, string> = { usd: "$", eur: "\u20AC", gbp: "\u00A3", aud: "A$", cad: "C$" };
  return symbols[getPlatformCurrency().toLowerCase()] ?? "$";
}

function deriveCountry(req: Request): string | null {
  const header =
    req.headers["cf-ipcountry"] ||
    req.headers["x-vercel-ip-country"] ||
    req.headers["x-country-code"];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const trimmed = value.trim().toUpperCase();
  if (!trimmed || trimmed === "XX" || trimmed === "T1") return null;
  return trimmed;
}
