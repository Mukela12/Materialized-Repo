import { randomUUID } from "crypto";
// The same 23505 check the wallet uses — one definition of "the unique
// index rejected this", so both money paths agree on what a duplicate is.
import { isUniqueViolation } from "./wallet";
import { eq, desc, asc, sql, and, inArray, isNull, gte, lt } from "drizzle-orm";
import { db } from "./db";
import { LICENSE_FEE_DECIMAL } from "@shared/pricing";
import type { AccrualRow } from "./feeAccruals";
import type { InvoiceClaim, FeeInvoiceRecord } from "./feeInvoicing";
import type { VoucherRecord } from "./vouchers";
import type { PlanAllowance, OverageCharge } from "@shared/schema";

/** One brand's outstanding marketplace fee over a period. */
export interface FeeAccrualSummaryRow {
  brandUserId: string;
  brandName: string | null;
  brandEmail: string | null;
  currency: string;
  orders: number;
  attributedOrders: number;
  grossSalesCents: number;
  marketplaceFeeCents: number;
  platformCents: number;
}
import {
  creatorBonuses, type CreatorBonus, type InsertCreatorBonus,
  brandFonts, type BrandFont, type InsertBrandFont,
  type User, type InsertUser,
  type Brand, type InsertBrand,
  type Product, type InsertProduct,
  type Video, type InsertVideo,
  type VideoBrand, type InsertVideoBrand,
  type VideoProduct, type InsertVideoProduct,
  type BrandReferral, type InsertBrandReferral,
  type AnalyticsEvent, type InsertAnalyticsEvent,
  type AffiliatePayout, type InsertAffiliatePayout,
  type Campaign, type InsertCampaign,
  type BrandKit, type InsertBrandKit,
  type VideoCarouselOverride, type InsertVideoCarouselOverride,
  type VideoDetectionJob, type InsertVideoDetectionJob,
  type VideoDetectionResult, type InsertVideoDetectionResult, type DetectionReviewStatus,
  type VideoProductOverlay, type InsertVideoProductOverlay,
  type CreatorInvitation, type InsertCreatorInvitation,
  type AffiliateInvitation, type InsertAffiliateInvitation,
  type CampaignAffiliate, type InsertCampaignAffiliate,
  type GlobalVideoLibrary, type InsertGlobalVideoLibrary,
  type VideoLicensePurchase, type InsertVideoLicensePurchase,
  type VideoPublishRecord, type InsertVideoPublishRecord,
  type SubscriberIntake, type InsertSubscriberIntake,
  type UserProfile, type InsertUserProfile,
  type CreatorReward, type InsertCreatorReward,
  type EmbedDeployment, type InsertEmbedDeployment,
  type CommissionTransaction, type InsertCommissionTransaction,
  type BrandOutreach, type InsertBrandOutreach,
  type PublisherNotification, type InsertPublisherNotification,
  type BrandSubscription, type InsertBrandSubscription,
  type BrandBillingRecord, type InsertBrandBillingRecord,
  type BrandPayoutMethod, type InsertBrandPayoutMethod,
  type BrandBillingProfile, type InsertBrandBillingProfile,
  type BrandApiKey, type InsertBrandApiKey,
  insertCreatorInvitationSchema,
  users,
  brands,
  products,
  videos,
  videoBrands,
  videoProducts,
  brandReferrals,
  analyticsEvents,
  planAllowances,
  overageCharges,
  affiliatePayouts,
  brandKits,
  campaigns,
  videoCarouselOverrides,
  videoDetectionJobs,
  videoDetectionResults,
  videoProductOverlays,
  creatorInvitations,
  affiliateInvitations,
  campaignAffiliates,
  globalVideoLibrary,
  videoLicensePurchases,
  videoPublishRecords,
  subscriberIntakes,
  userProfiles,
  creatorRewards,
  embedDeployments,
  commissionTransactions,
  platformFeeAccruals,
  feeInvoices,
  scheduledJobRuns,
  videoOrders,
  vouchers,
  voucherRedemptions,
  type PlatformFeeAccrual,
  type FeeInvoice,
  type ScheduledJobRun,
  type VideoOrder,
  type Voucher,
  brandOutreachRequests,
  publisherNotifications,
  brandSubscriptions,
  brandBillingRecords,
  brandPayoutMethods,
  brandBillingProfiles,
  brandApiKeys,
  playlists,
  playlistItems,
  type InsertPlaylist,
  type Playlist,
  type InsertPlaylistItem,
  type PlaylistItem,
  wishlists,
  type Wishlist,
  type InsertWishlist,
  platformSettings,
  type PlatformSettings,
  type InsertPlatformSettings,
  tokenLedger,
  type TokenLedgerEntry,
} from "@shared/schema";
// Types only — the wallet's money logic lives in server/wallet.ts. This layer
// supplies the four transaction primitives it runs on and nothing more.
import type { WalletTx, NewLedgerEntry } from "./wallet";

// Scope for detailed-analytics aggregations. Creator scope filters events to a
// set of the creator's video ids; publisher scope filters to a single affiliate;
// brand scope is unscoped (platform-wide) to stay consistent with the existing
// brand aggregation until proper brand scoping is added.
export type AnalyticsScope =
  | { type: "creator"; videoIds: string[] }
  | { type: "publisher"; affiliateId: string }
  | { type: "brand" };

export interface DetectionReview {
  status: DetectionReviewStatus;
  reviewedBy: string;
  startTime?: string | null;
  endTime?: string | null;
}

/**
 * Bulk actions in the voucher admin. Codes someone has already signed up with
 * are treated carefully: their role is not changed (the account exists with the
 * role it has), and "delete" revokes them instead, so the history of who
 * redeemed what, and the account itself, stay intact.
 */
export type VoucherBulkAction =
  | { kind: "role"; role: "creator" | "brand" | "affiliate" }
  | { kind: "dates"; activeFrom?: Date | null; expiresAt?: Date | null }
  | { kind: "revoke" }
  | { kind: "delete" }
  /** Creator passes a brand gets from these codes (null = platform default). */
  | { kind: "passes"; passes: number | null };

export interface VoucherBulkResult {
  updated: number;
  deleted: number;
  revoked: number;
  /** Codes left alone, e.g. a used code whose role was not changed. */
  skipped: number;
  /** Accounts whose free access now ends on the new expiry. */
  accountsUpdated: number;
}

export interface IStorage {
  // Users
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByStripeCustomerId(customerId: string): Promise<User | undefined>;
  getUserByStripeConnectAccountId(accountId: string): Promise<User | undefined>;
  getUserByVerificationToken(token: string): Promise<User | undefined>;
  getUserByPasswordResetTokenHash(tokenHash: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: string, data: Partial<InsertUser>): Promise<User | undefined>;
  
  // Brands
  getBrands(): Promise<Brand[]>;
  getBrand(id: string): Promise<Brand | undefined>;
  createBrand(brand: InsertBrand): Promise<Brand>;
  updateBrand(id: string, data: Partial<InsertBrand>): Promise<Brand | undefined>;
  
  // Products
  getProducts(brandId?: string): Promise<Product[]>;
  getProduct(id: string): Promise<Product | undefined>;
  createProduct(product: InsertProduct): Promise<Product>;
  updateProduct(id: string, data: Partial<InsertProduct>): Promise<Product | undefined>;
  deleteProduct(id: string): Promise<void>;
  
  // Videos
  getVideos(creatorId?: string): Promise<Video[]>;
  getVideoCountByUser(userId: string): Promise<number>;
  getVideo(id: string): Promise<Video | undefined>;
  createVideo(video: InsertVideo): Promise<Video>;
  updateVideo(id: string, data: Partial<InsertVideo>): Promise<Video | undefined>;
  deleteVideo(id: string): Promise<boolean>;
  getAllPublishedVideos(): Promise<Video[]>;
  
  // Video-Brand associations
  addVideoBrand(videoBrand: InsertVideoBrand): Promise<VideoBrand>;
  getVideoBrands(videoId: string): Promise<VideoBrand[]>;
  
  // Video-Product associations (detected products)
  addVideoProduct(videoProduct: InsertVideoProduct): Promise<VideoProduct>;
  getVideoProducts(videoId: string): Promise<VideoProduct[]>;
  
  // Brand Referrals
  getReferrals(creatorId: string): Promise<BrandReferral[]>;
  getReferral(id: string): Promise<BrandReferral | undefined>;
  createReferral(referral: InsertBrandReferral): Promise<BrandReferral>;
  updateReferralStatus(id: string, status: string): Promise<BrandReferral | undefined>;

  // Brand Outreach
  createBrandOutreach(outreach: InsertBrandOutreach): Promise<BrandOutreach>;
  getBrandOutreach(id: string): Promise<BrandOutreach | undefined>;
  getBrandOutreachByToken(token: string): Promise<BrandOutreach | undefined>;
  /**
   * Any outreach ever sent to this contact address — how a signup knows the
   * brand arrived via a creator's tag. The tag-a-brand $29 is the client's
   * "only exception" to free onboarding, so these accounts skip the trial.
   */
  findBrandOutreachByContactEmail(email: string): Promise<BrandOutreach | undefined>;
  getBrandOutreachesByCreator(creatorId: string): Promise<BrandOutreach[]>;
  getAllBrandOutreaches(): Promise<BrandOutreach[]>;
  updateBrandOutreachStatus(id: string, status: string, authorizedAt?: Date): Promise<BrandOutreach | undefined>;
  updateBrandOutreachAdmin(id: string, updates: Partial<Pick<BrandOutreach, "adminNotes" | "agreementStartedAt" | "agreementSignedAt" | "brandSubscribedAt" | "status">>): Promise<BrandOutreach | undefined>;
  setBrandOutreachEnvelopeId(id: string, envelopeId: string): Promise<BrandOutreach | undefined>;
  recordOutreachFollowUp(id: string, followUpType: string): Promise<BrandOutreach | undefined>;

  // Analytics
  getAnalyticsEvents(videoId?: string): Promise<AnalyticsEvent[]>;
  createAnalyticsEvent(event: InsertAnalyticsEvent): Promise<AnalyticsEvent>;
  /**
   * Billable views for one creator in a half-open period [from, to).
   *
   * Half-open so consecutive periods tile exactly: an event at midnight belongs
   * to the period starting then, never to both. Counts rows, and the
   * deduplication that makes a row "one billable view" is enforced by the
   * partial unique index at write time rather than re-derived here.
   */
  countBillableViews(creatorId: string, from: Date, to: Date): Promise<number>;
  getVideoStats(creatorId: string): Promise<{
    totalViews: number;
    totalClicks: number;
    totalRevenue: number;
    averageCTR: number;
  }>;
  getAnalyticsTimeSeries(scope: AnalyticsScope): Promise<{
    viewsByDay: { date: string; views: number }[];
    viewsByHour: { hour: number; views: number }[];
  }>;
  getAnalyticsGeo(scope: AnalyticsScope): Promise<{ country: string; views: number; avgSpend: number }[]>;
  getAnalyticsDevices(scope: AnalyticsScope): Promise<{ device: string; percentage: number }[]>;
  getAnalyticsSalesStats(scope: AnalyticsScope): Promise<{ salesVolumeUnits: number; salesVolumeValue: number }>;

  // Payouts
  getPayouts(userId: string): Promise<AffiliatePayout[]>;
  getAllPayouts(): Promise<AffiliatePayout[]>;
  createPayout(payout: InsertAffiliatePayout): Promise<AffiliatePayout>;
  updatePayoutStatus(id: string, status: string, stripeTransferId?: string): Promise<AffiliatePayout | undefined>;
  getPayoutByStripeTransferId(stripeTransferId: string): Promise<AffiliatePayout | undefined>;
  getCommissionsByStatus(status: string): Promise<CommissionTransaction[]>;
  getCommissionsByPayoutId(payoutId: string): Promise<CommissionTransaction[]>;
  getCommissionTransaction(id: string): Promise<CommissionTransaction | undefined>;
  markCommissionsPaid(commissionIds: string[], payoutId: string): Promise<void>;

  // ── Uploaded brand fonts (0025) ──────────────────────────────────────────
  createBrandFont(f: InsertBrandFont): Promise<BrandFont>;
  getBrandFonts(userId: string): Promise<BrandFont[]>;
  /** Scoped by owner, so one user cannot delete another's font. */
  deleteBrandFont(id: string, userId: string): Promise<boolean>;
  /** For the embed: resolve a font referenced by a carousel setting. */
  getBrandFontById(id: string): Promise<BrandFont | undefined>;

  // ── Creator subscription bonuses (0024) ──────────────────────────────────
  /** Insert one. Returns null when this invoice already paid this creator. */
  recordCreatorBonus(b: InsertCreatorBonus): Promise<CreatorBonus | null>;
  getCreatorBonusesByStatus(status: string): Promise<CreatorBonus[]>;
  markCreatorBonusesPaid(ids: string[], payoutId: string): Promise<void>;
  /** Clawback: a refunded or disputed invoice reverses its bonus. */
  reverseCreatorBonusesForInvoice(stripeInvoiceId: string): Promise<number>;
  getCreatorBonusesForUser(creatorId: string): Promise<CreatorBonus[]>;
  markCommissionsReversed(commissionIds: string[]): Promise<void>;
  hasCommissionForExternalOrder(externalOrderId: string, storeConnectionId?: string | null): Promise<boolean>;

  // Platform fee accruals — what brands owe MTRLZD. See server/feeAccruals.ts.
  createPlatformFeeAccrual(row: AccrualRow): Promise<{ id: string }>;
  voidPlatformFeeAccrual(storeConnectionId: string, externalOrderId: string):
    Promise<{ voided: boolean; alreadyVoided: boolean; wasInvoiced: boolean }>;
  getFeeAccrualSummary(opts?: { brandUserId?: string; from?: Date; to?: Date }):
    Promise<FeeAccrualSummaryRow[]>;
  listFeeAccruals(opts?: { brandUserId?: string; status?: string; limit?: number }):
    Promise<PlatformFeeAccrual[]>;

  // Fee invoicing — see server/feeInvoicing.ts for why the claim comes first.
  claimAccrualsForInvoice(args: { brandUserId: string; currency: string; periodStart: Date; periodEnd: Date }):
    Promise<InvoiceClaim | null>;
  releaseInvoiceClaim(feeInvoiceId: string, reason: string, status: "failed" | "void"): Promise<void>;
  markInvoiceCreated(feeInvoiceId: string, stripeInvoiceId: string, hostedInvoiceUrl: string | null): Promise<void>;
  markInvoiceFinalized(feeInvoiceId: string, hostedInvoiceUrl: string | null): Promise<void>;
  getFeeInvoice(feeInvoiceId: string): Promise<FeeInvoiceRecord | null>;
  listFeeInvoices(brandUserId?: string): Promise<FeeInvoice[]>;
  getBrandStripeCustomerId(brandUserId: string): Promise<string | null>;
  getBrandsWithBillableAccruals(from: Date, to: Date): Promise<Array<{ brandUserId: string; currency: string }>>;

  // Scheduler — see server/scheduler.ts.
  claimRun(jobName: string, scheduledFor: Date): Promise<{ id: string } | null>;
  completeRun(runId: string, result: { status: "success" | "failed" | "skipped"; items: number; detail: string }): Promise<void>;
  lastRunOccurrence(jobName: string): Promise<Date | null>;
  listScheduledRuns(limit?: number): Promise<ScheduledJobRun[]>;

  // In-video orders — see server/inVideoCheckout.ts.
  createVideoOrder(row: Omit<VideoOrder, "id" | "createdAt" | "paidAt" | "refundedAt" | "status">): Promise<{ id: string }>;
  markVideoOrderPaid(sessionId: string, paymentIntentId: string | null): Promise<VideoOrder | null>;
  getVideoOrderBySession(sessionId: string): Promise<VideoOrder | null>;

  // Vouchers — see server/vouchers.ts.
  createVoucher(v: {
    code: string; label: string | null; grantType: "free_access" | "waive_setup_fee";
    brandUserId: string | null; roleRestriction: string | null;
    maxRedemptions: number | null; expiresAt: Date | null; createdBy: string | null;
    /** Groups one mint, so "the 80 I gave Vogue" is one query. */
    batchId: string | null;
    /** Who they were handed to. Free text — most recipients have no account yet. */
    assignedTo: string | null;
    /** Not usable before this instant. Null means usable immediately. */
    activeFrom: Date | null;
    /** Rolling free period in days from redemption. NULL = free until expiresAt. */
    freeDays?: number | null;
    /** Migration 0048: the partner credited for this code's sign-ups, and a creator bonus. */
    referrerUserId?: string | null;
    creatorBonusPct?: string | null;
    creatorBonusMonths?: number | null;
  }): Promise<Voucher>;
  getVoucherByCode(code: string): Promise<VoucherRecord | null>;
  /**
   * How many times one voucher has been taken.
   *
   * Separate from listVouchers because the pre-signup check needs this for a
   * single code, and listVouchers pulls up to a thousand rows with two
   * correlated subqueries each to answer it.
   */
  countVoucherRedemptions(voucherId: string): Promise<number>;
  listVouchers(): Promise<Array<Voucher & { redemptionCount: number; redeemedBy: string | null; referrerEmail: string | null }>>;
  setVoucherAssignee(id: string, assignedTo: string | null): Promise<boolean>;
  /**
   * Set the partner on one code from the admin table.
   *
   * The CSV import (setVoucherPartners) stays for a whole batch coming back from
   * an organizer; this is the single-row edit, for the far commoner case of
   * fixing one entry or filling them in by hand.
   */
  setVoucherPartner(id: string, partner: string | null): Promise<boolean>;
  /**
   * Set (or clear) the partner ACCOUNT credited with a code's sign-ups, after
   * the code was minted. A partner is usually handed their code before they
   * have an account, so this cannot only be set at mint time. The credit is
   * read from the voucher at the moment of each sale (server/partners.ts), so
   * it covers everyone who already joined with the code.
   */
  setVoucherReferrer(id: string, referrerUserId: string | null): Promise<boolean>;
  /** How many vouchers belong to one batch. Used to cap invitation minting. */
  countVouchersInBatch(batchId: string): Promise<number>;

  // ── Overage — see server/overage.ts for the policy ─────────────────────────
  getPlanAllowances(): Promise<PlanAllowance[]>;
  upsertPlanAllowance(a: {
    plan: string;
    includedVideos: number | null;
    includedViews: number | null;
    overagePerVideoCents: number | null;
    overagePer1000ViewsCents: number | null;
    billingEnabled: boolean;
  }): Promise<PlanAllowance>;
  /** Uploads created inside the window, attributed to this creator. */
  countVideosInPeriod(creatorId: string, from: Date, to: Date): Promise<number>;
  /**
   * BILLABLE views only: rows carrying a viewerHash, which the partial unique
   * index has already deduplicated to one per viewer per video per day.
   * Undercounts pre-hash history on purpose — in the customer's favour.
   */
  countBillableViewsInPeriod(creatorId: string, from: Date, to: Date): Promise<number>;
  /** Every subscription overage could bill: active, with its user's Stripe ids. */
  getSubscriptionsForOverage(): Promise<Array<{
    userId: string; plan: string; stripeSubscriptionId: string | null; stripeCustomerId: string | null;
  }>>;
  /**
   * Free-access accounts overage could bill standalone: card vaulted under the
   * accountability rule, no active subscription to ride. Role stands in for
   * plan — planForRole maps it. Admins excluded; they are never billed.
   */
  getFreeAccountsForOverage(): Promise<Array<{
    userId: string; role: string; stripeCustomerId: string | null;
  }>>;
  /**
   * The idempotency claim. Insert wins exactly once per (user, period); a
   * re-run of the job gets null back and must not touch Stripe for this row.
   */
  claimOverageCharge(row: Omit<OverageCharge, "id" | "createdAt" | "stripeInvoiceItemId" | "error">): Promise<OverageCharge | null>;
  markOverageBilled(id: string, stripeInvoiceItemId: string): Promise<void>;
  markOverageFailed(id: string, error: string): Promise<void>;
  listOverageCharges(): Promise<OverageCharge[]>;
  /**
   * Videos the retention sweep must consider: media still present, owner has no
   * active subscription and is not an admin. Carries the two protection counts
   * with it so judgeRetention decides on one row rather than the job issuing a
   * follow-up query per video (and forgetting to, one day).
   */
  getRetentionCandidates(): Promise<Array<{
    videoId: string; userId: string; videoUrl: string;
    freeAccessEndedAt: Date | null; embedCount: number; licenseCount: number;
  }>>;
  /**
   * Brands due the day-2 trial nurture email: trial signups (no voucher
   * redemption) whose account is 48+ hours old, still inside the trial
   * window, and not yet emailed. The 14-day age ceiling means a deploy after
   * downtime cannot mail months-old accounts about a trial they no longer have.
   */
  getBrandsDueTrialFollowup(now: Date): Promise<Array<{
    id: string; email: string; displayName: string | null; freeAccessUntil: Date | null;
  }>>;
  markTrialFollowupSent(userId: string, at: Date): Promise<void>;
  /** Stamp the file as reclaimed and take the video out of circulation. */
  markVideoMediaDeleted(videoId: string, at: Date): Promise<void>;
  /**
   * The video whose stored URL contains this Bunny guid. Guids are unique, so
   * a fragment match is exact — and it spares a migration for a host id column.
   */
  findVideoByBunnyGuid(guid: string): Promise<Video | undefined>;
  /**
   * The voucher this account signed up with, if any.
   *
   * An invitation inherits the inviting brand's own offer end date, so a
   * Liverpool brand invites creators to 30 November rather than to whatever
   * one global constant happens to say.
   */
  getRedeemedVoucherForUser(userId: string): Promise<Voucher | null>;
  setVoucherWindow(
    target: { batchId?: string; assignedTo?: string },
    window: { activeFrom?: Date | null; expiresAt?: Date | null },
  ): Promise<number>;
  /** One action across many codes at once (admin bulk actions). */
  bulkVoucherAction(ids: string[], action: VoucherBulkAction): Promise<VoucherBulkResult>;
  setVoucherPartners(
    entries: Array<{ code: string; partner: string | null }>,
  ): Promise<{ updated: number; unmatched: string[] }>;
  revokeVoucher(id: string): Promise<boolean>;
  /**
   * Redeem atomically. Returns null when the cap was reached or the user has
   * already redeemed — the caller must treat null as a refusal, never retry.
   */
  redeemVoucher(voucherId: string, userId: string, maxRedemptions: number | null):
    Promise<{ redeemed: boolean; reason?: "exhausted" | "already_redeemed" }>;
  getCommissionsByExternalOrder(externalOrderId: string, storeConnectionId?: string | null): Promise<CommissionTransaction[]>;
  
  // Campaigns
  getCampaigns(brandId: string): Promise<Campaign[]>;
  getCampaign(id: string): Promise<Campaign | undefined>;
  createCampaign(campaign: InsertCampaign): Promise<Campaign>;
  updateCampaign(id: string, data: Partial<Campaign>, brandId?: string): Promise<Campaign | undefined>;
  deleteCampaign(id: string, brandId?: string): Promise<boolean>;
  getCampaignStats(brandId: string): Promise<{
    totalCampaigns: number;
    activeCampaigns: number;
    totalBudget: number;
    totalSpent: number;
    totalRevenue: number;
    averageROI: number;
  }>;
  
  // Brand Kits
  getBrandKit(userId: string): Promise<BrandKit | undefined>;
  createBrandKit(kit: InsertBrandKit): Promise<BrandKit>;
  updateBrandKit(id: string, data: Partial<InsertBrandKit>): Promise<BrandKit | undefined>;
  
  // Video Carousel Overrides
  getVideoCarouselOverride(videoId: string): Promise<VideoCarouselOverride | undefined>;
  createVideoCarouselOverride(override: InsertVideoCarouselOverride): Promise<VideoCarouselOverride>;
  updateVideoCarouselOverride(videoId: string, data: Partial<InsertVideoCarouselOverride>): Promise<VideoCarouselOverride | undefined>;
  
  // Video Detection Jobs
  getDetectionJob(id: string): Promise<VideoDetectionJob | undefined>;
  getDetectionJobByVideoId(videoId: string): Promise<VideoDetectionJob | undefined>;
  createDetectionJob(job: InsertVideoDetectionJob): Promise<VideoDetectionJob>;
  updateDetectionJob(id: string, data: Partial<VideoDetectionJob>): Promise<VideoDetectionJob | undefined>;
  
  // Video Detection Results
  getDetectionResults(jobId: string): Promise<VideoDetectionResult[]>;
  getDetectionResultsByVideo(videoId: string): Promise<VideoDetectionResult[]>;
  createDetectionResult(result: InsertVideoDetectionResult): Promise<VideoDetectionResult>;
  getDetectionResult(id: string): Promise<VideoDetectionResult | undefined>;
  /** A person's decision on one placement, with optional timing correction. */
  reviewDetectionResult(id: string, review: DetectionReview): Promise<VideoDetectionResult | undefined>;
  /**
   * Atomically mark an ACCEPTED, not-yet-imported result as imported. False
   * when it is not accepted or was already imported, so two concurrent
   * imports cannot both create its overlay.
   */
  claimDetectionImport(id: string): Promise<boolean>;
  /** Undo a claim whose overlay could not be created, so it can be retried. */
  releaseDetectionImport(id: string): Promise<void>;
  
  // Video Product Overlays
  getVideoProductOverlays(videoId: string): Promise<VideoProductOverlay[]>;
  createVideoProductOverlay(overlay: InsertVideoProductOverlay): Promise<VideoProductOverlay>;
  updateVideoProductOverlay(id: number, data: Partial<InsertVideoProductOverlay>): Promise<VideoProductOverlay | undefined>;
  deleteVideoProductOverlay(id: number): Promise<void>;

  // Creator Invitations
  getCreatorInvitations(brandId: string): Promise<CreatorInvitation[]>;
  getCreatorInvitation(id: string): Promise<CreatorInvitation | undefined>;
  createCreatorInvitation(invitation: InsertCreatorInvitation): Promise<CreatorInvitation>;
  createCreatorInvitationsBulk(invitations: InsertCreatorInvitation[]): Promise<CreatorInvitation[]>;
  updateCreatorInvitationStatus(id: string, status: string, brandId?: string): Promise<CreatorInvitation | undefined>;
  
  // Affiliate Invitations
  getAffiliateInvitations(inviterId: string): Promise<AffiliateInvitation[]>;
  getAffiliateInvitationByToken(token: string): Promise<AffiliateInvitation | undefined>;
  createAffiliateInvitation(invitation: InsertAffiliateInvitation): Promise<AffiliateInvitation>;
  createAffiliateInvitationsBulk(invitations: InsertAffiliateInvitation[]): Promise<AffiliateInvitation[]>;
  updateAffiliateInvitationStatus(id: string, status: string, acceptedByUserId?: string): Promise<AffiliateInvitation | undefined>;
  
  // Campaign Affiliates
  getCampaignAffiliates(videoId: string): Promise<CampaignAffiliate[]>;
  getCampaignAffiliatesByUser(affiliateId: string): Promise<CampaignAffiliate[]>;
  createCampaignAffiliate(assignment: InsertCampaignAffiliate): Promise<CampaignAffiliate>;
  updateCampaignAffiliateStats(id: string, stats: Partial<CampaignAffiliate>): Promise<CampaignAffiliate | undefined>;
  getAffiliatePublishersAnalytics(creatorId?: string): Promise<{
    id: string;
    affiliateId: string;
    affiliateName: string;
    affiliateEmail: string;
    totalClicks: number;
    totalConversions: number;
    totalRevenue: string;
    totalEarnings: string;
    campaignCount: number;
  }[]>;
  
  // Global Video Library
  getGlobalVideoListings(category?: string): Promise<GlobalVideoLibrary[]>;
  getGlobalVideoListing(id: string): Promise<GlobalVideoLibrary | undefined>;
  /** Whether the user has paid at least one $49 publishing fee: a published
   *  library listing of their own, or a paid (published) playlist. */
  hasPaidPublishingFee(userId: string): Promise<boolean>;
  getGlobalVideoListingByVideo(videoId: string): Promise<GlobalVideoLibrary | undefined>;
  createGlobalVideoListing(listing: InsertGlobalVideoLibrary): Promise<GlobalVideoLibrary>;
  updateGlobalVideoListing(id: string, data: Partial<GlobalVideoLibrary>): Promise<GlobalVideoLibrary | undefined>;
  
  // Video License Purchases
  getVideoLicensePurchases(affiliateId: string): Promise<VideoLicensePurchase[]>;
  getVideoLicensePurchase(id: string): Promise<VideoLicensePurchase | undefined>;
  createVideoLicensePurchase(purchase: InsertVideoLicensePurchase): Promise<VideoLicensePurchase>;
  updateVideoLicensePurchaseStatus(id: string, status: string, paymentIntentId?: string): Promise<VideoLicensePurchase | undefined>;
  
  // Video Publish Records
  getVideoPublishRecord(videoId: string): Promise<VideoPublishRecord | undefined>;
  createVideoPublishRecord(record: InsertVideoPublishRecord): Promise<VideoPublishRecord>;
  updateVideoPublishRecord(id: string, data: Partial<VideoPublishRecord>): Promise<VideoPublishRecord | undefined>;
  
  // Subscriber Intakes
  createSubscriberIntake(intake: InsertSubscriberIntake): Promise<SubscriberIntake>;
  getSubscriberIntakes(): Promise<SubscriberIntake[]>;
  getSubscriberIntakeByEmail(email: string): Promise<SubscriberIntake | undefined>;
  
  // User Profiles
  getUserProfile(userId: string): Promise<UserProfile | undefined>;
  createUserProfile(profile: InsertUserProfile): Promise<UserProfile>;
  updateUserProfile(userId: string, data: Partial<InsertUserProfile>): Promise<UserProfile | undefined>;
  
  // Creator Rewards — RETIRED, READ-ONLY. Superseded by the token wallet below.
  // The write methods (createCreatorReward / redeemCreatorReward) have been REMOVED:
  // createCreatorReward never had a caller, so the table is provably empty, and
  // redeemCreatorReward was an unguarded `UPDATE ... SET status='redeemed'` with no
  // predicate on the current status — i.e. the same reward could be redeemed an
  // unlimited number of times. Do not reintroduce either. One credit system: the
  // token wallet. These two readers remain only so the legacy /api/rewards GETs
  // keep returning [] instead of 500ing.
  getCreatorRewards(creatorId: string): Promise<CreatorReward[]>;
  getCreatorRewardsSummary(creatorId: string): Promise<{ totalCredits: number; availableCredits: number; redeemedCredits: number; euroValue: number }>;

  // ── Token wallet ──────────────────────────────────────────────────────────
  // Money logic lives in server/wallet.ts; this layer only supplies primitives.
  // TOKENS ARE NEVER CASHABLE — see the module doc there.

  /**
   * Brands owned by a user. MUST NOT filter on isActive: an inactive brand that
   * pays for a subscription still earns its tagger a token, and quietly dropping
   * it would make attribution depend on an unrelated flag.
   */
  getBrandsByOwnerId(ownerId: string): Promise<Brand[]>;
  /**
   * First-touch attribution in ONE indexed query: the earliest creator to tag
   * `brandId`, ordered by videos.created_at ASC NULLS LAST, videos.id ASC.
   * Done in SQL rather than by loading every tagging video — a popular brand can
   * be tagged by thousands — and the tiebreak lives in exactly one place.
   */
  getEarliestTaggingCreatorForBrand(brandId: string): Promise<{ creatorId: string; videoId: string; taggedAt: Date | null } | undefined>;
  /** Full history, oldest first. summarizeLedger() depends on that order. */
  getTokenLedger(userId: string): Promise<TokenLedgerEntry[]>;
  /** COALESCE(SUM(delta_tokens), 0). The only definition of a balance. */
  getTokenBalance(userId: string): Promise<number>;
  getTokenLedgerEntryBySpendRef(spendRefType: string, spendRefId: string): Promise<TokenLedgerEntry | undefined>;
  /**
   * The ONLY permitted UPDATE on token_ledger. Sets stripe_balance_txn_id, and
   * only when it is still NULL. It never touches delta_tokens, so it provably
   * cannot change any balance — which is why it does not break append-only.
   */
  attachStripeBalanceTxn(entryId: string, stripeBalanceTxnId: string): Promise<TokenLedgerEntry | undefined>;
  /** BEGIN … COMMIT around the wallet primitives. Rolls back if `fn` throws. */
  runWalletTransaction<T>(fn: (tx: WalletTx) => Promise<T>): Promise<T>;


  // Embed Deployments
  getEmbedDeployment(affiliateId: string, videoId: string, referrerDomain: string, utmCode: string): Promise<EmbedDeployment | undefined>;
  getEmbedDeploymentsByAffiliate(affiliateId: string): Promise<EmbedDeployment[]>;
  createEmbedDeployment(deployment: InsertEmbedDeployment): Promise<EmbedDeployment>;
  incrementEmbedDeploymentLoads(id: string): Promise<EmbedDeployment | undefined>;
  
  // Commission Transactions
  getCommissionTransactions(affiliateId: string): Promise<CommissionTransaction[]>;
  getCommissionTransactionsByVideo(videoId: string): Promise<CommissionTransaction[]>;
  createCommissionTransaction(transaction: InsertCommissionTransaction): Promise<CommissionTransaction>;
  updateCommissionTransactionStatus(id: string, status: string): Promise<CommissionTransaction | undefined>;
  getAffiliateEarningsFromLedger(affiliateId: string): Promise<{ totalSales: number; totalCommission: number; pendingCommission: number; approvedCommission: number; paidCommission: number; reversedCommission: number; transactionCount: number }>;
  
  // UTM Resolution
  resolveUtmToAffiliate(utmCode: string): Promise<{ affiliateId: string; campaignAffiliateId: string | null; videoId: string; commissionRate: string } | null>;

  // Platform fee/commission settings (admin-adjustable defaults)
  getPlatformSettings(): Promise<PlatformSettings | undefined>;
  updatePlatformSettings(data: Partial<InsertPlatformSettings>): Promise<PlatformSettings>;

  // Publisher Notifications
  getPublisherNotifications(affiliateId: string): Promise<PublisherNotification[]>;
  getPublisherNotification(id: number): Promise<PublisherNotification | undefined>;
  createPublisherNotification(data: InsertPublisherNotification): Promise<PublisherNotification>;
  markPublisherNotificationRead(id: number): Promise<void>;
  getUnreadNotificationCount(affiliateId: string): Promise<number>;
  // Campaign Publisher Management
  getCampaignDetail(campaignId: string): Promise<any>;
  disableCampaignPublisher(campaignAffiliateId: string): Promise<CampaignAffiliate | undefined>;
  extendCampaignPublisher(campaignAffiliateId: string, hours: number): Promise<CampaignAffiliate | undefined>;

  // Brand Billing & Account
  getBrandSubscription(userId: string): Promise<BrandSubscription | undefined>;
  upsertBrandSubscription(data: InsertBrandSubscription): Promise<BrandSubscription>;
  getBrandBillingRecords(userId: string, type?: string): Promise<BrandBillingRecord[]>;
  getBrandBillingRecord(id: number): Promise<BrandBillingRecord | undefined>;
  createBrandBillingRecord(data: InsertBrandBillingRecord): Promise<BrandBillingRecord>;
  getBrandPayoutMethod(userId: string): Promise<BrandPayoutMethod | undefined>;
  upsertBrandPayoutMethod(data: InsertBrandPayoutMethod): Promise<BrandPayoutMethod>;
  getBrandBillingProfile(userId: string): Promise<BrandBillingProfile | undefined>;
  upsertBrandBillingProfile(data: InsertBrandBillingProfile): Promise<BrandBillingProfile>;
  getBrandApiKeys(userId: string): Promise<BrandApiKey[]>;
  createBrandApiKey(data: InsertBrandApiKey): Promise<BrandApiKey>;
  revokeBrandApiKey(id: number, userId: string): Promise<void>;

  // Playlists
  getUserPlaylists(userId: string): Promise<Playlist[]>;
  getPlaylist(id: number): Promise<Playlist | undefined>;
  createPlaylist(data: InsertPlaylist): Promise<Playlist>;
  updatePlaylist(id: number, data: Partial<Playlist>): Promise<Playlist | undefined>;
  deletePlaylist(id: number, userId: string): Promise<void>;
  getPlaylistItems(playlistId: number): Promise<PlaylistItem[]>;
  addPlaylistItems(items: InsertPlaylistItem[]): Promise<PlaylistItem[]>;
  removePlaylistItem(id: number, playlistId?: number, userId?: string): Promise<void>;
  getUserWishlist(userId: string): Promise<Wishlist[]>;
  addToWishlist(data: InsertWishlist): Promise<Wishlist>;
  removeFromWishlist(userId: string, globalListingId: string): Promise<void>;
  isInWishlist(userId: string, globalListingId: string): Promise<boolean>;
}

export class MemStorage implements IStorage {
  private creatorBonusesMap = new Map<string, any>();
  private brandFontsMap = new Map<string, any>();
  private users: Map<string, User> = new Map();
  private brands: Map<string, Brand> = new Map();
  private products: Map<string, Product> = new Map();
  private videos: Map<string, Video> = new Map();
  private videoBrands: Map<string, VideoBrand> = new Map();
  private videoProducts: Map<string, VideoProduct> = new Map();
  private referrals: Map<string, BrandReferral> = new Map();
  private analyticsEvents: Map<string, AnalyticsEvent> = new Map();
  private payouts: Map<string, AffiliatePayout> = new Map();
  private brandKits: Map<string, BrandKit> = new Map();
  private campaigns: Map<string, Campaign> = new Map();
  private videoCarouselOverrides: Map<string, VideoCarouselOverride> = new Map();
  private detectionJobs: Map<string, VideoDetectionJob> = new Map();
  private detectionResults: Map<string, VideoDetectionResult> = new Map();
  private videoProductOverlaysMap: Map<number, VideoProductOverlay> = new Map();
  private overlayIdSeq = 0;
  private creatorInvitations: Map<string, CreatorInvitation> = new Map();
  private affiliateInvitations: Map<string, AffiliateInvitation> = new Map();
  private campaignAffiliates: Map<string, CampaignAffiliate> = new Map();
  private globalVideoLibrary: Map<string, GlobalVideoLibrary> = new Map();
  private videoLicensePurchases: Map<string, VideoLicensePurchase> = new Map();
  private videoPublishRecords: Map<string, VideoPublishRecord> = new Map();

  constructor() {
    this.seedDemoData();
  }

  private seedDemoData() {
    // Create demo user
    const demoUserId = randomUUID();
    const demoUser: User = {
      id: demoUserId,
      username: "demo_creator",
      password: "demo123",
      email: "demo@example.com",
      displayName: "Demo Creator",
      avatarUrl: null,
      role: "creator",
      affiliateTrackingId: randomUUID(),
      referralCode: `REF_${randomUUID().slice(0, 8).toUpperCase()}`,
      commissionRate: "15.00",
      charityContribution: "0.00",
      stripeCustomerId: null,
      stripeConnectAccountId: null,
      stripeConnectOnboarded: false,
    };
    this.users.set(demoUserId, demoUser);

    // Create demo brands
    const brandData = [
      { name: "Nike", category: "Fashion", website: "nike.com" },
      { name: "Apple", category: "Electronics", website: "apple.com" },
      { name: "Samsung", category: "Electronics", website: "samsung.com" },
      { name: "Adidas", category: "Fashion", website: "adidas.com" },
      { name: "Sony", category: "Electronics", website: "sony.com" },
      { name: "Sephora", category: "Beauty", website: "sephora.com" },
      { name: "Lululemon", category: "Fitness", website: "lululemon.com" },
      { name: "Dyson", category: "Home", website: "dyson.com" },
    ];

    for (const data of brandData) {
      const brandId = randomUUID();
      const brand: Brand = {
        id: brandId,
        name: data.name,
        category: data.category,
        website: data.website,
        logoUrl: null,
        description: null,
        prContactEmail: null,
        prContactName: null,
        isActive: true,
        ownerId: null,
      };
      this.brands.set(brandId, brand);
    }
  }

  // Users
  async getUser(id: string): Promise<User | undefined> {
    return this.users.get(id);
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find((u) => u.username === username);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find((u) => u.email === email);
  }

  async getUserByStripeCustomerId(customerId: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find((u) => u.stripeCustomerId === customerId);
  }

  async getUserByStripeConnectAccountId(accountId: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find((u) => u.stripeConnectAccountId === accountId);
  }

  async getUserByVerificationToken(token: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find((u) => u.emailVerificationToken === token);
  }

  async getUserByPasswordResetTokenHash(tokenHash: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find((u) => (u as any).passwordResetTokenHash === tokenHash);
  }

  async createUser(user: InsertUser): Promise<User> {
    const id = randomUUID();
    const newUser: User = {
      id,
      username: user.username,
      password: user.password,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl ?? null,
      role: user.role ?? "creator",
      affiliateTrackingId: randomUUID(),
      referralCode: `REF_${randomUUID().slice(0, 8).toUpperCase()}`,
      commissionRate: user.commissionRate ?? "15.00",
      charityContribution: user.charityContribution ?? "0.00",
      stripeCustomerId: null,
      stripeConnectAccountId: null,
      stripeConnectOnboarded: false,
    };
    this.users.set(id, newUser);
    return newUser;
  }

  async updateUser(id: string, data: Partial<InsertUser>): Promise<User | undefined> {
    const user = this.users.get(id);
    if (!user) return undefined;
    const updated = { ...user, ...data };
    this.users.set(id, updated);
    return updated;
  }

  // Brands
  async getBrands(): Promise<Brand[]> {
    return Array.from(this.brands.values()).filter((b) => b.isActive);
  }

  async getBrand(id: string): Promise<Brand | undefined> {
    return this.brands.get(id);
  }

  async createBrand(brand: InsertBrand): Promise<Brand> {
    const id = randomUUID();
    const newBrand: Brand = {
      id,
      name: brand.name,
      logoUrl: brand.logoUrl ?? null,
      website: brand.website ?? null,
      category: brand.category ?? null,
      description: brand.description ?? null,
      prContactEmail: brand.prContactEmail ?? null,
      prContactName: brand.prContactName ?? null,
      isActive: brand.isActive ?? true,
      ownerId: brand.ownerId ?? null,
    };
    this.brands.set(id, newBrand);
    return newBrand;
  }

  async updateBrand(id: string, data: Partial<InsertBrand>): Promise<Brand | undefined> {
    const brand = this.brands.get(id);
    if (!brand) return undefined;
    const updated = { ...brand, ...data };
    this.brands.set(id, updated);
    return updated;
  }

  // Products
  async getProducts(brandId?: string): Promise<Product[]> {
    const allProducts = Array.from(this.products.values()).filter((p) => p.isActive);
    if (brandId) {
      return allProducts.filter((p) => p.brandId === brandId);
    }
    return allProducts;
  }

  async getProduct(id: string): Promise<Product | undefined> {
    return this.products.get(id);
  }

  async createProduct(product: InsertProduct): Promise<Product> {
    const id = randomUUID();
    const newProduct: Product = {
      id,
      brandId: product.brandId,
      name: product.name,
      description: product.description ?? null,
      price: product.price,
      imageUrl: product.imageUrl ?? null,
      productUrl: product.productUrl ?? null,
      sku: product.sku ?? null,
      category: product.category ?? null,
      isActive: product.isActive ?? true,
    };
    this.products.set(id, newProduct);
    return newProduct;
  }

  async updateProduct(id: string, data: Partial<InsertProduct>): Promise<Product | undefined> {
    const existing = this.products.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...data } as Product;
    this.products.set(id, updated);
    return updated;
  }

  async deleteProduct(id: string): Promise<void> {
    this.products.delete(id);
  }

  // Videos
  async getVideos(creatorId?: string): Promise<Video[]> {
    const allVideos = Array.from(this.videos.values());
    if (creatorId) {
      return allVideos.filter((v) => v.creatorId === creatorId)
        .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
    }
    return allVideos.sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }

  async getVideoCountByUser(userId: string): Promise<number> {
    return Array.from(this.videos.values()).filter((v) => v.creatorId === userId).length;
  }

  async getVideo(id: string): Promise<Video | undefined> {
    return this.videos.get(id);
  }

  async createVideo(video: InsertVideo): Promise<Video> {
    const id = randomUUID();
    const newVideo: Video = {
      id,
      creatorId: video.creatorId,
      title: video.title,
      description: video.description ?? null,
      videoUrl: video.videoUrl,
      thumbnailUrl: video.thumbnailUrl ?? null,
      status: "processing",
      embedCode: null,
      utmCode: randomUUID(),
      totalViews: 0,
      totalClicks: 0,
      totalRevenue: "0.00",
      createdAt: new Date(),
    };
    this.videos.set(id, newVideo);
    return newVideo;
  }

  async updateVideo(id: string, data: Partial<InsertVideo>): Promise<Video | undefined> {
    const video = this.videos.get(id);
    if (!video) return undefined;
    const updated = { ...video, ...data } as Video;
    this.videos.set(id, updated);
    return updated;
  }

  async deleteVideo(id: string): Promise<boolean> {
    return this.videos.delete(id);
  }

  async getAllPublishedVideos(): Promise<Video[]> {
    return Array.from(this.videos.values())
      .filter((v) => v.status === "published")
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }

  // Video-Brand associations
  async addVideoBrand(videoBrand: InsertVideoBrand): Promise<VideoBrand> {
    const id = randomUUID();
    const newVideoBrand: VideoBrand = { id, ...videoBrand };
    this.videoBrands.set(id, newVideoBrand);
    return newVideoBrand;
  }

  async getVideoBrands(videoId: string): Promise<VideoBrand[]> {
    return Array.from(this.videoBrands.values()).filter((vb) => vb.videoId === videoId);
  }

  // Video-Product associations
  async addVideoProduct(videoProduct: InsertVideoProduct): Promise<VideoProduct> {
    const id = randomUUID();
    const newVideoProduct: VideoProduct = {
      id,
      videoId: videoProduct.videoId,
      productId: videoProduct.productId,
      confidence: videoProduct.confidence ?? null,
      timestamp: videoProduct.timestamp ?? null,
    };
    this.videoProducts.set(id, newVideoProduct);
    return newVideoProduct;
  }

  async getVideoProducts(videoId: string): Promise<VideoProduct[]> {
    return Array.from(this.videoProducts.values()).filter((vp) => vp.videoId === videoId);
  }

  // Brand Referrals
  async getReferrals(creatorId: string): Promise<BrandReferral[]> {
    return Array.from(this.referrals.values())
      .filter((r) => r.creatorId === creatorId)
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }

  async getReferral(id: string): Promise<BrandReferral | undefined> {
    return this.referrals.get(id);
  }

  async createReferral(referral: InsertBrandReferral): Promise<BrandReferral> {
    const id = randomUUID();
    const newReferral: BrandReferral = {
      id,
      creatorId: referral.creatorId,
      brandName: referral.brandName,
      prContactName: referral.prContactName,
      prContactEmail: referral.prContactEmail,
      productCategory: referral.productCategory ?? null,
      message: referral.message ?? null,
      status: "pending",
      signupToken: randomUUID(),
      createdAt: new Date(),
    };
    this.referrals.set(id, newReferral);
    return newReferral;
  }

  async updateReferralStatus(id: string, status: string): Promise<BrandReferral | undefined> {
    const referral = this.referrals.get(id);
    if (!referral) return undefined;
    const updated = { ...referral, status: status as any };
    this.referrals.set(id, updated);
    return updated;
  }

  // Brand Outreach
  private brandOutreachMap: Map<string, BrandOutreach> = new Map();

  async createBrandOutreach(outreach: InsertBrandOutreach): Promise<BrandOutreach> {
    const id = randomUUID();
    const token = randomUUID();
    const newOutreach: BrandOutreach = {
      id,
      creatorId: outreach.creatorId,
      videoId: outreach.videoId ?? null,
      videoUrl: outreach.videoUrl ?? null,
      videoTitle: outreach.videoTitle ?? null,
      brandName: outreach.brandName,
      prContactName: outreach.prContactName,
      prContactEmail: outreach.prContactEmail,
      creatorMessage: outreach.creatorMessage ?? null,
      authToken: token,
      status: "pending",
      authorizedAt: null,
      agreementStartedAt: null,
      agreementSignedAt: null,
      docusignEnvelopeId: null,
      brandSubscribedAt: null,
      followUpCount: 0,
      lastFollowUpAt: null,
      lastFollowUpType: null,
      adminNotes: null,
      createdAt: new Date(),
    };
    this.brandOutreachMap.set(id, newOutreach);
    return newOutreach;
  }

  async getBrandOutreach(id: string): Promise<BrandOutreach | undefined> {
    return this.brandOutreachMap.get(id);
  }

  async getBrandOutreachByToken(token: string): Promise<BrandOutreach | undefined> {
    return Array.from(this.brandOutreachMap.values()).find((o) => o.authToken === token);
  }

  async findBrandOutreachByContactEmail(email: string): Promise<BrandOutreach | undefined> {
    const needle = email.trim().toLowerCase();
    return Array.from(this.brandOutreachMap?.values() ?? []).find(
      (o: any) => (o.prContactEmail ?? "").trim().toLowerCase() === needle,
    );
  }

  async getBrandOutreachesByCreator(creatorId: string): Promise<BrandOutreach[]> {
    return Array.from(this.brandOutreachMap.values())
      .filter((o) => o.creatorId === creatorId)
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }

  async getAllBrandOutreaches(): Promise<BrandOutreach[]> {
    return Array.from(this.brandOutreachMap.values())
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }

  async updateBrandOutreachStatus(id: string, status: string, authorizedAt?: Date): Promise<BrandOutreach | undefined> {
    const outreach = this.brandOutreachMap.get(id);
    if (!outreach) return undefined;
    const updated = { ...outreach, status: status as any, authorizedAt: authorizedAt ?? outreach.authorizedAt };
    this.brandOutreachMap.set(id, updated);
    return updated;
  }

  async updateBrandOutreachAdmin(id: string, updates: Partial<Pick<BrandOutreach, "adminNotes" | "agreementStartedAt" | "agreementSignedAt" | "brandSubscribedAt" | "status">>): Promise<BrandOutreach | undefined> {
    const outreach = this.brandOutreachMap.get(id);
    if (!outreach) return undefined;
    const updated = { ...outreach, ...updates };
    this.brandOutreachMap.set(id, updated);
    return updated;
  }

  async setBrandOutreachEnvelopeId(id: string, envelopeId: string): Promise<BrandOutreach | undefined> {
    const outreach = this.brandOutreachMap.get(id);
    if (!outreach) return undefined;
    const updated = { ...outreach, docusignEnvelopeId: envelopeId };
    this.brandOutreachMap.set(id, updated);
    return updated;
  }

  async recordOutreachFollowUp(id: string, followUpType: string): Promise<BrandOutreach | undefined> {
    const outreach = this.brandOutreachMap.get(id);
    if (!outreach) return undefined;
    const updated = {
      ...outreach,
      followUpCount: (outreach.followUpCount ?? 0) + 1,
      lastFollowUpAt: new Date(),
      lastFollowUpType: followUpType as any,
    };
    this.brandOutreachMap.set(id, updated);
    return updated;
  }

  // Analytics
  async getAnalyticsEvents(videoId?: string): Promise<AnalyticsEvent[]> {
    const allEvents = Array.from(this.analyticsEvents.values());
    if (videoId) {
      return allEvents.filter((e) => e.videoId === videoId);
    }
    return allEvents;
  }

  async createAnalyticsEvent(event: InsertAnalyticsEvent): Promise<AnalyticsEvent> {
    const id = randomUUID();
    const newEvent: AnalyticsEvent = {
      id,
      videoId: event.videoId,
      eventType: event.eventType,
      productId: event.productId ?? null,
      affiliateId: event.affiliateId ?? null,
      utmSource: event.utmSource ?? null,
      utmMedium: event.utmMedium ?? null,
      utmCampaign: event.utmCampaign ?? null,
      utmCode: event.utmCode ?? null,
      referrerDomain: event.referrerDomain ?? null,
      revenue: event.revenue ?? null,
      country: event.country ?? null,
      device: event.device ?? null,
      creatorId: event.creatorId ?? null,
      viewerHash: event.viewerHash ?? null,
      createdAt: new Date(),
    };
    this.analyticsEvents.set(id, newEvent);
    return newEvent;
  }

  async countBillableViews(creatorId: string, from: Date, to: Date): Promise<number> {
    return Array.from(this.analyticsEvents.values()).filter(e => {
      const at = e.createdAt ? new Date(e.createdAt) : null;
      return (e as any).creatorId === creatorId
        && e.eventType === "view"
        && !!at && at >= from && at < to;
    }).length;
  }

  async getVideoStats(creatorId: string): Promise<{
    totalViews: number;
    totalClicks: number;
    totalRevenue: number;
    averageCTR: number;
  }> {
    const creatorVideos = await this.getVideos(creatorId);
    
    let totalViews = 0;
    let totalClicks = 0;
    let totalRevenue = 0;
    
    for (const video of creatorVideos) {
      totalViews += video.totalViews || 0;
      totalClicks += video.totalClicks || 0;
      totalRevenue += Number(video.totalRevenue || 0);
    }
    
    const averageCTR = totalViews > 0 ? (totalClicks / totalViews) * 100 : 0;

    return { totalViews, totalClicks, totalRevenue, averageCTR };
  }

  // Return the analytics events matching a scope (in-memory equivalent of the
  // DatabaseStorage scope predicate).
  private analyticsEventsInScope(scope: AnalyticsScope): AnalyticsEvent[] {
    const all = Array.from(this.analyticsEvents.values());
    if (scope.type === "creator") {
      if (scope.videoIds.length === 0) return [];
      const ids = new Set(scope.videoIds);
      return all.filter((e) => ids.has(e.videoId));
    }
    if (scope.type === "publisher") {
      return all.filter((e) => e.affiliateId === scope.affiliateId);
    }
    return all;
  }

  async getAnalyticsTimeSeries(scope: AnalyticsScope): Promise<{
    viewsByDay: { date: string; views: number }[];
    viewsByHour: { hour: number; views: number }[];
  }> {
    const now = new Date();
    const viewsByDay: { date: string; views: number }[] = [];
    const dayIndex: Record<string, number> = {};
    for (let i = 89; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split("T")[0];
      dayIndex[dateStr] = viewsByDay.length;
      viewsByDay.push({ date: dateStr, views: 0 });
    }
    const viewsByHour: { hour: number; views: number }[] = [];
    for (let h = 0; h < 24; h++) viewsByHour.push({ hour: h, views: 0 });

    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - 90);
    for (const e of this.analyticsEventsInScope(scope)) {
      if (e.eventType !== "view" || !e.createdAt) continue;
      const created = new Date(e.createdAt);
      if (created < cutoff) continue;
      const dateStr = created.toISOString().split("T")[0];
      const idx = dayIndex[dateStr];
      if (idx !== undefined) viewsByDay[idx].views += 1;
      const h = created.getHours();
      if (h >= 0 && h < 24) viewsByHour[h].views += 1;
    }
    return { viewsByDay, viewsByHour };
  }

  async getAnalyticsGeo(scope: AnalyticsScope): Promise<{ country: string; views: number; avgSpend: number }[]> {
    const agg = new Map<string, { views: number; spendSum: number; spendCount: number }>();
    for (const e of this.analyticsEventsInScope(scope)) {
      if (!e.country) continue;
      const row = agg.get(e.country) ?? { views: 0, spendSum: 0, spendCount: 0 };
      if (e.eventType === "view") row.views += 1;
      if (e.eventType === "purchase" && e.revenue != null) {
        row.spendSum += Number(e.revenue) || 0;
        row.spendCount += 1;
      }
      agg.set(e.country, row);
    }
    return Array.from(agg.entries())
      .map(([country, r]) => ({
        country,
        views: r.views,
        avgSpend: r.spendCount > 0 ? Math.round((r.spendSum / r.spendCount) * 100) / 100 : 0,
      }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 5);
  }

  async getAnalyticsDevices(scope: AnalyticsScope): Promise<{ device: string; percentage: number }[]> {
    const agg = new Map<string, number>();
    let total = 0;
    for (const e of this.analyticsEventsInScope(scope)) {
      if (e.eventType !== "view" || !e.device) continue;
      agg.set(e.device, (agg.get(e.device) ?? 0) + 1);
      total += 1;
    }
    if (total === 0) return [];
    return Array.from(agg.entries())
      .map(([device, views]) => ({ device, percentage: Math.round((views / total) * 100) }))
      .sort((a, b) => b.percentage - a.percentage);
  }

  async getAnalyticsSalesStats(scope: AnalyticsScope): Promise<{ salesVolumeUnits: number; salesVolumeValue: number }> {
    let salesVolumeUnits = 0;
    let salesVolumeValue = 0;
    for (const e of this.analyticsEventsInScope(scope)) {
      if (e.eventType !== "purchase") continue;
      salesVolumeUnits += 1;
      salesVolumeValue += Number(e.revenue) || 0;
    }
    return { salesVolumeUnits, salesVolumeValue: Math.round(salesVolumeValue * 100) / 100 };
  }

  // Payouts
  async getPayouts(userId: string): Promise<AffiliatePayout[]> {
    return Array.from(this.payouts.values())
      .filter((p) => p.userId === userId)
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }

  async getAllPayouts(): Promise<AffiliatePayout[]> {
    return Array.from(this.payouts.values())
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }

  async createPayout(payout: InsertAffiliatePayout): Promise<AffiliatePayout> {
    const id = randomUUID();
    const newPayout: AffiliatePayout = {
      id,
      userId: payout.userId,
      amount: payout.amount,
      status: payout.status ?? "pending",
      stripeTransferId: payout.stripeTransferId ?? null,
      periodStart: payout.periodStart ?? null,
      periodEnd: payout.periodEnd ?? null,
      createdAt: new Date(),
    };
    this.payouts.set(id, newPayout);
    return newPayout;
  }

  // Campaigns
  async getCampaigns(brandId: string): Promise<Campaign[]> {
    return Array.from(this.campaigns.values())
      .filter((c) => c.brandId === brandId)
      .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
  }

  async getCampaign(id: string): Promise<Campaign | undefined> {
    return this.campaigns.get(id);
  }

  async createCampaign(campaign: InsertCampaign): Promise<Campaign> {
    const id = randomUUID();
    const newCampaign: Campaign = {
      id,
      brandId: campaign.brandId,
      name: campaign.name,
      description: campaign.description ?? null,
      status: campaign.status ?? "draft",
      budget: campaign.budget,
      spentAmount: "0.00",
      startDate: campaign.startDate ?? null,
      endDate: campaign.endDate ?? null,
      targetViews: campaign.targetViews ?? null,
      targetClicks: campaign.targetClicks ?? null,
      targetConversions: campaign.targetConversions ?? null,
      targetRevenue: campaign.targetRevenue ?? null,
      actualViews: 0,
      actualClicks: 0,
      actualConversions: 0,
      actualRevenue: "0.00",
      productIds: campaign.productIds ?? null,
      creatorIds: campaign.creatorIds ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.campaigns.set(id, newCampaign);
    return newCampaign;
  }

  async updateCampaign(id: string, data: Partial<Campaign>, brandId?: string): Promise<Campaign | undefined> {
    const campaign = this.campaigns.get(id);
    if (!campaign) return undefined;
    if (brandId !== undefined && campaign.brandId !== brandId) return undefined;
    const updated = { ...campaign, ...data, updatedAt: new Date() } as Campaign;
    this.campaigns.set(id, updated);
    return updated;
  }

  async deleteCampaign(id: string, brandId?: string): Promise<boolean> {
    const campaign = this.campaigns.get(id);
    if (!campaign) return false;
    if (brandId !== undefined && campaign.brandId !== brandId) return false;
    return this.campaigns.delete(id);
  }

  async getCampaignStats(brandId: string): Promise<{
    totalCampaigns: number;
    activeCampaigns: number;
    totalBudget: number;
    totalSpent: number;
    totalRevenue: number;
    averageROI: number;
  }> {
    const campaigns = await this.getCampaigns(brandId);
    
    let totalBudget = 0;
    let totalSpent = 0;
    let totalRevenue = 0;
    let activeCampaigns = 0;
    
    for (const campaign of campaigns) {
      totalBudget += Number(campaign.budget || 0);
      totalSpent += Number(campaign.spentAmount || 0);
      totalRevenue += Number(campaign.actualRevenue || 0);
      if (campaign.status === "active") {
        activeCampaigns++;
      }
    }
    
    const averageROI = totalSpent > 0 ? ((totalRevenue - totalSpent) / totalSpent) * 100 : 0;
    
    return {
      totalCampaigns: campaigns.length,
      activeCampaigns,
      totalBudget,
      totalSpent,
      totalRevenue,
      averageROI,
    };
  }

  // Brand Kits
  async getBrandKit(userId: string): Promise<BrandKit | undefined> {
    return Array.from(this.brandKits.values()).find((kit) => kit.userId === userId);
  }

  async createBrandKit(kit: InsertBrandKit): Promise<BrandKit> {
    const id = randomUUID();
    const newKit: BrandKit = {
      id,
      userId: kit.userId,
      sourcePdfUrl: kit.sourcePdfUrl ?? null,
      extractedFonts: kit.extractedFonts ?? null,
      extractedColors: kit.extractedColors ?? null,
      manualFonts: kit.manualFonts ?? null,
      manualColors: kit.manualColors ?? null,
      defaultButtonFont: kit.defaultButtonFont ?? null,
      defaultButtonColor: kit.defaultButtonColor ?? null,
      defaultButtonTextColor: kit.defaultButtonTextColor ?? null,
      defaultCornerRadius: kit.defaultCornerRadius ?? null, // 0068: NULL inherits CAROUSEL_DEFAULTS
      defaultBackgroundOpacity: kit.defaultBackgroundOpacity ?? null,
      defaultShowThumbnail: kit.defaultShowThumbnail ?? true,
      defaultShowButton: kit.defaultShowButton ?? true,
      defaultShowPrice: kit.defaultShowPrice ?? true,
      defaultShowTitle: kit.defaultShowTitle ?? true,
      defaultButtonLabel: kit.defaultButtonLabel ?? "BUY NOW",
      defaultPosition: kit.defaultPosition ?? null,
      // Added with 0022. DatabaseStorage hands the whole object to Drizzle, so
      // it picks new columns up on its own; this one names every field, so a
      // column added there and forgotten here makes the fake QUIETLY LOSE a
      // setting the real store keeps. Compile-time errors are the only reason
      // that is caught, which is why these are typed rather than `any`.
      defaultCarouselBackgroundColor: kit.defaultCarouselBackgroundColor ?? null,
      defaultButtonCornerRadius: kit.defaultButtonCornerRadius ?? null,
      defaultBrandTitleColor: kit.defaultBrandTitleColor ?? null,
      defaultProductTitleColor: kit.defaultProductTitleColor ?? null,
      defaultButtonHoverColor: kit.defaultButtonHoverColor ?? null,
      defaultButtonOpacity: kit.defaultButtonOpacity ?? null,
      defaultCommerceEnabled: kit.defaultCommerceEnabled ?? null,
      defaultShowBrand: kit.defaultShowBrand ?? null,
      defaultCarouselWidth: kit.defaultCarouselWidth ?? null,
      defaultTitleFont: kit.defaultTitleFont ?? null,
      defaultTitleFontSize: kit.defaultTitleFontSize ?? null,
      defaultPriceFontSize: kit.defaultPriceFontSize ?? null,
      defaultButtonFontSize: kit.defaultButtonFontSize ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.brandKits.set(id, newKit);
    return newKit;
  }

  async updateBrandKit(id: string, data: Partial<InsertBrandKit>): Promise<BrandKit | undefined> {
    const kit = this.brandKits.get(id);
    if (!kit) return undefined;
    const updated = { ...kit, ...data, updatedAt: new Date() } as BrandKit;
    this.brandKits.set(id, updated);
    return updated;
  }

  // Video Carousel Overrides
  async getVideoCarouselOverride(videoId: string): Promise<VideoCarouselOverride | undefined> {
    return Array.from(this.videoCarouselOverrides.values()).find((o) => o.videoId === videoId);
  }

  async createVideoCarouselOverride(override: InsertVideoCarouselOverride): Promise<VideoCarouselOverride> {
    const id = randomUUID();
    const newOverride: VideoCarouselOverride = {
      id,
      videoId: override.videoId,
      position: override.position ?? null,
      positionOffsetX: override.positionOffsetX ?? 0,
      positionOffsetY: override.positionOffsetY ?? 0,
      delayUntilEnd: override.delayUntilEnd ?? false,
      cornerRadius: override.cornerRadius ?? null,
      backgroundOpacity: override.backgroundOpacity ?? null,
      showThumbnail: override.showThumbnail ?? null,
      showButton: override.showButton ?? null,
      showPrice: override.showPrice ?? null,
      showTitle: override.showTitle ?? null,
      buttonLabel: override.buttonLabel ?? null,
      buttonFont: override.buttonFont ?? null,
      buttonColor: override.buttonColor ?? null,
      buttonTextColor: override.buttonTextColor ?? null,
      // NULL means inherit from the brand kit — see the note in 0022.
      carouselBackgroundColor: override.carouselBackgroundColor ?? null,
      buttonCornerRadius: override.buttonCornerRadius ?? null,
      brandTitleColor: override.brandTitleColor ?? null,
      productTitleColor: override.productTitleColor ?? null,
      buttonHoverColor: override.buttonHoverColor ?? null,
      buttonOpacity: override.buttonOpacity ?? null,
      commerceEnabled: override.commerceEnabled ?? null,
      showBrand: override.showBrand ?? null,
      carouselWidth: override.carouselWidth ?? null,
      titleFont: override.titleFont ?? null,
      titleFontSize: override.titleFontSize ?? null,
      priceFontSize: override.priceFontSize ?? null,
      buttonFontSize: override.buttonFontSize ?? null,
      manualProducts: override.manualProducts ?? null,
      createdAt: new Date(),
    };
    this.videoCarouselOverrides.set(id, newOverride);
    return newOverride;
  }

  async updateVideoCarouselOverride(videoId: string, data: Partial<InsertVideoCarouselOverride>): Promise<VideoCarouselOverride | undefined> {
    const override = await this.getVideoCarouselOverride(videoId);
    if (!override) return undefined;
    const updated = { ...override, ...data } as VideoCarouselOverride;
    this.videoCarouselOverrides.set(override.id, updated);
    return updated;
  }

  // Video Detection Jobs
  async getDetectionJob(id: string): Promise<VideoDetectionJob | undefined> {
    return this.detectionJobs.get(id);
  }

  async getDetectionJobByVideoId(videoId: string): Promise<VideoDetectionJob | undefined> {
    // The LATEST scan: a re-scanned video must not report its old job.
    return Array.from(this.detectionJobs.values())
      .filter((job) => job.videoId === videoId)
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0))[0];
  }

  async createDetectionJob(job: InsertVideoDetectionJob): Promise<VideoDetectionJob> {
    const id = randomUUID();
    const newJob: VideoDetectionJob = {
      id,
      videoId: job.videoId,
      selectedBrandIds: job.selectedBrandIds ?? null,
      status: "queued",
      frameSamplingRate: job.frameSamplingRate ?? 1,
      totalFrames: 0,
      processedFrames: 0,
      error: null,
      startedAt: null,
      completedAt: null,
      createdAt: new Date(),
    };
    this.detectionJobs.set(id, newJob);
    return newJob;
  }

  async updateDetectionJob(id: string, data: Partial<VideoDetectionJob>): Promise<VideoDetectionJob | undefined> {
    const job = this.detectionJobs.get(id);
    if (!job) return undefined;
    const updated = { ...job, ...data } as VideoDetectionJob;
    this.detectionJobs.set(id, updated);
    return updated;
  }

  // Video Detection Results
  async getDetectionResults(jobId: string): Promise<VideoDetectionResult[]> {
    return Array.from(this.detectionResults.values()).filter((r) => r.jobId === jobId);
  }

  async getDetectionResultsByVideo(videoId: string): Promise<VideoDetectionResult[]> {
    return Array.from(this.detectionResults.values())
      .filter((r) => r.videoId === videoId)
      .sort((a, b) => Number(a.startTime || 0) - Number(b.startTime || 0));
  }

  async createDetectionResult(result: InsertVideoDetectionResult): Promise<VideoDetectionResult> {
    const id = randomUUID();
    const newResult: VideoDetectionResult = {
      id,
      jobId: result.jobId,
      videoId: result.videoId,
      productId: result.productId,
      brandId: result.brandId,
      confidence: result.confidence,
      frameTimestamp: result.frameTimestamp,
      startTime: result.startTime ?? null,
      endTime: result.endTime ?? null,
      boundingBox: result.boundingBox ?? null,
      createdAt: new Date(),
      reviewStatus: "pending",
      reviewedAt: null,
      reviewedBy: null,
      importedAt: null,
    };
    this.detectionResults.set(id, newResult);
    return newResult;
  }

  async getDetectionResult(id: string): Promise<VideoDetectionResult | undefined> {
    return this.detectionResults.get(id);
  }

  async reviewDetectionResult(id: string, review: DetectionReview): Promise<VideoDetectionResult | undefined> {
    const r = this.detectionResults.get(id);
    if (!r) return undefined;
    const updated: VideoDetectionResult = {
      ...r,
      reviewStatus: review.status,
      reviewedAt: new Date(),
      reviewedBy: review.reviewedBy,
      ...(review.startTime !== undefined ? { startTime: review.startTime } : {}),
      ...(review.endTime !== undefined ? { endTime: review.endTime } : {}),
    };
    this.detectionResults.set(id, updated);
    return updated;
  }

  async claimDetectionImport(id: string): Promise<boolean> {
    const r = this.detectionResults.get(id);
    if (!r || r.reviewStatus !== "accepted" || r.importedAt) return false;
    this.detectionResults.set(id, { ...r, importedAt: new Date() });
    return true;
  }

  async releaseDetectionImport(id: string): Promise<void> {
    const r = this.detectionResults.get(id);
    if (r) this.detectionResults.set(id, { ...r, importedAt: null });
  }

  // Video Product Overlays
  async getVideoProductOverlays(videoId: string): Promise<VideoProductOverlay[]> {
    return Array.from(this.videoProductOverlaysMap.values())
      .filter((o) => o.videoId === videoId)
      .sort((a, b) => (a.id as number) - (b.id as number));
  }
  async createVideoProductOverlay(overlay: InsertVideoProductOverlay): Promise<VideoProductOverlay> {
    const id = ++this.overlayIdSeq;
    const created: VideoProductOverlay = { ...overlay, id, productId: overlay.productId ?? null, productUrl: overlay.productUrl ?? null, imageUrl: overlay.imageUrl ?? null, price: overlay.price ?? null, brandName: overlay.brandName ?? null, endTime: overlay.endTime ?? null, createdAt: new Date() };
    this.videoProductOverlaysMap.set(id, created);
    return created;
  }
  async updateVideoProductOverlay(id: number, data: Partial<InsertVideoProductOverlay>): Promise<VideoProductOverlay | undefined> {
    const existing = this.videoProductOverlaysMap.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...data };
    this.videoProductOverlaysMap.set(id, updated);
    return updated;
  }
  async deleteVideoProductOverlay(id: number): Promise<void> {
    this.videoProductOverlaysMap.delete(id);
  }

  // Creator Invitations
  async getCreatorInvitations(brandId: string): Promise<CreatorInvitation[]> {
    return Array.from(this.creatorInvitations.values())
      .filter((inv) => inv.brandId === brandId)
      .sort((a, b) => (b.invitedAt?.getTime() || 0) - (a.invitedAt?.getTime() || 0));
  }

  async createCreatorInvitation(invitation: InsertCreatorInvitation): Promise<CreatorInvitation> {
    const id = randomUUID();
    const newInvitation: CreatorInvitation = {
      id,
      brandId: invitation.brandId,
      creatorName: invitation.creatorName,
      email: invitation.email,
      category: invitation.category ?? null,
      message: invitation.message ?? null,
      status: "pending",
      invitedAt: new Date(),
    };
    this.creatorInvitations.set(id, newInvitation);
    return newInvitation;
  }

  async createCreatorInvitationsBulk(invitations: InsertCreatorInvitation[]): Promise<CreatorInvitation[]> {
    const created: CreatorInvitation[] = [];
    for (const invitation of invitations) {
      const validated = insertCreatorInvitationSchema.safeParse(invitation);
      if (!validated.success) {
        continue;
      }
      const result = await this.createCreatorInvitation(validated.data);
      created.push(result);
    }
    return created;
  }

  async getCreatorInvitation(id: string): Promise<CreatorInvitation | undefined> {
    return this.creatorInvitations.get(id);
  }

  async updateCreatorInvitationStatus(id: string, status: string, brandId?: string): Promise<CreatorInvitation | undefined> {
    const invitation = this.creatorInvitations.get(id);
    if (!invitation) return undefined;
    if (brandId !== undefined && invitation.brandId !== brandId) return undefined;
    const updated = { ...invitation, status: status as "pending" | "sent" | "accepted" | "declined" };
    this.creatorInvitations.set(id, updated);
    return updated;
  }

  // Affiliate Invitations
  async getAffiliateInvitations(inviterId: string): Promise<AffiliateInvitation[]> {
    return Array.from(this.affiliateInvitations.values())
      .filter((inv) => inv.inviterId === inviterId)
      .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
  }

  async getAffiliateInvitationByToken(token: string): Promise<AffiliateInvitation | undefined> {
    return Array.from(this.affiliateInvitations.values()).find((inv) => inv.inviteToken === token);
  }

  async createAffiliateInvitation(invitation: InsertAffiliateInvitation): Promise<AffiliateInvitation> {
    const id = randomUUID();
    const newInvitation: AffiliateInvitation = {
      id,
      inviterId: invitation.inviterId,
      affiliateName: invitation.affiliateName,
      email: invitation.email,
      commissionRate: invitation.commissionRate ?? "10.00",
      message: invitation.message ?? null,
      status: "pending",
      inviteToken: randomUUID(),
      acceptedByUserId: null,
      createdAt: new Date(),
    };
    this.affiliateInvitations.set(id, newInvitation);
    return newInvitation;
  }

  async createAffiliateInvitationsBulk(invitations: InsertAffiliateInvitation[]): Promise<AffiliateInvitation[]> {
    const created: AffiliateInvitation[] = [];
    for (const invitation of invitations) {
      const result = await this.createAffiliateInvitation(invitation);
      created.push(result);
    }
    return created;
  }

  async updateAffiliateInvitationStatus(id: string, status: string, acceptedByUserId?: string): Promise<AffiliateInvitation | undefined> {
    const invitation = this.affiliateInvitations.get(id);
    if (!invitation) return undefined;
    const updated = { 
      ...invitation, 
      status: status as "pending" | "sent" | "accepted" | "declined",
      acceptedByUserId: acceptedByUserId ?? invitation.acceptedByUserId
    };
    this.affiliateInvitations.set(id, updated);
    return updated;
  }

  // Campaign Affiliates
  async getCampaignAffiliates(videoId: string): Promise<CampaignAffiliate[]> {
    return Array.from(this.campaignAffiliates.values())
      .filter((ca) => ca.videoId === videoId)
      .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
  }

  async getCampaignAffiliatesByUser(affiliateId: string): Promise<CampaignAffiliate[]> {
    return Array.from(this.campaignAffiliates.values())
      .filter((ca) => ca.affiliateId === affiliateId)
      .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
  }

  async createCampaignAffiliate(assignment: InsertCampaignAffiliate): Promise<CampaignAffiliate> {
    const id = randomUUID();
    const utmCode = randomUUID();
    const newAssignment: CampaignAffiliate = {
      id,
      videoId: assignment.videoId,
      affiliateId: assignment.affiliateId,
      commissionRate: assignment.commissionRate,
      utmCode,
      embedCode: null,
      totalClicks: 0,
      totalConversions: 0,
      totalRevenue: "0.00",
      totalEarnings: "0.00",
      notifiedAt: null,
      createdAt: new Date(),
    };
    this.campaignAffiliates.set(id, newAssignment);
    return newAssignment;
  }

  async updateCampaignAffiliateStats(id: string, stats: Partial<CampaignAffiliate>): Promise<CampaignAffiliate | undefined> {
    const assignment = this.campaignAffiliates.get(id);
    if (!assignment) return undefined;
    const updated = { ...assignment, ...stats };
    this.campaignAffiliates.set(id, updated);
    return updated;
  }

  async getAffiliatePublishersAnalytics(creatorId?: string): Promise<{
    id: string;
    affiliateId: string;
    affiliateName: string;
    affiliateEmail: string;
    totalClicks: number;
    totalConversions: number;
    totalRevenue: string;
    totalEarnings: string;
    campaignCount: number;
  }[]> {
    const affiliateMap = new Map<string, {
      id: string;
      affiliateId: string;
      affiliateName: string;
      affiliateEmail: string;
      totalClicks: number;
      totalConversions: number;
      totalRevenue: number;
      totalEarnings: number;
      campaignCount: number;
    }>();

    for (const ca of this.campaignAffiliates.values()) {
      const user = this.users.get(ca.affiliateId);
      if (!user) continue;
      // Scope to the creator's own videos when a creatorId is supplied (see the
      // DatabaseStorage implementation for why this matters).
      if (creatorId && this.videos.get(ca.videoId)?.creatorId !== creatorId) continue;

      const existing = affiliateMap.get(ca.affiliateId);
      if (existing) {
        existing.totalClicks += ca.totalClicks || 0;
        existing.totalConversions += ca.totalConversions || 0;
        existing.totalRevenue += parseFloat(ca.totalRevenue?.toString() || "0");
        existing.totalEarnings += parseFloat(ca.totalEarnings?.toString() || "0");
        existing.campaignCount += 1;
      } else {
        affiliateMap.set(ca.affiliateId, {
          id: ca.affiliateId,
          affiliateId: ca.affiliateId,
          affiliateName: user.displayName || user.username,
          affiliateEmail: user.email,
          totalClicks: ca.totalClicks || 0,
          totalConversions: ca.totalConversions || 0,
          totalRevenue: parseFloat(ca.totalRevenue?.toString() || "0"),
          totalEarnings: parseFloat(ca.totalEarnings?.toString() || "0"),
          campaignCount: 1,
        });
      }
    }

    return Array.from(affiliateMap.values()).map(a => ({
      ...a,
      totalRevenue: a.totalRevenue.toFixed(2),
      totalEarnings: a.totalEarnings.toFixed(2),
    }));
  }

  // Global Video Library
  async getGlobalVideoListings(category?: string): Promise<GlobalVideoLibrary[]> {
    let listings = Array.from(this.globalVideoLibrary.values())
      .filter((l) => l.publishStatus === "published");
    if (category) {
      listings = listings.filter((l) => l.category === category);
    }
    return listings.sort((a, b) => (b.listedAt?.getTime() || 0) - (a.listedAt?.getTime() || 0));
  }

  async getGlobalVideoListing(id: string): Promise<GlobalVideoLibrary | undefined> {
    return this.globalVideoLibrary.get(id);
  }

  async getGlobalVideoListingByVideo(videoId: string): Promise<GlobalVideoLibrary | undefined> {
    return Array.from(this.globalVideoLibrary.values()).find((l) => l.videoId === videoId);
  }

  async hasPaidPublishingFee(userId: string): Promise<boolean> {
    return Array.from(this.globalVideoLibrary.values())
      .some((l) => l.creatorId === userId && l.publishStatus === "published")
      || this.playlistsList.some((p) => p.userId === userId && p.status === "published");
  }

  async createGlobalVideoListing(listing: InsertGlobalVideoLibrary): Promise<GlobalVideoLibrary> {
    const id = randomUUID();
    const newListing: GlobalVideoLibrary = {
      id,
      videoId: listing.videoId,
      creatorId: listing.creatorId,
      licenseFee: listing.licenseFee ?? LICENSE_FEE_DECIMAL,
      publishStatus: "unpublished",
      stripePaymentIntentId: null,
      listingTitle: listing.listingTitle ?? null,
      listingDescription: listing.listingDescription ?? null,
      category: listing.category ?? null,
      tags: listing.tags ?? null,
      totalLicenses: 0,
      listedAt: null,
      createdAt: new Date(),
    };
    this.globalVideoLibrary.set(id, newListing);
    return newListing;
  }

  async updateGlobalVideoListing(id: string, data: Partial<GlobalVideoLibrary>): Promise<GlobalVideoLibrary | undefined> {
    const listing = this.globalVideoLibrary.get(id);
    if (!listing) return undefined;
    const updated = { ...listing, ...data };
    this.globalVideoLibrary.set(id, updated);
    return updated;
  }

  // Video License Purchases
  async getVideoLicensePurchases(affiliateId: string): Promise<VideoLicensePurchase[]> {
    return Array.from(this.videoLicensePurchases.values())
      .filter((p) => p.affiliateId === affiliateId)
      .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
  }

  async getVideoLicensePurchase(id: string): Promise<VideoLicensePurchase | undefined> {
    return this.videoLicensePurchases.get(id);
  }

  async createVideoLicensePurchase(purchase: InsertVideoLicensePurchase): Promise<VideoLicensePurchase> {
    const id = randomUUID();
    const utmCode = randomUUID();
    const newPurchase: VideoLicensePurchase = {
      id,
      globalListingId: purchase.globalListingId,
      affiliateId: purchase.affiliateId,
      licenseFee: purchase.licenseFee,
      status: "pending",
      stripePaymentIntentId: null,
      utmCode,
      embedCode: null,
      commissionRate: purchase.commissionRate ?? "10.00",
      purchasedAt: null,
      createdAt: new Date(),
    };
    this.videoLicensePurchases.set(id, newPurchase);
    return newPurchase;
  }

  async updateVideoLicensePurchaseStatus(id: string, status: string, paymentIntentId?: string): Promise<VideoLicensePurchase | undefined> {
    const purchase = this.videoLicensePurchases.get(id);
    if (!purchase) return undefined;
    const updated = { 
      ...purchase, 
      status: status as "pending" | "paid" | "failed" | "refunded",
      stripePaymentIntentId: paymentIntentId ?? purchase.stripePaymentIntentId,
      purchasedAt: status === "paid" ? new Date() : purchase.purchasedAt,
    };
    this.videoLicensePurchases.set(id, updated);
    return updated;
  }

  // Video Publish Records
  async getVideoPublishRecord(videoId: string): Promise<VideoPublishRecord | undefined> {
    return Array.from(this.videoPublishRecords.values()).find((r) => r.videoId === videoId && r.isActive);
  }

  async createVideoPublishRecord(record: InsertVideoPublishRecord): Promise<VideoPublishRecord> {
    const id = randomUUID();
    const newRecord: VideoPublishRecord = {
      id,
      videoId: record.videoId,
      embedCode: record.embedCode,
      embedCodeMinified: record.embedCode.replace(/\s+/g, ' ').trim(),
      widgetConfig: record.widgetConfig ?? null,
      baseUtmCode: randomUUID(),
      publishedAt: new Date(),
      isActive: true,
    };
    this.videoPublishRecords.set(id, newRecord);
    return newRecord;
  }

  async updateVideoPublishRecord(id: string, data: Partial<VideoPublishRecord>): Promise<VideoPublishRecord | undefined> {
    const record = this.videoPublishRecords.get(id);
    if (!record) return undefined;
    const updated = { ...record, ...data };
    this.videoPublishRecords.set(id, updated);
    return updated;
  }

  // Subscriber Intakes
  private subscriberIntakesMap: Map<string, SubscriberIntake> = new Map();

  async createSubscriberIntake(intake: InsertSubscriberIntake): Promise<SubscriberIntake> {
    const id = randomUUID();
    const newIntake: SubscriberIntake = {
      id,
      ...intake,
      createdAt: new Date(),
    };
    this.subscriberIntakesMap.set(id, newIntake);
    return newIntake;
  }

  async getSubscriberIntakes(): Promise<SubscriberIntake[]> {
    return Array.from(this.subscriberIntakesMap.values())
      .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
  }

  async getSubscriberIntakeByEmail(email: string): Promise<SubscriberIntake | undefined> {
    return Array.from(this.subscriberIntakesMap.values()).find(
      (i) => i.email.toLowerCase() === email.toLowerCase()
    );
  }

  // User Profiles
  private userProfilesMap: Map<string, UserProfile> = new Map();

  async getUserProfile(userId: string): Promise<UserProfile | undefined> {
    return Array.from(this.userProfilesMap.values()).find((p) => p.userId === userId);
  }

  async createUserProfile(profile: InsertUserProfile): Promise<UserProfile> {
    const id = randomUUID();
    const newProfile: UserProfile = {
      id,
      userId: profile.userId,
      bio: profile.bio ?? null,
      profileMediaUrl: profile.profileMediaUrl ?? null,
      profileMediaType: profile.profileMediaType ?? null,
      instagramHandle: profile.instagramHandle ?? null,
      locationCity: profile.locationCity ?? null,
      locationCountry: profile.locationCountry ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.userProfilesMap.set(id, newProfile);
    return newProfile;
  }

  async updateUserProfile(userId: string, data: Partial<InsertUserProfile>): Promise<UserProfile | undefined> {
    const existing = await this.getUserProfile(userId);
    if (existing) {
      const updated = { ...existing, ...data, updatedAt: new Date() };
      this.userProfilesMap.set(existing.id, updated);
      return updated;
    } else {
      return this.createUserProfile({ userId, ...data });
    }
  }

  // Creator Rewards
  private creatorRewardsMap: Map<string, CreatorReward> = new Map();

  async getCreatorRewards(creatorId: string): Promise<CreatorReward[]> {
    return Array.from(this.creatorRewardsMap.values())
      .filter((r) => r.creatorId === creatorId)
      .sort((a, b) => (b.earnedAt?.getTime() || 0) - (a.earnedAt?.getTime() || 0));
  }

  async getCreatorRewardsSummary(creatorId: string): Promise<{ totalCredits: number; availableCredits: number; redeemedCredits: number; euroValue: number }> {
    const rewards = await this.getCreatorRewards(creatorId);
    const totalCredits = rewards.reduce((sum, r) => sum + (r.creditsAmount || 0), 0);
    const redeemedCredits = rewards.filter(r => r.status === "redeemed").reduce((sum, r) => sum + (r.creditsAmount || 0), 0);
    const availableCredits = rewards.filter(r => r.status === "credited").reduce((sum, r) => sum + (r.creditsAmount || 0), 0);
    const euroValue = availableCredits;
    return { totalCredits, availableCredits, redeemedCredits, euroValue };
  }

  // createCreatorReward / redeemCreatorReward intentionally REMOVED — see IStorage.

  // ── Token wallet ──────────────────────────────────────────────────────────
  //
  // HONEST CAVEAT, read before trusting a green test here: a MemStorage
  // concurrency test proves nothing about Postgres. Node is single-threaded, so a
  // read-check-insert with no `await` between the steps is trivially atomic in
  // memory and would pass against a SQL design that loses updates. What this
  // implementation gives you is (a) faithful UNIQUE-index semantics, so the
  // one-token-per-conversion and one-debit-per-purchase paths are exercised, and
  // (b) real interleaving, because every primitive below yields. The Postgres
  // guarantees — pg_advisory_xact_lock plus the post-insert re-read — must be
  // verified on staging against a real database.

  private tokenLedgerRows: TokenLedgerEntry[] = [];
  /** Coarse stand-in for the per-user advisory lock: one wallet txn at a time. */
  private walletTxChain: Promise<unknown> = Promise.resolve();

  /** Reject a row that would violate one of the four partial unique indexes. */
  private assertTokenLedgerUnique(row: TokenLedgerEntry): void {
    const clash = this.tokenLedgerRows.find((r) => {
      if (row.reason === "brand_conversion" && r.reason === "brand_conversion") {
        if (row.sourceBrandId && r.sourceBrandId === row.sourceBrandId) return true;
        if (row.sourceSubscriptionUserId && r.sourceSubscriptionUserId === row.sourceSubscriptionUserId) return true;
      }
      if (row.spendRefId && r.spendRefId === row.spendRefId && r.spendRefType === row.spendRefType) return true;
      if (row.stripeBalanceTxnId && r.stripeBalanceTxnId === row.stripeBalanceTxnId) return true;
      return false;
    });
    if (clash) {
      // Shaped like a pg error so isUniqueViolation() treats it identically.
      throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
    }
  }

  async runWalletTransaction<T>(fn: (tx: WalletTx) => Promise<T>): Promise<T> {
    const run = this.walletTxChain.then(async () => {
      // Rows written by THIS transaction, so a throw can roll them back.
      const staged: string[] = [];
      const tx: WalletTx = {
        lockUser: async () => { await Promise.resolve(); },
        sumBalance: async (userId: string) => {
          await Promise.resolve();
          return this.tokenLedgerRows
            .filter((r) => r.userId === userId)
            .reduce((sum, r) => sum + r.deltaTokens, 0);
        },
        // OLDEST FIRST — the FIFO grant-value walk in server/wallet.ts depends on it.
        listRows: async (userId: string) => {
          await Promise.resolve();
          return this.tokenLedgerRows
            .filter((r) => r.userId === userId)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
            .map((r) => ({ deltaTokens: r.deltaTokens, usdValueCents: r.usdValueCents }));
        },
        insertEntry: async (entry: NewLedgerEntry) => {
          await Promise.resolve();
          const row: TokenLedgerEntry = {
            id: randomUUID(),
            userId: entry.userId,
            deltaTokens: entry.deltaTokens,
            reason: entry.reason,
            usdValueCents: entry.usdValueCents,
            sourceBrandId: entry.sourceBrandId ?? null,
            sourceSubscriptionUserId: entry.sourceSubscriptionUserId ?? null,
            stripeSubscriptionId: entry.stripeSubscriptionId ?? null,
            attributionMethod: entry.attributionMethod ?? null,
            attributedVideoId: entry.attributedVideoId ?? null,
            brandReferralId: entry.brandReferralId ?? null,
            spendRefType: entry.spendRefType ?? null,
            spendRefId: entry.spendRefId ?? null,
            stripeBalanceTxnId: entry.stripeBalanceTxnId ?? null,
            description: entry.description ?? null,
            adminNote: entry.adminNote ?? null,
            createdAt: new Date(),
          };
          if (row.deltaTokens === 0) throw new Error("token_ledger_delta_nonzero violated");
          this.assertTokenLedgerUnique(row);
          this.tokenLedgerRows.push(row);
          staged.push(row.id);
          return row;
        },
      };
      try {
        return await fn(tx);
      } catch (err) {
        // ROLLBACK: drop everything this transaction inserted.
        this.tokenLedgerRows = this.tokenLedgerRows.filter((r) => !staged.includes(r.id));
        throw err;
      }
    });
    // Keep the chain alive even when this transaction rejects.
    this.walletTxChain = run.catch(() => undefined);
    return run;
  }

  async getTokenLedger(userId: string): Promise<TokenLedgerEntry[]> {
    return this.tokenLedgerRows
      .filter((r) => r.userId === userId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async getTokenBalance(userId: string): Promise<number> {
    return this.tokenLedgerRows
      .filter((r) => r.userId === userId)
      .reduce((sum, r) => sum + r.deltaTokens, 0);
  }

  async getTokenLedgerEntryBySpendRef(spendRefType: string, spendRefId: string): Promise<TokenLedgerEntry | undefined> {
    return this.tokenLedgerRows.find((r) => r.spendRefType === spendRefType && r.spendRefId === spendRefId);
  }

  async attachStripeBalanceTxn(entryId: string, stripeBalanceTxnId: string): Promise<TokenLedgerEntry | undefined> {
    const idx = this.tokenLedgerRows.findIndex((r) => r.id === entryId && r.stripeBalanceTxnId === null);
    if (idx === -1) return undefined;
    const updated = { ...this.tokenLedgerRows[idx], stripeBalanceTxnId };
    this.tokenLedgerRows[idx] = updated;
    return updated;
  }

  /** Deliberately UNFILTERED by isActive — see IStorage. */
  async getBrandsByOwnerId(ownerId: string): Promise<Brand[]> {
    return Array.from(this.brands.values()).filter((b) => b.ownerId === ownerId);
  }

  async getEarliestTaggingCreatorForBrand(
    brandId: string,
  ): Promise<{ creatorId: string; videoId: string; taggedAt: Date | null } | undefined> {
    const tagged = Array.from(this.videoBrands.values())
      .filter((vb) => vb.brandId === brandId)
      .map((vb) => this.videos.get(vb.videoId))
      .filter((v): v is Video => !!v)
      // (created_at ASC NULLS LAST, id ASC) — must match the SQL exactly.
      .sort((a, b) => {
        const at = a.createdAt ? a.createdAt.getTime() : Number.POSITIVE_INFINITY;
        const bt = b.createdAt ? b.createdAt.getTime() : Number.POSITIVE_INFINITY;
        if (at !== bt) return at - bt;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
    const first = tagged[0];
    if (!first) return undefined;
    return { creatorId: first.creatorId, videoId: first.id, taggedAt: first.createdAt ?? null };
  }

  // Embed Deployments
  private embedDeploymentsMap: Map<string, EmbedDeployment> = new Map();

  async getEmbedDeployment(affiliateId: string, videoId: string, referrerDomain: string, utmCode: string): Promise<EmbedDeployment | undefined> {
    return Array.from(this.embedDeploymentsMap.values()).find(d => d.affiliateId === affiliateId && d.videoId === videoId && d.referrerDomain === referrerDomain && d.utmCode === utmCode);
  }

  async getEmbedDeploymentsByAffiliate(affiliateId: string): Promise<EmbedDeployment[]> {
    return Array.from(this.embedDeploymentsMap.values()).filter(d => d.affiliateId === affiliateId);
  }

  async createEmbedDeployment(deployment: InsertEmbedDeployment): Promise<EmbedDeployment> {
    const id = randomUUID();
    const newDeploy: EmbedDeployment = { id, ...deployment, totalLoads: 1, firstSeenAt: new Date(), lastSeenAt: new Date(), referrerUrl: deployment.referrerUrl ?? null };
    this.embedDeploymentsMap.set(id, newDeploy);
    return newDeploy;
  }

  async incrementEmbedDeploymentLoads(id: string): Promise<EmbedDeployment | undefined> {
    const deploy = this.embedDeploymentsMap.get(id);
    if (!deploy) return undefined;
    const updated = { ...deploy, totalLoads: (deploy.totalLoads || 0) + 1, lastSeenAt: new Date() };
    this.embedDeploymentsMap.set(id, updated);
    return updated;
  }

  // Commission Transactions
  private commissionTransactionsMap: Map<string, CommissionTransaction> = new Map();

  async getCommissionTransactions(affiliateId: string): Promise<CommissionTransaction[]> {
    return Array.from(this.commissionTransactionsMap.values()).filter(t => t.affiliateId === affiliateId);
  }

  async getCommissionTransactionsByVideo(videoId: string): Promise<CommissionTransaction[]> {
    return Array.from(this.commissionTransactionsMap.values()).filter(t => t.videoId === videoId);
  }

  async createCommissionTransaction(transaction: InsertCommissionTransaction): Promise<CommissionTransaction> {
    const id = randomUUID();
    const newTx: CommissionTransaction = {
      id,
      affiliateId: transaction.affiliateId,
      analyticsEventId: transaction.analyticsEventId ?? null,
      videoId: transaction.videoId,
      productId: transaction.productId ?? null,
      saleAmount: transaction.saleAmount,
      commissionRate: transaction.commissionRate,
      commissionAmount: transaction.commissionAmount,
      status: "pending",
      campaignAffiliateId: transaction.campaignAffiliateId ?? null,
      licensePurchaseId: transaction.licensePurchaseId ?? null,
      payoutId: transaction.payoutId ?? null,
      externalOrderId: transaction.externalOrderId ?? null,
      storeConnectionId: transaction.storeConnectionId ?? null,
      kind: transaction.kind ?? null,
      createdAt: new Date(),
    };
    this.commissionTransactionsMap.set(id, newTx);
    return newTx;
  }

  async updateCommissionTransactionStatus(id: string, status: string): Promise<CommissionTransaction | undefined> {
    const tx = this.commissionTransactionsMap.get(id);
    if (!tx) return undefined;
    const updated = { ...tx, status: status as "pending" | "approved" | "paid" | "rejected" | "reversed" };
    this.commissionTransactionsMap.set(id, updated);
    return updated;
  }

  async getCommissionsByStatus(status: string): Promise<CommissionTransaction[]> {
    return Array.from(this.commissionTransactionsMap.values()).filter(t => t.status === status);
  }

  async getCommissionsByPayoutId(payoutId: string): Promise<CommissionTransaction[]> {
    return Array.from(this.commissionTransactionsMap.values()).filter(t => t.payoutId === payoutId);
  }

  async getCommissionTransaction(id: string): Promise<CommissionTransaction | undefined> {
    return this.commissionTransactionsMap.get(id);
  }

  async hasCommissionForExternalOrder(externalOrderId: string, storeConnectionId?: string | null): Promise<boolean> {
    // Store order ids are only unique within a store — when a store is supplied, scope by it
    // so store A's order id can't match store B's identical id. Legacy 1-arg callers keep the
    // order-id-only behavior.
    return Array.from(this.commissionTransactionsMap.values()).some(t =>
      t.externalOrderId === externalOrderId &&
      (storeConnectionId == null || t.storeConnectionId === storeConnectionId));
  }

  private videoOrdersMap = new Map<string, any>();

  async createVideoOrder(row: any): Promise<{ id: string }> {
    const id = randomUUID();
    this.videoOrdersMap.set(row.stripeCheckoutSessionId, { id, ...row, status: "pending", createdAt: new Date(), paidAt: null, refundedAt: null });
    return { id };
  }

  async markVideoOrderPaid(sessionId: string, paymentIntentId: string | null): Promise<VideoOrder | null> {
    const o = this.videoOrdersMap.get(sessionId);
    if (!o || o.status !== "pending") return null;   // same one-shot guard as SQL
    o.status = "paid"; o.paidAt = new Date();
    if (paymentIntentId) o.stripePaymentIntentId = paymentIntentId;
    return o as VideoOrder;
  }

  async getVideoOrderBySession(sessionId: string): Promise<VideoOrder | null> {
    return (this.videoOrdersMap.get(sessionId) as VideoOrder) ?? null;
  }

  // ── Vouchers ───────────────────────────────────────────────────────────────
  private vouchersMap = new Map<string, any>();
  private voucherRedemptionsList: any[] = [];

  async createVoucher(v: any): Promise<Voucher> {
    const row = { id: randomUUID(), ...v, code: v.code.toUpperCase(), revokedAt: null, createdAt: new Date() };
    this.vouchersMap.set(row.id, row);
    return row as Voucher;
  }

  async getVoucherByCode(code: string): Promise<VoucherRecord | null> {
    // Same canonical comparison as DatabaseStorage — a fake that matches more
    // loosely, or more strictly, than the real thing hides exactly this bug.
    const canon = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const want = canon(code);
    const row = Array.from(this.vouchersMap.values()).find(v => canon(v.code) === want);
    return row ?? null;
  }

  async countVoucherRedemptions(voucherId: string): Promise<number> {
    return this.voucherRedemptionsList.filter(r => r.voucherId === voucherId).length;
  }

  async listVouchers(): Promise<Array<Voucher & { redemptionCount: number; redeemedBy: string | null; referrerEmail: string | null }>> {
    return Array.from(this.vouchersMap.values()).map(v => {
      const first = this.voucherRedemptionsList.find(r => r.voucherId === v.id);
      return {
        ...v,
        redemptionCount: this.voucherRedemptionsList.filter(r => r.voucherId === v.id).length,
        redeemedBy: first ? (this.users.get(first.userId)?.email ?? null) : null,
        referrerEmail: (v as any).referrerUserId ? (this.users.get((v as any).referrerUserId)?.email ?? null) : null,
      };
    });
  }

  async setVoucherWindow(
    target: { batchId?: string; assignedTo?: string },
    window: { activeFrom?: Date | null; expiresAt?: Date | null },
  ): Promise<number> {
    if (window.activeFrom === undefined && window.expiresAt === undefined) return 0;
    let n = 0;
    for (const v of Array.from(this.vouchersMap.values())) {
      const hit = target.batchId ? v.batchId === target.batchId : v.assignedTo === target.assignedTo;
      if (!hit) continue;
      if (window.activeFrom !== undefined) v.activeFrom = window.activeFrom;
      if (window.expiresAt !== undefined) v.expiresAt = window.expiresAt;
      n++;
    }
    return n;
  }

  async bulkVoucherAction(ids: string[], action: VoucherBulkAction): Promise<VoucherBulkResult> {
    const out: VoucherBulkResult = { updated: 0, deleted: 0, revoked: 0, skipped: 0, accountsUpdated: 0 };
    const used = (id: string) => this.voucherRedemptionsList.some((r) => r.voucherId === id);
    for (const id of ids) {
      const v = this.vouchersMap.get(id);
      if (!v) { out.skipped++; continue; }
      if (action.kind === "role") {
        if (used(id)) { out.skipped++; continue; }
        v.roleRestriction = action.role; out.updated++;
      } else if (action.kind === "dates") {
        if (action.activeFrom !== undefined) v.activeFrom = action.activeFrom;
        if (action.expiresAt !== undefined) v.expiresAt = action.expiresAt;
        out.updated++;
      } else if (action.kind === "passes") {
        v.creatorPasses = action.passes; out.updated++;
      } else if (action.kind === "revoke" || (action.kind === "delete" && used(id))) {
        if (v.revokedAt) { out.skipped++; continue; }
        v.revokedAt = new Date(); out.revoked++;
      } else {
        this.vouchersMap.delete(id); out.deleted++;
      }
    }
    return out;
  }

  async setVoucherPartners(
    entries: Array<{ code: string; partner: string | null }>,
  ): Promise<{ updated: number; unmatched: string[] }> {
    // Same canonical comparison as getVoucherByCode — a fake that matches on the
    // raw string would pass tests the real, punctuation-insensitive one fails.
    const canon = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const unmatched: string[] = [];
    let updated = 0;
    for (const { code, partner } of entries) {
      const want = canon(code);
      const hits = Array.from(this.vouchersMap.values()).filter(v => canon(v.code) === want);
      if (hits.length === 0) { unmatched.push(code); continue; }
      for (const v of hits) { v.partner = partner; updated++; }
    }
    return { updated, unmatched };
  }

  async setVoucherAssignee(id: string, assignedTo: string | null): Promise<boolean> {
    const v = this.vouchersMap.get(id);
    if (!v) return false;
    v.assignedTo = assignedTo;
    return true;
  }

  async setVoucherPartner(id: string, partner: string | null): Promise<boolean> {
    const v = this.vouchersMap.get(id);
    if (!v) return false;
    (v as any).partner = partner;
    return true;
  }

  async setVoucherReferrer(id: string, referrerUserId: string | null): Promise<boolean> {
    const v = this.vouchersMap.get(id);
    if (!v) return false;
    (v as any).referrerUserId = referrerUserId;
    return true;
  }

  async countVouchersInBatch(batchId: string): Promise<number> {
    return Array.from(this.vouchersMap.values()).filter((v: any) => v.batchId === batchId).length;
  }

  // ── Overage ────────────────────────────────────────────────────────────────
  private planAllowancesMap: Map<string, any> = new Map();
  private overageChargesList: any[] = [];

  async getPlanAllowances(): Promise<any[]> {
    return Array.from(this.planAllowancesMap.values());
  }

  async upsertPlanAllowance(a: any): Promise<any> {
    const row = { ...a, updatedAt: new Date() };
    this.planAllowancesMap.set(a.plan, row);
    return row;
  }

  async countVideosInPeriod(creatorId: string, from: Date, to: Date): Promise<number> {
    return Array.from(this.videos.values()).filter(v =>
      v.creatorId === creatorId && v.createdAt != null && v.createdAt >= from && v.createdAt < to,
    ).length;
  }

  async countBillableViewsInPeriod(creatorId: string, from: Date, to: Date): Promise<number> {
    // Same billable definition as DatabaseStorage: view events with a
    // viewerHash inside the window. The fake must not count more generously
    // than the real thing — that is the "fake more capable than reality" trap
    // voucher-insert-columns.test.ts documents.
    return Array.from(this.analyticsEvents.values()).filter((e: any) =>
      e.creatorId === creatorId && e.eventType === "view" && e.viewerHash != null &&
      e.createdAt != null && e.createdAt >= from && e.createdAt < to,
    ).length;
  }

  async getSubscriptionsForOverage(): Promise<Array<{ userId: string; plan: string; stripeSubscriptionId: string | null; stripeCustomerId: string | null }>> {
    const out: any[] = [];
    for (const sub of Array.from(this.brandSubscriptionsMap.values())) {
      if (sub.status !== "active") continue;
      const u = this.users.get(sub.userId);
      out.push({
        userId: sub.userId, plan: sub.plan,
        stripeSubscriptionId: sub.stripeSubscriptionId ?? null,
        stripeCustomerId: u?.stripeCustomerId ?? null,
      });
    }
    return out;
  }

  async getFreeAccountsForOverage(): Promise<Array<{ userId: string; role: string; stripeCustomerId: string | null }>> {
    const out: any[] = [];
    for (const u of Array.from(this.users.values()) as any[]) {
      if (!u.cardOnFile || !u.overageCardRequired || u.isAdmin) continue;
      const sub = this.brandSubscriptionsMap.get(u.id);
      if (sub && sub.status === "active") continue; // billed via the subscription path
      out.push({ userId: u.id, role: u.role, stripeCustomerId: u.stripeCustomerId ?? null });
    }
    return out;
  }

  async getRetentionCandidates(): Promise<Array<{
    videoId: string; userId: string; videoUrl: string;
    freeAccessEndedAt: Date | null; embedCount: number; licenseCount: number;
  }>> {
    const out: any[] = [];
    for (const v of Array.from(this.videos.values()) as any[]) {
      if (v.mediaDeletedAt) continue;
      const u: any = this.users.get(v.creatorId);
      if (!u || u.isAdmin) continue;
      const sub = this.brandSubscriptionsMap.get(u.id);
      if (sub && sub.status === "active") continue; // a paying account never expires
      out.push({
        videoId: v.id,
        userId: u.id,
        videoUrl: v.videoUrl,
        freeAccessEndedAt: u.freeAccessUntil ?? null,
        embedCount: Array.from(this.embedDeploymentsMap.values()).filter((e: any) => e.videoId === v.id).length,
        // Through the global listing, exactly as the SQL does — a license
        // purchase has no videoId of its own.
        licenseCount: (() => {
          const listingIds = new Set(
            Array.from(this.globalVideoLibrary.values())
              .filter((g: any) => g.videoId === v.id).map((g: any) => g.id),
          );
          return Array.from(this.videoLicensePurchases.values())
            .filter((l: any) => listingIds.has(l.globalListingId)).length;
        })(),
      });
    }
    return out;
  }

  async markVideoMediaDeleted(videoId: string, at: Date): Promise<void> {
    const v: any = this.videos.get(videoId);
    if (v) { v.mediaDeletedAt = at; v.status = "archived"; }
  }

  async getBrandsDueTrialFollowup(now: Date): Promise<Array<{ id: string; email: string; displayName: string | null; freeAccessUntil: Date | null }>> {
    const out: any[] = [];
    const redeemedUserIds = new Set(this.voucherRedemptionsList?.map((r: any) => r.userId) ?? []);
    for (const u of Array.from(this.users.values()) as any[]) {
      if (u.role !== "brand" || u.isAdmin || u.trialFollowupEmailSentAt) continue;
      if (!u.freeAccess || !u.freeAccessUntil) continue;
      if (redeemedUserIds.has(u.id)) continue; // voucher window, not a trial
      const created = new Date(u.createdAt).getTime();
      const ageHours = (now.getTime() - created) / 3_600_000;
      if (ageHours >= 48 && ageHours <= 14 * 24) out.push({ id: u.id, email: u.email, displayName: u.displayName ?? null, freeAccessUntil: u.freeAccessUntil });
    }
    return out;
  }

  async markTrialFollowupSent(userId: string, at: Date): Promise<void> {
    const u: any = this.users.get(userId);
    if (u) u.trialFollowupEmailSentAt = at;
  }

  async findVideoByBunnyGuid(guid: string): Promise<Video | undefined> {
    return Array.from(this.videos.values()).find(v => (v.videoUrl ?? "").includes(guid));
  }

  async claimOverageCharge(row: any): Promise<any | null> {
    const dup = this.overageChargesList.find(r =>
      r.userId === row.userId && r.periodStart.getTime() === row.periodStart.getTime(),
    );
    if (dup) return null;
    const rec = { ...row, id: randomUUID(), createdAt: new Date(), stripeInvoiceItemId: null, error: null };
    this.overageChargesList.push(rec);
    return rec;
  }

  async markOverageBilled(id: string, stripeInvoiceItemId: string): Promise<void> {
    const r = this.overageChargesList.find(x => x.id === id);
    if (r) { r.status = "billed"; r.stripeInvoiceItemId = stripeInvoiceItemId; }
  }

  async markOverageFailed(id: string, error: string): Promise<void> {
    const r = this.overageChargesList.find(x => x.id === id);
    if (r) { r.status = "failed"; r.error = error; }
  }

  async listOverageCharges(): Promise<any[]> {
    return [...this.overageChargesList];
  }

  async getRedeemedVoucherForUser(userId: string): Promise<Voucher | null> {
    const r = this.voucherRedemptionsList.find((x: any) => x.userId === userId);
    return r ? ((this.vouchersMap.get(r.voucherId) as Voucher) ?? null) : null;
  }

  async revokeVoucher(id: string): Promise<boolean> {
    const v = this.vouchersMap.get(id);
    if (!v || v.revokedAt) return false;
    v.revokedAt = new Date();
    return true;
  }

  async redeemVoucher(voucherId: string, userId: string, maxRedemptions: number | null) {
    // Same caveat as the wallet: single-threaded Node makes this trivially
    // atomic and proves nothing about Postgres. The real guarantee is the
    // advisory lock plus the unique index in DatabaseStorage.
    if (this.voucherRedemptionsList.some(r => r.voucherId === voucherId && r.userId === userId)) {
      return { redeemed: false, reason: "already_redeemed" as const };
    }
    const n = this.voucherRedemptionsList.filter(r => r.voucherId === voucherId).length;
    if (maxRedemptions != null && n >= maxRedemptions) {
      return { redeemed: false, reason: "exhausted" as const };
    }
    this.voucherRedemptionsList.push({ id: randomUUID(), voucherId, userId, redeemedAt: new Date() });
    return { redeemed: true };
  }

  async getCommissionsByExternalOrder(externalOrderId: string, storeConnectionId?: string | null): Promise<CommissionTransaction[]> {
    return Array.from(this.commissionTransactionsMap.values()).filter(t =>
      t.externalOrderId === externalOrderId &&
      (storeConnectionId == null || t.storeConnectionId === storeConnectionId));
  }

  // ── Platform fee accruals ──────────────────────────────────────────────────
  // In-memory mirror of the DatabaseStorage behavior, including the unique
  // (store_connection_id, external_order_id) guard — which is thrown as a 23505
  // so recordFeeAccrual's dedup path behaves identically here.
  private feeAccrualsMap = new Map<string, any>();

  async createPlatformFeeAccrual(row: AccrualRow): Promise<{ id: string }> {
    const key = `${row.storeConnectionId}::${row.externalOrderId}`;
    if (this.feeAccrualsMap.has(key)) {
      const err: any = new Error("duplicate key value violates unique constraint");
      err.code = "23505";
      throw err;
    }
    const id = randomUUID();
    this.feeAccrualsMap.set(key, { id, ...row, status: row.status ?? "accrued", voidedAt: null, createdAt: new Date() });
    return { id };
  }

  async voidPlatformFeeAccrual(storeConnectionId: string, externalOrderId: string) {
    const key = `${storeConnectionId}::${externalOrderId}`;
    const row = this.feeAccrualsMap.get(key);
    if (!row) return { voided: false, alreadyVoided: false, wasInvoiced: false };
    if (row.status === "void") return { voided: false, alreadyVoided: true, wasInvoiced: false };
    const wasInvoiced = row.status === "invoiced" || row.status === "paid";
    row.status = "void";
    row.voidedAt = new Date();
    return { voided: true, alreadyVoided: false, wasInvoiced };
  }

  async getFeeAccrualSummary(opts: { brandUserId?: string; from?: Date; to?: Date } = {}): Promise<FeeAccrualSummaryRow[]> {
    const byKey = new Map<string, FeeAccrualSummaryRow>();
    // Array.from rather than iterating the Map directly — this file's tsconfig
    // target predates downlevel iteration, same as the other Map reads here.
    for (const r of Array.from(this.feeAccrualsMap.values())) {
      if (r.status === "void") continue;
      if (opts.brandUserId && r.brandUserId !== opts.brandUserId) continue;
      if (opts.from && r.occurredAt < opts.from) continue;
      if (opts.to && r.occurredAt >= opts.to) continue;
      const key = `${r.brandUserId}::${r.currency}`;
      const acc = byKey.get(key) ?? {
        brandUserId: r.brandUserId, brandName: null, brandEmail: null, currency: r.currency,
        orders: 0, attributedOrders: 0, grossSalesCents: 0, marketplaceFeeCents: 0, platformCents: 0,
      };
      acc.orders += 1;
      if (r.attributionState === "attributed") acc.attributedOrders += 1;
      acc.grossSalesCents += r.saleCents;
      acc.marketplaceFeeCents += r.marketplaceFeeCents;
      acc.platformCents += r.platformCents;
      byKey.set(key, acc);
    }
    return Array.from(byKey.values());
  }

  async listFeeAccruals(opts: { brandUserId?: string; status?: string; limit?: number } = {}): Promise<PlatformFeeAccrual[]> {
    return Array.from(this.feeAccrualsMap.values())
      .filter(r => (!opts.brandUserId || r.brandUserId === opts.brandUserId) &&
                   (!opts.status || r.status === opts.status))
      .slice(0, Math.min(opts.limit ?? 200, 1000)) as PlatformFeeAccrual[];
  }

  // ── Fee invoicing ──────────────────────────────────────────────────────────
  //
  // Same caveat as the wallet above: Node is single-threaded, so the atomicity
  // this shows proves nothing about Postgres. The real guarantee is the
  // pg_advisory_xact_lock in DatabaseStorage, verified against a real database.
  private feeInvoicesMap = new Map<string, any>();

  async claimAccrualsForInvoice(args: {
    brandUserId: string; currency: string; periodStart: Date; periodEnd: Date;
  }): Promise<InvoiceClaim | null> {
    const rows = Array.from(this.feeAccrualsMap.values()).filter(r =>
      r.brandUserId === args.brandUserId &&
      r.currency === args.currency.toLowerCase() &&
      r.status === "accrued" &&
      r.marketplaceFeeCents > 0 &&
      r.occurredAt >= args.periodStart && r.occurredAt < args.periodEnd);

    if (rows.length === 0) return null;

    const subtotalCents = rows.reduce((s, r) => s + r.marketplaceFeeCents, 0);
    const id = randomUUID();
    this.feeInvoicesMap.set(id, {
      id, brandUserId: args.brandUserId, currency: args.currency.toLowerCase(),
      periodStart: args.periodStart, periodEnd: args.periodEnd,
      subtotalCents, lineCount: rows.length, status: "pending",
      stripeInvoiceId: null, hostedInvoiceUrl: null, finalized: false,
      createdAt: new Date(), updatedAt: new Date(),
    });
    for (const r of rows) { r.status = "invoiced"; r.invoicedAt = new Date(); r.feeInvoiceId = id; }

    return {
      invoice: {
        id, brandUserId: args.brandUserId, currency: args.currency.toLowerCase(),
        subtotalCents, lineCount: rows.length, status: "pending",
        stripeInvoiceId: null, hostedInvoiceUrl: null, finalized: false,
      },
      accruals: rows.map(r => ({
        id: r.id, marketplaceFeeCents: r.marketplaceFeeCents, currency: r.currency,
        externalOrderId: r.externalOrderId, saleCents: r.saleCents,
      })),
    };
  }

  async releaseInvoiceClaim(feeInvoiceId: string, reason: string, status: "failed" | "void"): Promise<void> {
    for (const r of Array.from(this.feeAccrualsMap.values())) {
      if (r.feeInvoiceId === feeInvoiceId) { r.status = "accrued"; r.invoicedAt = null; r.feeInvoiceId = null; }
    }
    const inv = this.feeInvoicesMap.get(feeInvoiceId);
    if (inv) { inv.status = status; inv.error = reason.slice(0, 500); inv.updatedAt = new Date(); }
  }

  async markInvoiceCreated(feeInvoiceId: string, stripeInvoiceId: string, hostedInvoiceUrl: string | null): Promise<void> {
    const inv = this.feeInvoicesMap.get(feeInvoiceId);
    if (inv) { inv.status = "created"; inv.stripeInvoiceId = stripeInvoiceId; inv.hostedInvoiceUrl = hostedInvoiceUrl; inv.updatedAt = new Date(); }
    for (const r of Array.from(this.feeAccrualsMap.values())) {
      if (r.feeInvoiceId === feeInvoiceId) r.stripeInvoiceId = stripeInvoiceId;
    }
  }

  async markInvoiceFinalized(feeInvoiceId: string, hostedInvoiceUrl: string | null): Promise<void> {
    const inv = this.feeInvoicesMap.get(feeInvoiceId);
    if (inv) { inv.finalized = true; inv.hostedInvoiceUrl = hostedInvoiceUrl; inv.updatedAt = new Date(); }
  }

  async getFeeInvoice(feeInvoiceId: string): Promise<FeeInvoiceRecord | null> {
    return this.feeInvoicesMap.get(feeInvoiceId) ?? null;
  }

  async listFeeInvoices(brandUserId?: string): Promise<FeeInvoice[]> {
    return Array.from(this.feeInvoicesMap.values())
      .filter(i => !brandUserId || i.brandUserId === brandUserId) as FeeInvoice[];
  }

  async getBrandStripeCustomerId(brandUserId: string): Promise<string | null> {
    return this.users.get(brandUserId)?.stripeCustomerId ?? null;
  }

  async getBrandsWithBillableAccruals(from: Date, to: Date): Promise<Array<{ brandUserId: string; currency: string }>> {
    const seen = new Map<string, { brandUserId: string; currency: string }>();
    for (const r of Array.from(this.feeAccrualsMap.values())) {
      if (r.status !== "accrued" || r.marketplaceFeeCents <= 0) continue;
      if (r.occurredAt < from || r.occurredAt >= to) continue;
      seen.set(`${r.brandUserId}::${r.currency}`, { brandUserId: r.brandUserId, currency: r.currency });
    }
    return Array.from(seen.values());
  }

  // ── Scheduler ──────────────────────────────────────────────────────────────
  // The unique (jobName, scheduledFor) claim is mirrored so the race path is
  // exercised, but see the wallet caveat above: single-threaded Node proves
  // nothing about Postgres. The real guarantee is the unique index.
  private scheduledRuns = new Map<string, any>();

  async claimRun(jobName: string, scheduledFor: Date): Promise<{ id: string } | null> {
    const key = `${jobName}::${scheduledFor.toISOString()}`;
    if (this.scheduledRuns.has(key)) return null;
    const id = randomUUID();
    this.scheduledRuns.set(key, {
      id, jobName, scheduledFor, status: "running", startedAt: new Date(),
      finishedAt: null, items: 0, detail: null,
    });
    return { id };
  }

  async completeRun(runId: string, result: { status: "success" | "failed" | "skipped"; items: number; detail: string }): Promise<void> {
    for (const r of Array.from(this.scheduledRuns.values())) {
      if (r.id === runId) {
        r.status = result.status; r.items = result.items;
        r.detail = result.detail.slice(0, 4000); r.finishedAt = new Date();
      }
    }
  }

  async lastRunOccurrence(jobName: string): Promise<Date | null> {
    const times = Array.from(this.scheduledRuns.values())
      .filter(r => r.jobName === jobName)
      .map(r => r.scheduledFor.getTime());
    return times.length ? new Date(Math.max(...times)) : null;
  }

  async listScheduledRuns(limit = 50): Promise<ScheduledJobRun[]> {
    return Array.from(this.scheduledRuns.values()).slice(0, limit) as ScheduledJobRun[];
  }

  async markCommissionsPaid(commissionIds: string[], payoutId: string): Promise<void> {
    for (const id of commissionIds) {
      const tx = this.commissionTransactionsMap.get(id);
      // Only advance rows still "approved" — a concurrently reversed/paid/rejected row must
      // not be resurrected to paid by a payout run (mirrors the DB status guard).
      if (tx && tx.status === "approved") {
        this.commissionTransactionsMap.set(id, { ...tx, status: "paid", payoutId } as CommissionTransaction);
      }
    }
  }
  // ── Uploaded brand fonts ─────────────────────────────────────────────────

  async createBrandFont(f: any): Promise<any> {
    const row = { id: randomUUID(), createdAt: new Date(), sizeBytes: null, ...f };
    this.brandFontsMap.set(row.id, row);
    return row;
  }

  async getBrandFonts(userId: string): Promise<any[]> {
    return Array.from(this.brandFontsMap.values()).filter((f: any) => f.userId === userId && !f.removedAt);
  }

  async deleteBrandFont(id: string, userId: string): Promise<boolean> {
    const f: any = this.brandFontsMap.get(id);
    if (!f || f.userId !== userId || f.removedAt) return false;
    f.removedAt = new Date();
    return true;
  }

  async getBrandFontById(id: string): Promise<any | undefined> {
    return this.brandFontsMap.get(id);
  }

  // ── Creator subscription bonuses ─────────────────────────────────────────

  async recordCreatorBonus(b: any): Promise<any | null> {
    // Mirrors the real unique index, so a test exercising redelivery behaves
    // the same here as in Postgres.
    const clash = Array.from(this.creatorBonusesMap.values()).find(
      (x: any) => x.stripeInvoiceId === b.stripeInvoiceId && x.creatorId === b.creatorId,
    );
    if (clash) return null;
    const row = { id: randomUUID(), status: "approved", payoutId: null, createdAt: new Date(), ...b };
    this.creatorBonusesMap.set(row.id, row);
    return row;
  }

  async getCreatorBonusesByStatus(status: string): Promise<any[]> {
    return Array.from(this.creatorBonusesMap.values()).filter((b: any) => b.status === status);
  }

  async markCreatorBonusesPaid(ids: string[], payoutId: string): Promise<void> {
    for (const id of ids) {
      const b: any = this.creatorBonusesMap.get(id);
      if (b && b.status === "approved") { b.status = "paid"; b.payoutId = payoutId; }
    }
  }

  async reverseCreatorBonusesForInvoice(stripeInvoiceId: string): Promise<number> {
    let n = 0;
    for (const b of Array.from(this.creatorBonusesMap.values()) as any[]) {
      if (b.stripeInvoiceId === stripeInvoiceId && b.status === "approved") { b.status = "reversed"; n++; }
    }
    return n;
  }

  async getCreatorBonusesForUser(creatorId: string): Promise<any[]> {
    return Array.from(this.creatorBonusesMap.values()).filter((b: any) => b.creatorId === creatorId);
  }


  async markCommissionsReversed(commissionIds: string[]): Promise<void> {
    for (const id of commissionIds) {
      const tx = this.commissionTransactionsMap.get(id);
      if (tx) this.commissionTransactionsMap.set(id, { ...tx, status: "reversed" } as CommissionTransaction);
    }
  }

  async updatePayoutStatus(id: string, status: string, stripeTransferId?: string): Promise<AffiliatePayout | undefined> {
    const p = this.payouts.get(id);
    if (!p) return undefined;
    const updated = { ...p, status, ...(stripeTransferId ? { stripeTransferId } : {}) } as AffiliatePayout;
    this.payouts.set(id, updated);
    return updated;
  }

  async getPayoutByStripeTransferId(stripeTransferId: string): Promise<AffiliatePayout | undefined> {
    return Array.from(this.payouts.values()).find((p) => p.stripeTransferId === stripeTransferId);
  }

  async getAffiliateEarningsFromLedger(affiliateId: string): Promise<{ totalSales: number; totalCommission: number; pendingCommission: number; approvedCommission: number; paidCommission: number; reversedCommission: number; transactionCount: number }> {
    const txs = Array.from(this.commissionTransactionsMap.values()).filter(t => t.affiliateId === affiliateId);
    // Headline totals exclude clawed-back (reversed) and moderation-rejected rows, so a
    // refunded sale stops counting toward the affiliate's sales/commission once reversed.
    const counted = txs.filter(t => t.status !== "reversed" && t.status !== "rejected");
    return {
      totalSales: counted.reduce((sum, t) => sum + parseFloat(t.saleAmount || "0"), 0),
      totalCommission: counted.reduce((sum, t) => sum + parseFloat(t.commissionAmount || "0"), 0),
      pendingCommission: txs.filter(t => t.status === "pending").reduce((sum, t) => sum + parseFloat(t.commissionAmount || "0"), 0),
      approvedCommission: txs.filter(t => t.status === "approved").reduce((sum, t) => sum + parseFloat(t.commissionAmount || "0"), 0),
      paidCommission: txs.filter(t => t.status === "paid").reduce((sum, t) => sum + parseFloat(t.commissionAmount || "0"), 0),
      reversedCommission: txs.filter(t => t.status === "reversed").reduce((sum, t) => sum + parseFloat(t.commissionAmount || "0"), 0),
      transactionCount: txs.length,
    };
  }

  // UTM Resolution
  async resolveUtmToAffiliate(utmCode: string): Promise<{ affiliateId: string; campaignAffiliateId: string | null; videoId: string; commissionRate: string } | null> {
    const caMatch = Array.from(this.campaignAffiliates.values()).find(ca => ca.utmCode === utmCode);
    if (caMatch) {
      return { affiliateId: caMatch.affiliateId, campaignAffiliateId: caMatch.id, videoId: caMatch.videoId, commissionRate: caMatch.commissionRate || "10.00" };
    }

    const lpMatch = Array.from(this.videoLicensePurchases.values()).find(lp => lp.utmCode === utmCode);
    if (lpMatch) {
      const listing = Array.from(this.globalVideoLibrary.values()).find(g => g.id === lpMatch.globalListingId);
      if (listing) {
        return { affiliateId: lpMatch.affiliateId, campaignAffiliateId: null, videoId: listing.videoId, commissionRate: lpMatch.commissionRate || "10.00" };
      }
    }

    // Default self-attribution: a video's own utmCode attributes to its creator.
    const videoMatch = Array.from(this.videos.values()).find((v) => v.utmCode === utmCode);
    if (videoMatch) {
      return { affiliateId: videoMatch.creatorId, campaignAffiliateId: null, videoId: videoMatch.id, commissionRate: "8.00" };
    }

    return null;
  }

  // Platform fee/commission settings — MemStorage
  private platformSettingsRow: PlatformSettings | undefined;
  async getPlatformSettings(): Promise<PlatformSettings | undefined> {
    return this.platformSettingsRow;
  }
  async updatePlatformSettings(data: Partial<InsertPlatformSettings>): Promise<PlatformSettings> {
    const base: PlatformSettings = this.platformSettingsRow ?? {
      id: "singleton", marketplaceFeePct: null, creatorPct: null, publisherPct: null, updatedAt: new Date(),
    };
    this.platformSettingsRow = { ...base, ...data, id: "singleton", updatedAt: new Date() } as PlatformSettings;
    return this.platformSettingsRow;
  }

  // Publisher Notifications & Publisher Management — MemStorage stubs
  private publisherNotificationsList: PublisherNotification[] = [];
  async getPublisherNotifications(affiliateId: string): Promise<PublisherNotification[]> {
    return this.publisherNotificationsList.filter(n => n.affiliateId === affiliateId).sort((a, b) => +new Date(b.createdAt!) - +new Date(a.createdAt!));
  }
  async getPublisherNotification(id: number): Promise<PublisherNotification | undefined> {
    return this.publisherNotificationsList.find(n => n.id === id);
  }
  async createPublisherNotification(data: InsertPublisherNotification): Promise<PublisherNotification> {
    const n: PublisherNotification = { id: Date.now(), createdAt: new Date(), ...data } as any;
    this.publisherNotificationsList.push(n);
    return n;
  }
  async markPublisherNotificationRead(id: number): Promise<void> {
    const n = this.publisherNotificationsList.find(x => x.id === id);
    if (n) n.isRead = true;
  }
  async getUnreadNotificationCount(affiliateId: string): Promise<number> {
    return this.publisherNotificationsList.filter(n => n.affiliateId === affiliateId && !n.isRead).length;
  }
  async getCampaignDetail(campaignId: string): Promise<any> { return null; }
  async disableCampaignPublisher(campaignAffiliateId: string): Promise<CampaignAffiliate | undefined> { return undefined; }
  async extendCampaignPublisher(campaignAffiliateId: string, hours: number): Promise<CampaignAffiliate | undefined> { return undefined; }

  // Brand Billing & Account — MemStorage stubs (in-memory maps)
  private brandSubscriptionsMap: Map<string, BrandSubscription> = new Map();
  private brandBillingRecordsList: BrandBillingRecord[] = [];
  private brandPayoutMethodsMap: Map<string, BrandPayoutMethod> = new Map();
  private brandBillingProfilesMap: Map<string, BrandBillingProfile> = new Map();
  private brandApiKeysList: BrandApiKey[] = [];

  async getBrandSubscription(userId: string): Promise<BrandSubscription | undefined> {
    return this.brandSubscriptionsMap.get(userId);
  }
  async upsertBrandSubscription(data: InsertBrandSubscription): Promise<BrandSubscription> {
    const sub: BrandSubscription = { id: Date.now(), ...data } as any;
    this.brandSubscriptionsMap.set(data.userId, sub);
    return sub;
  }
  async getBrandBillingRecords(userId: string, type?: string): Promise<BrandBillingRecord[]> {
    return this.brandBillingRecordsList.filter(r => r.userId === userId && (!type || r.type === type));
  }
  async getBrandBillingRecord(id: number): Promise<BrandBillingRecord | undefined> {
    return this.brandBillingRecordsList.find(r => r.id === id);
  }
  async createBrandBillingRecord(data: InsertBrandBillingRecord): Promise<BrandBillingRecord> {
    const record: BrandBillingRecord = { id: Date.now(), createdAt: new Date(), ...data } as any;
    this.brandBillingRecordsList.push(record);
    return record;
  }
  async getBrandPayoutMethod(userId: string): Promise<BrandPayoutMethod | undefined> {
    return this.brandPayoutMethodsMap.get(userId);
  }
  async upsertBrandPayoutMethod(data: InsertBrandPayoutMethod): Promise<BrandPayoutMethod> {
    const method: BrandPayoutMethod = { id: Date.now(), updatedAt: new Date(), ...data } as any;
    this.brandPayoutMethodsMap.set(data.userId, method);
    return method;
  }
  async getBrandBillingProfile(userId: string): Promise<BrandBillingProfile | undefined> {
    return this.brandBillingProfilesMap.get(userId);
  }
  async upsertBrandBillingProfile(data: InsertBrandBillingProfile): Promise<BrandBillingProfile> {
    const profile: BrandBillingProfile = { id: Date.now(), updatedAt: new Date(), ...data } as any;
    this.brandBillingProfilesMap.set(data.userId, profile);
    return profile;
  }
  async getBrandApiKeys(userId: string): Promise<BrandApiKey[]> {
    return this.brandApiKeysList.filter(k => k.userId === userId && k.isActive);
  }
  async createBrandApiKey(data: InsertBrandApiKey): Promise<BrandApiKey> {
    const key: BrandApiKey = { id: Date.now(), createdAt: new Date(), lastUsedAt: null, ...data } as any;
    this.brandApiKeysList.push(key);
    return key;
  }
  async revokeBrandApiKey(id: number, userId: string): Promise<void> {
    const key = this.brandApiKeysList.find(k => k.id === id && k.userId === userId);
    if (key) key.isActive = false;
  }

  // Playlists (in-memory)
  private playlistsList: Playlist[] = [];
  private playlistItemsList: PlaylistItem[] = [];

  async getUserPlaylists(userId: string): Promise<Playlist[]> {
    return this.playlistsList.filter(p => p.userId === userId);
  }
  async getPlaylist(id: number): Promise<Playlist | undefined> {
    return this.playlistsList.find(p => p.id === id);
  }
  async createPlaylist(data: InsertPlaylist): Promise<Playlist> {
    const pl: Playlist = { id: Date.now(), createdAt: new Date(), status: "draft", stripePaymentIntentId: null, licenseFeeTotal: null, embedCode: null, publishedAt: null, ...data } as any;
    this.playlistsList.push(pl);
    return pl;
  }
  async updatePlaylist(id: number, data: Partial<Playlist>): Promise<Playlist | undefined> {
    const idx = this.playlistsList.findIndex(p => p.id === id);
    if (idx === -1) return undefined;
    this.playlistsList[idx] = { ...this.playlistsList[idx], ...data };
    return this.playlistsList[idx];
  }
  async deletePlaylist(id: number, userId: string): Promise<void> {
    // Only wipe items when the playlist is actually owned by userId; otherwise a
    // caller could delete a victim's items by passing someone else's playlist id.
    const owned = this.playlistsList.some(p => p.id === id && p.userId === userId);
    if (!owned) return;
    this.playlistsList = this.playlistsList.filter(p => !(p.id === id && p.userId === userId));
    this.playlistItemsList = this.playlistItemsList.filter(i => i.playlistId !== id);
  }
  async getPlaylistItems(playlistId: number): Promise<PlaylistItem[]> {
    return this.playlistItemsList.filter(i => i.playlistId === playlistId);
  }
  async addPlaylistItems(items: InsertPlaylistItem[]): Promise<PlaylistItem[]> {
    const created = items.map(item => ({
      id: Date.now() + Math.random(),
      utmCode: crypto.randomUUID(),
      addedAt: new Date(),
      ...item,
    } as unknown as PlaylistItem));
    this.playlistItemsList.push(...created);
    return created;
  }
  async removePlaylistItem(id: number, playlistId?: number, userId?: string): Promise<void> {
    // Defense-in-depth: when a playlist id + owner are supplied, only remove the
    // item if it belongs to that playlist and the playlist is owned by userId.
    if (playlistId !== undefined) {
      if (userId !== undefined) {
        const owned = this.playlistsList.some(p => p.id === playlistId && p.userId === userId);
        if (!owned) return;
      }
      this.playlistItemsList = this.playlistItemsList.filter(i => !(i.id === id && i.playlistId === playlistId));
      return;
    }
    this.playlistItemsList = this.playlistItemsList.filter(i => i.id !== id);
  }

  private wishlistItems: Wishlist[] = [];

  async getUserWishlist(userId: string): Promise<Wishlist[]> {
    return this.wishlistItems.filter(w => w.userId === userId);
  }

  async addToWishlist(data: InsertWishlist): Promise<Wishlist> {
    const entry: Wishlist = { id: randomUUID(), createdAt: new Date(), ...data };
    this.wishlistItems.push(entry);
    return entry;
  }

  async removeFromWishlist(userId: string, globalListingId: string): Promise<void> {
    this.wishlistItems = this.wishlistItems.filter(
      w => !(w.userId === userId && w.globalListingId === globalListingId)
    );
  }

  async isInWishlist(userId: string, globalListingId: string): Promise<boolean> {
    return this.wishlistItems.some(w => w.userId === userId && w.globalListingId === globalListingId);
  }
}

// DatabaseStorage implementation using PostgreSQL
export class DatabaseStorage implements IStorage {
  // Users
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(sql`LOWER(${users.email}) = LOWER(${email})`);
    return user;
  }

  async getUserByStripeCustomerId(customerId: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.stripeCustomerId, customerId));
    return user;
  }

  async getUserByStripeConnectAccountId(accountId: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.stripeConnectAccountId, accountId));
    return user;
  }

  async getUserByVerificationToken(token: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.emailVerificationToken, token));
    return user;
  }

  async getUserByPasswordResetTokenHash(tokenHash: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.passwordResetTokenHash, tokenHash));
    return user;
  }

  async createUser(user: InsertUser): Promise<User> {
    const [newUser] = await db.insert(users).values(user).returning();
    return newUser;
  }

  async updateUser(id: string, data: Partial<InsertUser>): Promise<User | undefined> {
    const [updated] = await db.update(users).set(data).where(eq(users.id, id)).returning();
    return updated;
  }

  // Brands
  async getBrands(): Promise<Brand[]> {
    return db.select().from(brands);
  }

  async getBrand(id: string): Promise<Brand | undefined> {
    const [brand] = await db.select().from(brands).where(eq(brands.id, id));
    return brand;
  }

  async createBrand(brand: InsertBrand): Promise<Brand> {
    const [newBrand] = await db.insert(brands).values(brand).returning();
    return newBrand;
  }

  async updateBrand(id: string, data: Partial<InsertBrand>): Promise<Brand | undefined> {
    const [updated] = await db.update(brands).set(data).where(eq(brands.id, id)).returning();
    return updated;
  }

  // Products
  async getProducts(brandId?: string): Promise<Product[]> {
    if (brandId) {
      return db.select().from(products).where(eq(products.brandId, brandId));
    }
    return db.select().from(products);
  }

  async getProduct(id: string): Promise<Product | undefined> {
    const [product] = await db.select().from(products).where(eq(products.id, id));
    return product;
  }

  async createProduct(product: InsertProduct): Promise<Product> {
    const [newProduct] = await db.insert(products).values(product).returning();
    return newProduct;
  }

  async updateProduct(id: string, data: Partial<InsertProduct>): Promise<Product | undefined> {
    const [updated] = await db.update(products).set(data).where(eq(products.id, id)).returning();
    return updated;
  }

  async deleteProduct(id: string): Promise<void> {
    await db.delete(products).where(eq(products.id, id));
  }

  // Videos
  async getVideos(creatorId?: string): Promise<Video[]> {
    if (creatorId) {
      return db.select().from(videos).where(eq(videos.creatorId, creatorId)).orderBy(desc(videos.createdAt));
    }
    return db.select().from(videos).orderBy(desc(videos.createdAt));
  }

  async getVideoCountByUser(userId: string): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)::int` }).from(videos).where(eq(videos.creatorId, userId));
    return result[0]?.count ?? 0;
  }

  async getVideo(id: string): Promise<Video | undefined> {
    const [video] = await db.select().from(videos).where(eq(videos.id, id));
    return video;
  }

  async createVideo(video: InsertVideo): Promise<Video> {
    const [newVideo] = await db.insert(videos).values(video).returning();
    return newVideo;
  }

  async updateVideo(id: string, data: Partial<InsertVideo>): Promise<Video | undefined> {
    const [updated] = await db.update(videos).set(data).where(eq(videos.id, id)).returning();
    return updated;
  }

  async deleteVideo(id: string): Promise<boolean> {
    const result = await db.delete(videos).where(eq(videos.id, id));
    return true;
  }

  async getAllPublishedVideos(): Promise<Video[]> {
    return db.select().from(videos).where(eq(videos.status, "published"));
  }

  // Video-Brand associations
  async addVideoBrand(videoBrand: InsertVideoBrand): Promise<VideoBrand> {
    const [newVb] = await db.insert(videoBrands).values(videoBrand).returning();
    return newVb;
  }

  async getVideoBrands(videoId: string): Promise<VideoBrand[]> {
    return db.select().from(videoBrands).where(eq(videoBrands.videoId, videoId));
  }

  // Video-Product associations
  async addVideoProduct(videoProduct: InsertVideoProduct): Promise<VideoProduct> {
    const [newVp] = await db.insert(videoProducts).values(videoProduct).returning();
    return newVp;
  }

  async getVideoProducts(videoId: string): Promise<VideoProduct[]> {
    return db.select().from(videoProducts).where(eq(videoProducts.videoId, videoId));
  }

  // Brand Referrals
  async getReferrals(creatorId: string): Promise<BrandReferral[]> {
    return db.select().from(brandReferrals).where(eq(brandReferrals.creatorId, creatorId)).orderBy(desc(brandReferrals.createdAt));
  }

  async getReferral(id: string): Promise<BrandReferral | undefined> {
    const [referral] = await db.select().from(brandReferrals).where(eq(brandReferrals.id, id));
    return referral;
  }

  async createReferral(referral: InsertBrandReferral): Promise<BrandReferral> {
    const [newReferral] = await db.insert(brandReferrals).values(referral).returning();
    return newReferral;
  }

  async updateReferralStatus(id: string, status: string): Promise<BrandReferral | undefined> {
    const validStatus = status as "pending" | "sent" | "accepted" | "declined";
    const [updated] = await db.update(brandReferrals).set({ status: validStatus }).where(eq(brandReferrals.id, id)).returning();
    return updated;
  }

  // Brand Outreach
  async createBrandOutreach(outreach: InsertBrandOutreach): Promise<BrandOutreach> {
    const [created] = await db.insert(brandOutreachRequests).values(outreach).returning();
    return created;
  }

  async getBrandOutreach(id: string): Promise<BrandOutreach | undefined> {
    const [outreach] = await db.select().from(brandOutreachRequests).where(eq(brandOutreachRequests.id, id));
    return outreach;
  }

  async getBrandOutreachByToken(token: string): Promise<BrandOutreach | undefined> {
    const [outreach] = await db.select().from(brandOutreachRequests).where(eq(brandOutreachRequests.authToken, token));
    return outreach;
  }

  async findBrandOutreachByContactEmail(email: string): Promise<BrandOutreach | undefined> {
    const [row] = await db.select().from(brandOutreachRequests)
      .where(sql`lower(trim(${brandOutreachRequests.prContactEmail})) = ${email.trim().toLowerCase()}`)
      .limit(1);
    return row;
  }

  async getBrandOutreachesByCreator(creatorId: string): Promise<BrandOutreach[]> {
    return db.select().from(brandOutreachRequests)
      .where(eq(brandOutreachRequests.creatorId, creatorId))
      .orderBy(desc(brandOutreachRequests.createdAt));
  }

  async getAllBrandOutreaches(): Promise<BrandOutreach[]> {
    return db.select().from(brandOutreachRequests).orderBy(desc(brandOutreachRequests.createdAt));
  }

  async updateBrandOutreachStatus(id: string, status: string, authorizedAt?: Date): Promise<BrandOutreach | undefined> {
    const updateData: any = { status };
    if (authorizedAt) updateData.authorizedAt = authorizedAt;
    const [updated] = await db.update(brandOutreachRequests).set(updateData).where(eq(brandOutreachRequests.id, id)).returning();
    return updated;
  }

  async updateBrandOutreachAdmin(id: string, updates: Partial<Pick<BrandOutreach, "adminNotes" | "agreementStartedAt" | "agreementSignedAt" | "brandSubscribedAt" | "status">>): Promise<BrandOutreach | undefined> {
    const [updated] = await db.update(brandOutreachRequests).set(updates as any).where(eq(brandOutreachRequests.id, id)).returning();
    return updated;
  }

  async setBrandOutreachEnvelopeId(id: string, envelopeId: string): Promise<BrandOutreach | undefined> {
    const [updated] = await db.update(brandOutreachRequests).set({ docusignEnvelopeId: envelopeId }).where(eq(brandOutreachRequests.id, id)).returning();
    return updated;
  }

  async recordOutreachFollowUp(id: string, followUpType: string): Promise<BrandOutreach | undefined> {
    const existing = await this.getBrandOutreach(id);
    if (!existing) return undefined;
    const [updated] = await db.update(brandOutreachRequests).set({
      followUpCount: (existing.followUpCount ?? 0) + 1,
      lastFollowUpAt: new Date(),
      lastFollowUpType: followUpType as any,
    }).where(eq(brandOutreachRequests.id, id)).returning();
    return updated;
  }

  // Analytics
  async getAnalyticsEvents(videoId?: string): Promise<AnalyticsEvent[]> {
    if (videoId) {
      return db.select().from(analyticsEvents).where(eq(analyticsEvents.videoId, videoId));
    }
    return db.select().from(analyticsEvents);
  }

  async createAnalyticsEvent(event: InsertAnalyticsEvent): Promise<AnalyticsEvent> {
    const [newEvent] = await db.insert(analyticsEvents).values(event).returning();
    return newEvent;
  }

  /**
   * Billable views for one creator in a half-open period [from, to).
   *
   * Reads the denormalized creator_id rather than joining through videos and
   * inlining the creator's video-id list into an IN (...) predicate, which is
   * what getVideoStats below still does. Served by
   * analytics_events_creator_period_idx as a single range scan.
   *
   * Deduplication is NOT applied here: it happens at write time via the partial
   * unique index, so every row this counts is already exactly one billable
   * view. Re-deriving it at read time would be a second, divergent definition
   * of the same rule.
   */
  async countBillableViews(creatorId: string, from: Date, to: Date): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(analyticsEvents)
      .where(
        and(
          eq(analyticsEvents.creatorId, creatorId),
          eq(analyticsEvents.eventType, "view"),
          gte(analyticsEvents.createdAt, from),
          lt(analyticsEvents.createdAt, to),
        ),
      );
    return row?.count ?? 0;
  }

  async getVideoStats(creatorId: string): Promise<{ totalViews: number; totalClicks: number; totalRevenue: number; averageCTR: number }> {
    // Aggregate real analytics events across all of the creator's videos.
    const creatorVideos = await db.select({ id: videos.id }).from(videos).where(eq(videos.creatorId, creatorId));
    const ids = creatorVideos.map((v) => v.id);
    if (ids.length === 0) return { totalViews: 0, totalClicks: 0, totalRevenue: 0, averageCTR: 0 };

    const rows = await db
      .select({
        eventType: analyticsEvents.eventType,
        count: sql<number>`count(*)::int`,
        revenue: sql<number>`coalesce(sum(${analyticsEvents.revenue}), 0)::float`,
      })
      .from(analyticsEvents)
      .where(inArray(analyticsEvents.videoId, ids))
      .groupBy(analyticsEvents.eventType);

    let totalViews = 0;
    let totalClicks = 0;
    let totalRevenue = 0;
    for (const r of rows) {
      if (r.eventType === "view") totalViews = Number(r.count) || 0;
      else if (r.eventType === "click") totalClicks = Number(r.count) || 0;
      totalRevenue += Number(r.revenue) || 0;
    }
    const averageCTR = totalViews > 0 ? Math.round((totalClicks / totalViews) * 10000) / 100 : 0;
    return { totalViews, totalClicks, totalRevenue: Math.round(totalRevenue * 100) / 100, averageCTR };
  }

  // Build a SQL scope predicate for an analytics aggregation, or `null` when the
  // scope resolves to "no rows possible" (e.g. a creator with zero videos) so
  // callers can short-circuit and return empty results.
  private analyticsScopeSql(scope: AnalyticsScope): ReturnType<typeof sql> | null {
    if (scope.type === "creator") {
      if (scope.videoIds.length === 0) return null;
      return sql`${analyticsEvents.videoId} IN ${scope.videoIds}`;
    }
    if (scope.type === "publisher") {
      return sql`${analyticsEvents.affiliateId} = ${scope.affiliateId}`;
    }
    // brand: platform-wide (unscoped)
    return sql`TRUE`;
  }

  async getAnalyticsTimeSeries(scope: AnalyticsScope): Promise<{
    viewsByDay: { date: string; views: number }[];
    viewsByHour: { hour: number; views: number }[];
  }> {
    const scopeSql = this.analyticsScopeSql(scope);
    // Zero-filled 90-day contiguous array (client slices the tail per range).
    const now = new Date();
    const viewsByDay: { date: string; views: number }[] = [];
    const dayIndex: Record<string, number> = {};
    for (let i = 89; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split("T")[0];
      dayIndex[dateStr] = viewsByDay.length;
      viewsByDay.push({ date: dateStr, views: 0 });
    }
    // Zero-filled 24-hour buckets so the heatmap always has 24 bars.
    const viewsByHour: { hour: number; views: number }[] = [];
    for (let h = 0; h < 24; h++) viewsByHour.push({ hour: h, views: 0 });

    if (!scopeSql) return { viewsByDay, viewsByHour };

    const dayRows = await db
      .select({
        date: sql<string>`to_char(date_trunc('day', ${analyticsEvents.createdAt}), 'YYYY-MM-DD')`,
        views: sql<number>`count(*)::int`,
      })
      .from(analyticsEvents)
      .where(sql`${analyticsEvents.eventType} = 'view' AND ${analyticsEvents.createdAt} >= now() - interval '90 days' AND ${scopeSql}`)
      .groupBy(sql`date_trunc('day', ${analyticsEvents.createdAt})`);
    for (const r of dayRows) {
      const idx = dayIndex[r.date];
      if (idx !== undefined) viewsByDay[idx].views = Number(r.views) || 0;
    }

    const hourRows = await db
      .select({
        hour: sql<number>`extract(hour from ${analyticsEvents.createdAt})::int`,
        views: sql<number>`count(*)::int`,
      })
      .from(analyticsEvents)
      .where(sql`${analyticsEvents.eventType} = 'view' AND ${scopeSql}`)
      .groupBy(sql`extract(hour from ${analyticsEvents.createdAt})`);
    for (const r of hourRows) {
      const h = Number(r.hour);
      if (h >= 0 && h < 24) viewsByHour[h].views = Number(r.views) || 0;
    }

    return { viewsByDay, viewsByHour };
  }

  async getAnalyticsGeo(scope: AnalyticsScope): Promise<{ country: string; views: number; avgSpend: number }[]> {
    const scopeSql = this.analyticsScopeSql(scope);
    if (!scopeSql) return [];
    const rows = await db
      .select({
        country: analyticsEvents.country,
        views: sql<number>`count(*) FILTER (WHERE ${analyticsEvents.eventType} = 'view')::int`,
        avgSpend: sql<number>`COALESCE(AVG(CASE WHEN ${analyticsEvents.eventType} = 'purchase' THEN ${analyticsEvents.revenue}::numeric END), 0)::float`,
      })
      .from(analyticsEvents)
      .where(sql`${analyticsEvents.country} IS NOT NULL AND ${scopeSql}`)
      .groupBy(analyticsEvents.country)
      .orderBy(sql`count(*) FILTER (WHERE ${analyticsEvents.eventType} = 'view') DESC`)
      .limit(5);
    return rows.map((r) => ({
      country: r.country || "Unknown",
      views: Number(r.views) || 0,
      avgSpend: Math.round((Number(r.avgSpend) || 0) * 100) / 100,
    }));
  }

  async getAnalyticsDevices(scope: AnalyticsScope): Promise<{ device: string; percentage: number }[]> {
    const scopeSql = this.analyticsScopeSql(scope);
    if (!scopeSql) return [];
    const rows = await db
      .select({
        device: analyticsEvents.device,
        views: sql<number>`count(*)::int`,
      })
      .from(analyticsEvents)
      .where(sql`${analyticsEvents.eventType} = 'view' AND ${analyticsEvents.device} IS NOT NULL AND ${scopeSql}`)
      .groupBy(analyticsEvents.device);
    const total = rows.reduce((s, r) => s + (Number(r.views) || 0), 0);
    if (total === 0) return [];
    return rows
      .map((r) => ({
        device: r.device || "Unknown",
        percentage: Math.round(((Number(r.views) || 0) / total) * 100),
      }))
      .sort((a, b) => b.percentage - a.percentage);
  }

  async getAnalyticsSalesStats(scope: AnalyticsScope): Promise<{ salesVolumeUnits: number; salesVolumeValue: number }> {
    const scopeSql = this.analyticsScopeSql(scope);
    if (!scopeSql) return { salesVolumeUnits: 0, salesVolumeValue: 0 };
    const [row] = await db
      .select({
        units: sql<number>`count(*)::int`,
        value: sql<number>`COALESCE(SUM(${analyticsEvents.revenue}::numeric), 0)::float`,
      })
      .from(analyticsEvents)
      .where(sql`${analyticsEvents.eventType} = 'purchase' AND ${scopeSql}`);
    return {
      salesVolumeUnits: Number(row?.units) || 0,
      salesVolumeValue: Math.round((Number(row?.value) || 0) * 100) / 100,
    };
  }

  // Payouts
  async getPayouts(userId: string): Promise<AffiliatePayout[]> {
    return db.select().from(affiliatePayouts).where(eq(affiliatePayouts.userId, userId));
  }

  async getAllPayouts(): Promise<AffiliatePayout[]> {
    return db.select().from(affiliatePayouts).orderBy(desc(affiliatePayouts.createdAt));
  }

  async createPayout(payout: InsertAffiliatePayout): Promise<AffiliatePayout> {
    const [newPayout] = await db.insert(affiliatePayouts).values(payout).returning();
    return newPayout;
  }

  // Campaigns
  async getCampaigns(brandId: string): Promise<Campaign[]> {
    return db.select().from(campaigns).where(eq(campaigns.brandId, brandId));
  }

  async getCampaign(id: string): Promise<Campaign | undefined> {
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, id));
    return campaign;
  }

  async createCampaign(campaign: InsertCampaign): Promise<Campaign> {
    const [newCampaign] = await db.insert(campaigns).values(campaign).returning();
    return newCampaign;
  }

  async updateCampaign(id: string, data: Partial<Campaign>, brandId?: string): Promise<Campaign | undefined> {
    const where = brandId !== undefined
      ? and(eq(campaigns.id, id), eq(campaigns.brandId, brandId))
      : eq(campaigns.id, id);
    const [updated] = await db.update(campaigns).set(data).where(where).returning();
    return updated;
  }

  async deleteCampaign(id: string, brandId?: string): Promise<boolean> {
    const where = brandId !== undefined
      ? and(eq(campaigns.id, id), eq(campaigns.brandId, brandId))
      : eq(campaigns.id, id);
    const deleted = await db.delete(campaigns).where(where).returning();
    return deleted.length > 0;
  }

  async getCampaignStats(brandId: string): Promise<{ totalCampaigns: number; activeCampaigns: number; totalBudget: number; totalSpent: number; totalRevenue: number; averageROI: number }> {
    const allCampaigns = await this.getCampaigns(brandId);
    const totalSpent = allCampaigns.reduce((sum, c) => sum + parseFloat(c.spentAmount || "0"), 0);
    const totalRevenue = allCampaigns.reduce((sum, c) => sum + parseFloat(c.actualRevenue || "0"), 0);
    const averageROI = totalSpent > 0 ? Math.round(((totalRevenue - totalSpent) / totalSpent) * 10000) / 100 : 0;
    return {
      totalCampaigns: allCampaigns.length,
      activeCampaigns: allCampaigns.filter(c => c.status === "active").length,
      totalBudget: allCampaigns.reduce((sum, c) => sum + parseFloat(c.budget || "0"), 0),
      totalSpent: Math.round(totalSpent * 100) / 100,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      averageROI,
    };
  }

  // Brand Kits
  async getBrandKit(userId: string): Promise<BrandKit | undefined> {
    const [kit] = await db.select().from(brandKits).where(eq(brandKits.userId, userId));
    return kit;
  }

  async createBrandKit(kit: InsertBrandKit): Promise<BrandKit> {
    const [newKit] = await db.insert(brandKits).values(kit).returning();
    return newKit;
  }

  async updateBrandKit(id: string, data: Partial<InsertBrandKit>): Promise<BrandKit | undefined> {
    const [updated] = await db.update(brandKits).set(data).where(eq(brandKits.id, id)).returning();
    return updated;
  }

  // Video Carousel Overrides
  async getVideoCarouselOverride(videoId: string): Promise<VideoCarouselOverride | undefined> {
    const [override] = await db.select().from(videoCarouselOverrides).where(eq(videoCarouselOverrides.videoId, videoId));
    return override;
  }

  async createVideoCarouselOverride(override: InsertVideoCarouselOverride): Promise<VideoCarouselOverride> {
    const [newOverride] = await db.insert(videoCarouselOverrides).values(override).returning();
    return newOverride;
  }

  async updateVideoCarouselOverride(videoId: string, data: Partial<InsertVideoCarouselOverride>): Promise<VideoCarouselOverride | undefined> {
    const [updated] = await db.update(videoCarouselOverrides).set(data).where(eq(videoCarouselOverrides.videoId, videoId)).returning();
    return updated;
  }

  // Video Detection Jobs
  async getDetectionJob(id: string): Promise<VideoDetectionJob | undefined> {
    const [job] = await db.select().from(videoDetectionJobs).where(eq(videoDetectionJobs.id, id));
    return job;
  }

  async getDetectionJobByVideoId(videoId: string): Promise<VideoDetectionJob | undefined> {
    // The LATEST scan. Without an order a re-scanned video could return its
    // old completed job, and the upload modal would stop polling at once.
    const [job] = await db.select().from(videoDetectionJobs)
      .where(eq(videoDetectionJobs.videoId, videoId))
      .orderBy(desc(videoDetectionJobs.createdAt))
      .limit(1);
    return job;
  }

  async createDetectionJob(job: InsertVideoDetectionJob): Promise<VideoDetectionJob> {
    const [newJob] = await db.insert(videoDetectionJobs).values(job).returning();
    return newJob;
  }

  async updateDetectionJob(id: string, data: Partial<VideoDetectionJob>): Promise<VideoDetectionJob | undefined> {
    const [updated] = await db.update(videoDetectionJobs).set(data).where(eq(videoDetectionJobs.id, id)).returning();
    return updated;
  }

  // Video Detection Results
  async getDetectionResults(jobId: string): Promise<VideoDetectionResult[]> {
    return db.select().from(videoDetectionResults).where(eq(videoDetectionResults.jobId, jobId));
  }

  async getDetectionResultsByVideo(videoId: string): Promise<VideoDetectionResult[]> {
    return db.select().from(videoDetectionResults).where(eq(videoDetectionResults.videoId, videoId));
  }

  async createDetectionResult(result: InsertVideoDetectionResult): Promise<VideoDetectionResult> {
    const [newResult] = await db.insert(videoDetectionResults).values(result).returning();
    return newResult;
  }

  async getDetectionResult(id: string): Promise<VideoDetectionResult | undefined> {
    const [row] = await db.select().from(videoDetectionResults).where(eq(videoDetectionResults.id, id));
    return row;
  }

  async reviewDetectionResult(id: string, review: DetectionReview): Promise<VideoDetectionResult | undefined> {
    const [row] = await db
      .update(videoDetectionResults)
      .set({
        reviewStatus: review.status,
        reviewedAt: new Date(),
        reviewedBy: review.reviewedBy,
        ...(review.startTime !== undefined ? { startTime: review.startTime } : {}),
        ...(review.endTime !== undefined ? { endTime: review.endTime } : {}),
      })
      .where(eq(videoDetectionResults.id, id))
      .returning();
    return row;
  }

  async claimDetectionImport(id: string): Promise<boolean> {
    const rows = await db
      .update(videoDetectionResults)
      .set({ importedAt: new Date() })
      .where(and(
        eq(videoDetectionResults.id, id),
        eq(videoDetectionResults.reviewStatus, "accepted"),
        isNull(videoDetectionResults.importedAt),
      ))
      .returning({ id: videoDetectionResults.id });
    return rows.length === 1;
  }

  async releaseDetectionImport(id: string): Promise<void> {
    await db.update(videoDetectionResults).set({ importedAt: null }).where(eq(videoDetectionResults.id, id));
  }

  // Video Product Overlays
  async getVideoProductOverlays(videoId: string): Promise<VideoProductOverlay[]> {
    return db.select().from(videoProductOverlays).where(eq(videoProductOverlays.videoId, videoId)).orderBy(videoProductOverlays.id);
  }
  async createVideoProductOverlay(overlay: InsertVideoProductOverlay): Promise<VideoProductOverlay> {
    const [created] = await db.insert(videoProductOverlays).values(overlay).returning();
    return created;
  }
  async updateVideoProductOverlay(id: number, data: Partial<InsertVideoProductOverlay>): Promise<VideoProductOverlay | undefined> {
    const [updated] = await db.update(videoProductOverlays).set(data).where(eq(videoProductOverlays.id, id)).returning();
    return updated;
  }
  async deleteVideoProductOverlay(id: number): Promise<void> {
    await db.delete(videoProductOverlays).where(eq(videoProductOverlays.id, id));
  }

  // Creator Invitations
  async getCreatorInvitations(brandId: string): Promise<CreatorInvitation[]> {
    return db.select().from(creatorInvitations).where(eq(creatorInvitations.brandId, brandId)).orderBy(desc(creatorInvitations.invitedAt));
  }

  async createCreatorInvitation(invitation: InsertCreatorInvitation): Promise<CreatorInvitation> {
    const [newInvitation] = await db.insert(creatorInvitations).values(invitation).returning();
    return newInvitation;
  }

  async createCreatorInvitationsBulk(invitations: InsertCreatorInvitation[]): Promise<CreatorInvitation[]> {
    if (invitations.length === 0) return [];
    return db.insert(creatorInvitations).values(invitations).returning();
  }

  async getCreatorInvitation(id: string): Promise<CreatorInvitation | undefined> {
    const [invitation] = await db.select().from(creatorInvitations).where(eq(creatorInvitations.id, id));
    return invitation;
  }

  async updateCreatorInvitationStatus(id: string, status: string, brandId?: string): Promise<CreatorInvitation | undefined> {
    const where = brandId !== undefined
      ? and(eq(creatorInvitations.id, id), eq(creatorInvitations.brandId, brandId))
      : eq(creatorInvitations.id, id);
    const [updated] = await db.update(creatorInvitations).set({ status: status as "pending" | "sent" | "accepted" | "declined" }).where(where).returning();
    return updated;
  }

  // Affiliate Invitations
  async getAffiliateInvitations(inviterId: string): Promise<AffiliateInvitation[]> {
    return db.select().from(affiliateInvitations).where(eq(affiliateInvitations.inviterId, inviterId)).orderBy(desc(affiliateInvitations.createdAt));
  }

  async getAffiliateInvitationByToken(token: string): Promise<AffiliateInvitation | undefined> {
    const [invitation] = await db.select().from(affiliateInvitations).where(eq(affiliateInvitations.inviteToken, token));
    return invitation;
  }

  async createAffiliateInvitation(invitation: InsertAffiliateInvitation): Promise<AffiliateInvitation> {
    const [newInvitation] = await db.insert(affiliateInvitations).values(invitation).returning();
    return newInvitation;
  }

  async createAffiliateInvitationsBulk(invitations: InsertAffiliateInvitation[]): Promise<AffiliateInvitation[]> {
    if (invitations.length === 0) return [];
    return db.insert(affiliateInvitations).values(invitations).returning();
  }

  async updateAffiliateInvitationStatus(id: string, status: string, acceptedByUserId?: string): Promise<AffiliateInvitation | undefined> {
    const updateData: Partial<AffiliateInvitation> = { status: status as "pending" | "sent" | "accepted" | "declined" };
    if (acceptedByUserId) updateData.acceptedByUserId = acceptedByUserId;
    const [updated] = await db.update(affiliateInvitations).set(updateData).where(eq(affiliateInvitations.id, id)).returning();
    return updated;
  }

  // Campaign Affiliates
  async getCampaignAffiliates(videoId: string): Promise<CampaignAffiliate[]> {
    return db.select().from(campaignAffiliates).where(eq(campaignAffiliates.videoId, videoId));
  }

  async getCampaignAffiliatesByUser(affiliateId: string): Promise<CampaignAffiliate[]> {
    return db.select().from(campaignAffiliates).where(eq(campaignAffiliates.affiliateId, affiliateId));
  }

  async createCampaignAffiliate(assignment: InsertCampaignAffiliate): Promise<CampaignAffiliate> {
    const [newAssignment] = await db.insert(campaignAffiliates).values(assignment).returning();
    return newAssignment;
  }

  async updateCampaignAffiliateStats(id: string, stats: Partial<CampaignAffiliate>): Promise<CampaignAffiliate | undefined> {
    const [updated] = await db.update(campaignAffiliates).set(stats).where(eq(campaignAffiliates.id, id)).returning();
    return updated;
  }

  // Publishers who reposted videos, aggregated per publisher. `creatorId` scopes the
  // result to publishers reposting THAT creator's videos — without it a creator would
  // see every publisher on the platform (name + email included). Only an admin may
  // omit the scope.
  async getAffiliatePublishersAnalytics(creatorId?: string): Promise<{
    id: string;
    affiliateId: string;
    affiliateName: string;
    affiliateEmail: string;
    totalClicks: number;
    totalConversions: number;
    totalRevenue: string;
    totalEarnings: string;
    campaignCount: number;
  }[]> {
    const results = await db
      .select({
        affiliateId: campaignAffiliates.affiliateId,
        totalClicks: sql<number>`COALESCE(SUM(${campaignAffiliates.totalClicks}), 0)::int`,
        totalConversions: sql<number>`COALESCE(SUM(${campaignAffiliates.totalConversions}), 0)::int`,
        totalRevenue: sql<string>`COALESCE(SUM(${campaignAffiliates.totalRevenue}), 0)::text`,
        totalEarnings: sql<string>`COALESCE(SUM(${campaignAffiliates.totalEarnings}), 0)::text`,
        campaignCount: sql<number>`COUNT(*)::int`,
        affiliateName: users.displayName,
        affiliateEmail: users.email,
      })
      .from(campaignAffiliates)
      .leftJoin(users, eq(campaignAffiliates.affiliateId, users.id))
      .innerJoin(videos, eq(campaignAffiliates.videoId, videos.id))
      .where(creatorId ? eq(videos.creatorId, creatorId) : undefined)
      .groupBy(campaignAffiliates.affiliateId, users.displayName, users.email);

    return results.map(r => ({
      id: r.affiliateId,
      affiliateId: r.affiliateId,
      affiliateName: r.affiliateName || "Unknown",
      affiliateEmail: r.affiliateEmail || "",
      totalClicks: r.totalClicks,
      totalConversions: r.totalConversions,
      totalRevenue: r.totalRevenue,
      totalEarnings: r.totalEarnings,
      campaignCount: r.campaignCount,
    }));
  }

  // Global Video Library
  async getGlobalVideoListings(category?: string): Promise<GlobalVideoLibrary[]> {
    if (category) {
      return db.select().from(globalVideoLibrary).where(eq(globalVideoLibrary.category, category));
    }
    return db.select().from(globalVideoLibrary);
  }

  async getGlobalVideoListing(id: string): Promise<GlobalVideoLibrary | undefined> {
    const [listing] = await db.select().from(globalVideoLibrary).where(eq(globalVideoLibrary.id, id));
    return listing;
  }

  async getGlobalVideoListingByVideo(videoId: string): Promise<GlobalVideoLibrary | undefined> {
    const [listing] = await db.select().from(globalVideoLibrary).where(eq(globalVideoLibrary.videoId, videoId));
    return listing;
  }

  async hasPaidPublishingFee(userId: string): Promise<boolean> {
    const [listing] = await db.select({ id: globalVideoLibrary.id }).from(globalVideoLibrary)
      .where(and(eq(globalVideoLibrary.creatorId, userId), eq(globalVideoLibrary.publishStatus, "published")))
      .limit(1);
    if (listing) return true;
    const [playlist] = await db.select({ id: playlists.id }).from(playlists)
      .where(and(eq(playlists.userId, userId), eq(playlists.status, "published")))
      .limit(1);
    return !!playlist;
  }

  async createGlobalVideoListing(listing: InsertGlobalVideoLibrary): Promise<GlobalVideoLibrary> {
    const [newListing] = await db.insert(globalVideoLibrary).values(listing).returning();
    return newListing;
  }

  async updateGlobalVideoListing(id: string, data: Partial<GlobalVideoLibrary>): Promise<GlobalVideoLibrary | undefined> {
    const [updated] = await db.update(globalVideoLibrary).set(data).where(eq(globalVideoLibrary.id, id)).returning();
    return updated;
  }

  // Video License Purchases
  async getVideoLicensePurchases(affiliateId: string): Promise<VideoLicensePurchase[]> {
    return db.select().from(videoLicensePurchases).where(eq(videoLicensePurchases.affiliateId, affiliateId));
  }

  async getVideoLicensePurchase(id: string): Promise<VideoLicensePurchase | undefined> {
    const [purchase] = await db.select().from(videoLicensePurchases).where(eq(videoLicensePurchases.id, id));
    return purchase;
  }

  async createVideoLicensePurchase(purchase: InsertVideoLicensePurchase): Promise<VideoLicensePurchase> {
    const [newPurchase] = await db.insert(videoLicensePurchases).values(purchase).returning();
    return newPurchase;
  }

  async updateVideoLicensePurchaseStatus(id: string, status: string, paymentIntentId?: string): Promise<VideoLicensePurchase | undefined> {
    const updateData: Partial<VideoLicensePurchase> = { status: status as "pending" | "paid" | "failed" | "refunded" };
    if (paymentIntentId) updateData.stripePaymentIntentId = paymentIntentId;
    if (status === "paid") updateData.purchasedAt = new Date();
    const [updated] = await db.update(videoLicensePurchases).set(updateData).where(eq(videoLicensePurchases.id, id)).returning();
    return updated;
  }

  // Video Publish Records
  async getVideoPublishRecord(videoId: string): Promise<VideoPublishRecord | undefined> {
    const [record] = await db.select().from(videoPublishRecords).where(eq(videoPublishRecords.videoId, videoId));
    return record;
  }

  async createVideoPublishRecord(record: InsertVideoPublishRecord): Promise<VideoPublishRecord> {
    const [newRecord] = await db.insert(videoPublishRecords).values(record).returning();
    return newRecord;
  }

  async updateVideoPublishRecord(id: string, data: Partial<VideoPublishRecord>): Promise<VideoPublishRecord | undefined> {
    const [updated] = await db.update(videoPublishRecords).set(data).where(eq(videoPublishRecords.id, id)).returning();
    return updated;
  }

  // Subscriber Intakes
  async createSubscriberIntake(intake: InsertSubscriberIntake): Promise<SubscriberIntake> {
    const [newIntake] = await db.insert(subscriberIntakes).values(intake).returning();
    return newIntake;
  }

  async getSubscriberIntakes(): Promise<SubscriberIntake[]> {
    return db.select().from(subscriberIntakes).orderBy(desc(subscriberIntakes.createdAt));
  }

  async getSubscriberIntakeByEmail(email: string): Promise<SubscriberIntake | undefined> {
    const [intake] = await db.select().from(subscriberIntakes).where(eq(subscriberIntakes.email, email));
    return intake;
  }

  // User Profiles
  async getUserProfile(userId: string): Promise<UserProfile | undefined> {
    const [profile] = await db.select().from(userProfiles).where(eq(userProfiles.userId, userId));
    return profile;
  }

  async createUserProfile(profile: InsertUserProfile): Promise<UserProfile> {
    const [newProfile] = await db.insert(userProfiles).values(profile).returning();
    return newProfile;
  }

  async updateUserProfile(userId: string, data: Partial<InsertUserProfile>): Promise<UserProfile | undefined> {
    const existing = await this.getUserProfile(userId);
    if (existing) {
      const [updated] = await db.update(userProfiles).set({ ...data, updatedAt: new Date() }).where(eq(userProfiles.userId, userId)).returning();
      return updated;
    } else {
      return this.createUserProfile({ userId, ...data });
    }
  }

  // Creator Rewards
  async getCreatorRewards(creatorId: string): Promise<CreatorReward[]> {
    return db.select().from(creatorRewards).where(eq(creatorRewards.creatorId, creatorId)).orderBy(desc(creatorRewards.earnedAt));
  }

  async getCreatorRewardsSummary(creatorId: string): Promise<{ totalCredits: number; availableCredits: number; redeemedCredits: number; euroValue: number }> {
    const rewards = await this.getCreatorRewards(creatorId);
    const totalCredits = rewards.reduce((sum, r) => sum + (r.creditsAmount || 0), 0);
    const redeemedCredits = rewards.filter(r => r.status === "redeemed").reduce((sum, r) => sum + (r.creditsAmount || 0), 0);
    const availableCredits = rewards.filter(r => r.status === "credited").reduce((sum, r) => sum + (r.creditsAmount || 0), 0);
    const euroValue = availableCredits; // 1 credit = 1 unit of the platform currency ($1)
    return { totalCredits, availableCredits, redeemedCredits, euroValue };
  }

  // createCreatorReward / redeemCreatorReward intentionally REMOVED — see IStorage.
  // creator_rewards now has NO write path anywhere in the application.

  // ── Token wallet ──────────────────────────────────────────────────────────
  // Primitives only. Every decision about who may spend what lives in
  // server/wallet.ts. TOKENS ARE NEVER CASHABLE — see the module doc there.

  async runWalletTransaction<T>(fn: (tx: WalletTx) => Promise<T>): Promise<T> {
    // node-postgres driver (server/db.ts) → this is a real BEGIN/COMMIT, and a
    // throw inside `fn` rolls the whole thing back.
    return db.transaction(async (trx) => {
      const tx: WalletTx = {
        async lockUser(userId: string) {
          // Transaction-scoped ADVISORY lock, released at COMMIT/ROLLBACK.
          //
          // Why not `SELECT ... FOR UPDATE`: Postgres refuses to combine FOR UPDATE
          // with an aggregate, so the balance SUM cannot take the lock itself; and
          // locking the user's EXISTING rows is unsound at READ COMMITTED because
          // the lock does not cover rows a concurrent transaction INSERTS — which
          // is exactly the double-spend case. A hash collision between two unrelated
          // users only over-serializes; it can never under-serialize.
          await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);
        },
        async sumBalance(userId: string) {
          const [row] = await trx
            .select({ balance: sql<number>`COALESCE(SUM(${tokenLedger.deltaTokens}), 0)::int` })
            .from(tokenLedger)
            .where(eq(tokenLedger.userId, userId));
          return row?.balance ?? 0;
        },
        async listRows(userId: string) {
          // OLDEST FIRST, total order — the FIFO grant-value walk in
          // server/wallet.ts prices a spend off this sequence, so two histories
          // that differ only in tie-break order must not price differently.
          return trx
            .select({
              deltaTokens: tokenLedger.deltaTokens,
              usdValueCents: tokenLedger.usdValueCents,
            })
            .from(tokenLedger)
            .where(eq(tokenLedger.userId, userId))
            .orderBy(asc(tokenLedger.createdAt), asc(tokenLedger.id));
        },
        async insertEntry(entry: NewLedgerEntry) {
          const [row] = await trx.insert(tokenLedger).values({
            userId: entry.userId,
            deltaTokens: entry.deltaTokens,
            reason: entry.reason,
            usdValueCents: entry.usdValueCents,
            sourceBrandId: entry.sourceBrandId ?? null,
            sourceSubscriptionUserId: entry.sourceSubscriptionUserId ?? null,
            stripeSubscriptionId: entry.stripeSubscriptionId ?? null,
            attributionMethod: entry.attributionMethod ?? null,
            attributedVideoId: entry.attributedVideoId ?? null,
            brandReferralId: entry.brandReferralId ?? null,
            spendRefType: entry.spendRefType ?? null,
            spendRefId: entry.spendRefId ?? null,
            stripeBalanceTxnId: entry.stripeBalanceTxnId ?? null,
            description: entry.description ?? null,
            adminNote: entry.adminNote ?? null,
          }).returning();
          return row;
        },
      };
      return fn(tx);
    });
  }

  async getTokenLedger(userId: string): Promise<TokenLedgerEntry[]> {
    // Oldest first — summarizeLedger()'s FIFO valuation depends on it.
    return db.select().from(tokenLedger)
      .where(eq(tokenLedger.userId, userId))
      .orderBy(asc(tokenLedger.createdAt), asc(tokenLedger.id));
  }

  async getTokenBalance(userId: string): Promise<number> {
    const [row] = await db
      .select({ balance: sql<number>`COALESCE(SUM(${tokenLedger.deltaTokens}), 0)::int` })
      .from(tokenLedger)
      .where(eq(tokenLedger.userId, userId));
    return row?.balance ?? 0;
  }

  async getTokenLedgerEntryBySpendRef(spendRefType: string, spendRefId: string): Promise<TokenLedgerEntry | undefined> {
    const [row] = await db.select().from(tokenLedger).where(
      and(eq(tokenLedger.spendRefType, spendRefType), eq(tokenLedger.spendRefId, spendRefId))
    );
    return row;
  }

  async attachStripeBalanceTxn(entryId: string, stripeBalanceTxnId: string): Promise<TokenLedgerEntry | undefined> {
    // The `IS NULL` predicate is what makes this safe to retry and impossible to
    // use for rewriting an already-settled row. delta_tokens is untouched.
    const [updated] = await db.update(tokenLedger)
      .set({ stripeBalanceTxnId })
      .where(and(eq(tokenLedger.id, entryId), isNull(tokenLedger.stripeBalanceTxnId)))
      .returning();
    return updated;
  }

  /** Deliberately UNFILTERED by isActive — see IStorage. */
  async getBrandsByOwnerId(ownerId: string): Promise<Brand[]> {
    return db.select().from(brands).where(eq(brands.ownerId, ownerId));
  }

  async getEarliestTaggingCreatorForBrand(
    brandId: string,
  ): Promise<{ creatorId: string; videoId: string; taggedAt: Date | null } | undefined> {
    // videos.created_at is NULLABLE (defaulted, not notNull), hence NULLS LAST;
    // videos.id ASC makes the ordering TOTAL, so the winner is deterministic.
    // Needs migrations/0010's video_brands(brand_id) index — this is the reverse
    // of the only direction video_brands is queried elsewhere.
    const [row] = await db
      .select({ creatorId: videos.creatorId, videoId: videos.id, taggedAt: videos.createdAt })
      .from(videoBrands)
      .innerJoin(videos, eq(videos.id, videoBrands.videoId))
      .where(eq(videoBrands.brandId, brandId))
      .orderBy(sql`${videos.createdAt} ASC NULLS LAST`, asc(videos.id))
      .limit(1);
    return row ? { creatorId: row.creatorId, videoId: row.videoId, taggedAt: row.taggedAt ?? null } : undefined;
  }

  // Embed Deployments
  async getEmbedDeployment(affiliateId: string, videoId: string, referrerDomain: string, utmCode: string): Promise<EmbedDeployment | undefined> {
    const [deploy] = await db.select().from(embedDeployments)
      .where(sql`${embedDeployments.affiliateId} = ${affiliateId} AND ${embedDeployments.videoId} = ${videoId} AND ${embedDeployments.referrerDomain} = ${referrerDomain} AND ${embedDeployments.utmCode} = ${utmCode}`);
    return deploy;
  }

  async getEmbedDeploymentsByAffiliate(affiliateId: string): Promise<EmbedDeployment[]> {
    return db.select().from(embedDeployments).where(eq(embedDeployments.affiliateId, affiliateId));
  }

  async createEmbedDeployment(deployment: InsertEmbedDeployment): Promise<EmbedDeployment> {
    const [newDeploy] = await db.insert(embedDeployments).values(deployment).returning();
    return newDeploy;
  }

  async incrementEmbedDeploymentLoads(id: string): Promise<EmbedDeployment | undefined> {
    const [updated] = await db.update(embedDeployments).set({
      totalLoads: sql`COALESCE(${embedDeployments.totalLoads}, 0) + 1`,
      lastSeenAt: new Date(),
    }).where(eq(embedDeployments.id, id)).returning();
    return updated;
  }

  // Commission Transactions
  async getCommissionTransactions(affiliateId: string): Promise<CommissionTransaction[]> {
    return db.select().from(commissionTransactions).where(eq(commissionTransactions.affiliateId, affiliateId)).orderBy(desc(commissionTransactions.createdAt));
  }

  async getCommissionTransactionsByVideo(videoId: string): Promise<CommissionTransaction[]> {
    return db.select().from(commissionTransactions).where(eq(commissionTransactions.videoId, videoId)).orderBy(desc(commissionTransactions.createdAt));
  }

  async createCommissionTransaction(transaction: InsertCommissionTransaction): Promise<CommissionTransaction> {
    const [newTx] = await db.insert(commissionTransactions).values(transaction).returning();
    return newTx;
  }

  async updateCommissionTransactionStatus(id: string, status: string): Promise<CommissionTransaction | undefined> {
    const [updated] = await db.update(commissionTransactions).set({ status: status as "pending" | "approved" | "paid" | "rejected" | "reversed" }).where(eq(commissionTransactions.id, id)).returning();
    return updated;
  }

  async getCommissionsByStatus(status: string): Promise<CommissionTransaction[]> {
    return db.select().from(commissionTransactions)
      .where(eq(commissionTransactions.status, status as "pending" | "approved" | "paid" | "rejected" | "reversed"));
  }

  // ── Platform fee accruals ──────────────────────────────────────────────────

  async createPlatformFeeAccrual(row: AccrualRow): Promise<{ id: string }> {
    // Lets a duplicate raise 23505 rather than swallowing it here: recordFeeAccrual
    // treats that as the idempotent no-op, and hiding it would make a real
    // constraint problem look like a successful write.
    const [created] = await db.insert(platformFeeAccruals).values({
      storeConnectionId: row.storeConnectionId,
      brandUserId: row.brandUserId,
      externalOrderId: row.externalOrderId,
      videoId: row.videoId,
      currency: row.currency,
      saleCents: row.saleCents,
      marketplaceFeeCents: row.marketplaceFeeCents,
      creatorCents: row.creatorCents,
      publisherCents: row.publisherCents,
      platformCents: row.platformCents,
      marketplaceFeePct: row.marketplaceFeePct,
      attributionState: row.attributionState,
      occurredAt: row.occurredAt,
      // 'paid' for an in-video sale: Stripe already withheld the fee, so the
      // invoice run (which claims only 'accrued') must never see this row.
      status: row.status,
    }).returning({ id: platformFeeAccruals.id });
    return { id: created.id };
  }

  async voidPlatformFeeAccrual(storeConnectionId: string, externalOrderId: string) {
    const [existing] = await db.select().from(platformFeeAccruals).where(and(
      eq(platformFeeAccruals.storeConnectionId, storeConnectionId),
      eq(platformFeeAccruals.externalOrderId, externalOrderId),
    )).limit(1);

    if (!existing) return { voided: false, alreadyVoided: false, wasInvoiced: false };
    if (existing.status === "void") return { voided: false, alreadyVoided: true, wasInvoiced: false };

    // An already-invoiced fee still gets voided — but the caller is told, because
    // that brand has been billed for a sale that was refunded and is owed a credit.
    const wasInvoiced = existing.status === "invoiced" || existing.status === "paid";

    await db.update(platformFeeAccruals)
      .set({ status: "void", voidedAt: new Date() })
      .where(eq(platformFeeAccruals.id, existing.id));

    return { voided: true, alreadyVoided: false, wasInvoiced };
  }

  async getFeeAccrualSummary(opts: { brandUserId?: string; from?: Date; to?: Date } = {}): Promise<FeeAccrualSummaryRow[]> {
    const conds = [
      // Voided rows are refunds — never invoice them.
      sql`${platformFeeAccruals.status} <> 'void'`,
    ];
    if (opts.brandUserId) conds.push(eq(platformFeeAccruals.brandUserId, opts.brandUserId));
    if (opts.from) conds.push(gte(platformFeeAccruals.occurredAt, opts.from));
    if (opts.to) conds.push(lt(platformFeeAccruals.occurredAt, opts.to));

    const rows = await db
      .select({
        brandUserId: platformFeeAccruals.brandUserId,
        brandName: users.displayName,
        brandEmail: users.email,
        currency: platformFeeAccruals.currency,
        orders: sql<number>`count(*)::int`,
        attributedOrders: sql<number>`count(*) filter (where ${platformFeeAccruals.attributionState} = 'attributed')::int`,
        grossSalesCents: sql<number>`coalesce(sum(${platformFeeAccruals.saleCents}), 0)::int`,
        marketplaceFeeCents: sql<number>`coalesce(sum(${platformFeeAccruals.marketplaceFeeCents}), 0)::int`,
        platformCents: sql<number>`coalesce(sum(${platformFeeAccruals.platformCents}), 0)::int`,
      })
      .from(platformFeeAccruals)
      .leftJoin(users, eq(users.id, platformFeeAccruals.brandUserId))
      // Grouped by currency as well as brand: summing cents across currencies
      // would produce a meaningless number.
      .groupBy(platformFeeAccruals.brandUserId, users.displayName, users.email, platformFeeAccruals.currency)
      .where(and(...conds));

    return rows as FeeAccrualSummaryRow[];
  }

  async listFeeAccruals(opts: { brandUserId?: string; status?: string; limit?: number } = {}): Promise<PlatformFeeAccrual[]> {
    const conds = [];
    if (opts.brandUserId) conds.push(eq(platformFeeAccruals.brandUserId, opts.brandUserId));
    if (opts.status) conds.push(sql`${platformFeeAccruals.status} = ${opts.status}`);
    const q = db.select().from(platformFeeAccruals)
      .orderBy(desc(platformFeeAccruals.occurredAt))
      .limit(Math.min(opts.limit ?? 200, 1000));
    return conds.length ? q.where(and(...conds)) : q;
  }

  // ── Fee invoicing ──────────────────────────────────────────────────────────

  /**
   * Claim a brand's unbilled accruals into a new invoice, atomically.
   *
   * ONE TRANSACTION, UNDER AN ADVISORY LOCK. If the select and the claim are not
   * atomic, two admins pressing the button at the same moment both see the same
   * unbilled rows and the brand is invoiced twice. The lock is keyed on the
   * brand, matching the wallet's pattern — a hash collision between two brands
   * only over-serialises, it can never under-serialise.
   */
  async claimAccrualsForInvoice(args: {
    brandUserId: string; currency: string; periodStart: Date; periodEnd: Date;
  }): Promise<InvoiceClaim | null> {
    return db.transaction(async (trx) => {
      await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${args.brandUserId}, 0))`);

      const rows = await trx.select({
        id: platformFeeAccruals.id,
        marketplaceFeeCents: platformFeeAccruals.marketplaceFeeCents,
        currency: platformFeeAccruals.currency,
        externalOrderId: platformFeeAccruals.externalOrderId,
        saleCents: platformFeeAccruals.saleCents,
      }).from(platformFeeAccruals).where(and(
        eq(platformFeeAccruals.brandUserId, args.brandUserId),
        eq(platformFeeAccruals.currency, args.currency.toLowerCase()),
        // 'accrued' only: never re-bill something already invoiced, and never
        // bill a voided (refunded) row.
        sql`${platformFeeAccruals.status} = 'accrued'`,
        // Zero-fee rows are the unattributed orders. They are recorded for
        // visibility and must never appear on a bill.
        sql`${platformFeeAccruals.marketplaceFeeCents} > 0`,
        gte(platformFeeAccruals.occurredAt, args.periodStart),
        lt(platformFeeAccruals.occurredAt, args.periodEnd),
      ));

      if (rows.length === 0) return null;

      const subtotalCents = rows.reduce((s, r) => s + r.marketplaceFeeCents, 0);

      const [invoice] = await trx.insert(feeInvoices).values({
        brandUserId: args.brandUserId,
        currency: args.currency.toLowerCase(),
        periodStart: args.periodStart,
        periodEnd: args.periodEnd,
        subtotalCents,
        lineCount: rows.length,
        status: "pending",
      }).returning();

      await trx.update(platformFeeAccruals)
        .set({ status: "invoiced", invoicedAt: new Date(), feeInvoiceId: invoice.id })
        .where(inArray(platformFeeAccruals.id, rows.map((r) => r.id)));

      return {
        invoice: {
          id: invoice.id,
          brandUserId: invoice.brandUserId,
          currency: invoice.currency,
          subtotalCents: invoice.subtotalCents,
          lineCount: invoice.lineCount,
          status: "pending" as const,
          stripeInvoiceId: null,
          hostedInvoiceUrl: null,
          finalized: false,
        },
        accruals: rows,
      };
    });
  }

  /**
   * Undo a claim: the accruals go back to 'accrued' so a later run bills them.
   * Without this an aborted run strands a receivable permanently.
   */
  async releaseInvoiceClaim(feeInvoiceId: string, reason: string, status: "failed" | "void"): Promise<void> {
    await db.transaction(async (trx) => {
      await trx.update(platformFeeAccruals)
        .set({ status: "accrued", invoicedAt: null, feeInvoiceId: null })
        .where(eq(platformFeeAccruals.feeInvoiceId, feeInvoiceId));
      await trx.update(feeInvoices)
        .set({ status, error: reason.slice(0, 500), updatedAt: new Date() })
        .where(eq(feeInvoices.id, feeInvoiceId));
    });
  }

  async markInvoiceCreated(feeInvoiceId: string, stripeInvoiceId: string, hostedInvoiceUrl: string | null): Promise<void> {
    await db.transaction(async (trx) => {
      await trx.update(feeInvoices)
        .set({ status: "created", stripeInvoiceId, hostedInvoiceUrl, updatedAt: new Date() })
        .where(eq(feeInvoices.id, feeInvoiceId));
      // Denormalised onto the accrual rows so reconciling a single order back to
      // its invoice does not need a join.
      await trx.update(platformFeeAccruals)
        .set({ stripeInvoiceId })
        .where(eq(platformFeeAccruals.feeInvoiceId, feeInvoiceId));
    });
  }

  async markInvoiceFinalized(feeInvoiceId: string, hostedInvoiceUrl: string | null): Promise<void> {
    await db.update(feeInvoices)
      .set({ finalized: true, hostedInvoiceUrl, updatedAt: new Date() })
      .where(eq(feeInvoices.id, feeInvoiceId));
  }

  async getFeeInvoice(feeInvoiceId: string): Promise<FeeInvoiceRecord | null> {
    const [row] = await db.select().from(feeInvoices).where(eq(feeInvoices.id, feeInvoiceId)).limit(1);
    return row ? {
      id: row.id, brandUserId: row.brandUserId, currency: row.currency,
      subtotalCents: row.subtotalCents, lineCount: row.lineCount,
      status: row.status as FeeInvoiceRecord["status"],
      stripeInvoiceId: row.stripeInvoiceId, hostedInvoiceUrl: row.hostedInvoiceUrl,
      finalized: row.finalized,
    } : null;
  }

  async listFeeInvoices(brandUserId?: string): Promise<FeeInvoice[]> {
    const q = db.select().from(feeInvoices).orderBy(desc(feeInvoices.createdAt)).limit(200);
    return brandUserId ? q.where(eq(feeInvoices.brandUserId, brandUserId)) : q;
  }

  async getBrandStripeCustomerId(brandUserId: string): Promise<string | null> {
    const [row] = await db.select({ id: users.stripeCustomerId }).from(users)
      .where(eq(users.id, brandUserId)).limit(1);
    return row?.id ?? null;
  }

  /** Every brand with at least one billable accrual in the window. */
  async getBrandsWithBillableAccruals(from: Date, to: Date): Promise<Array<{ brandUserId: string; currency: string }>> {
    const rows = await db.selectDistinct({
      brandUserId: platformFeeAccruals.brandUserId,
      currency: platformFeeAccruals.currency,
    }).from(platformFeeAccruals).where(and(
      sql`${platformFeeAccruals.status} = 'accrued'`,
      sql`${platformFeeAccruals.marketplaceFeeCents} > 0`,
      gte(platformFeeAccruals.occurredAt, from),
      lt(platformFeeAccruals.occurredAt, to),
    ));
    return rows;
  }

  // ── Scheduler ──────────────────────────────────────────────────────────────

  /**
   * Claim one schedule occurrence. Returns null when it is already claimed.
   *
   * The advisory lock serialises the racing instances; the UNIQUE INDEX is what
   * actually decides. Catching 23505 rather than reading first is deliberate —
   * a read-then-write here is the classic lost update, and losing it means
   * paying every publisher twice.
   */
  async claimRun(jobName: string, scheduledFor: Date): Promise<{ id: string } | null> {
    try {
      return await db.transaction(async (trx) => {
        await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`sched:${jobName}`}, 0))`);
        const [row] = await trx.insert(scheduledJobRuns)
          .values({ jobName, scheduledFor, status: "running" })
          .returning({ id: scheduledJobRuns.id });
        return { id: row.id };
      });
    } catch (err: any) {
      const code = err?.code ?? err?.cause?.code;
      if (code === "23505") return null; // another instance got there first
      throw err;
    }
  }

  async completeRun(runId: string, result: { status: "success" | "failed" | "skipped"; items: number; detail: string }): Promise<void> {
    await db.update(scheduledJobRuns).set({
      status: result.status,
      items: result.items,
      detail: result.detail.slice(0, 4000),
      finishedAt: new Date(),
    }).where(eq(scheduledJobRuns.id, runId));
  }

  async lastRunOccurrence(jobName: string): Promise<Date | null> {
    const [row] = await db.select({ scheduledFor: scheduledJobRuns.scheduledFor })
      .from(scheduledJobRuns)
      .where(eq(scheduledJobRuns.jobName, jobName))
      .orderBy(desc(scheduledJobRuns.scheduledFor))
      .limit(1);
    return row?.scheduledFor ?? null;
  }

  async listScheduledRuns(limit = 50): Promise<ScheduledJobRun[]> {
    return db.select().from(scheduledJobRuns)
      .orderBy(desc(scheduledJobRuns.startedAt)).limit(Math.min(limit, 200));
  }

  async createVideoOrder(row: any): Promise<{ id: string }> {
    const [created] = await db.insert(videoOrders).values(row).returning({ id: videoOrders.id });
    return { id: created.id };
  }

  /**
   * Mark an order paid, ONCE. Returns null if it was already paid.
   *
   * The `status = 'pending'` predicate is the idempotency guard: Stripe retries
   * webhooks, and a second delivery must not re-record commissions or re-write
   * the fee. Whoever flips the row wins; everyone else gets null and stops.
   */
  async markVideoOrderPaid(sessionId: string, paymentIntentId: string | null): Promise<VideoOrder | null> {
    const [updated] = await db.update(videoOrders)
      .set({ status: "paid", paidAt: new Date(), ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}) })
      .where(and(
        eq(videoOrders.stripeCheckoutSessionId, sessionId),
        sql`${videoOrders.status} = 'pending'`,
      ))
      .returning();
    return updated ?? null;
  }

  async getVideoOrderBySession(sessionId: string): Promise<VideoOrder | null> {
    const [row] = await db.select().from(videoOrders)
      .where(eq(videoOrders.stripeCheckoutSessionId, sessionId)).limit(1);
    return row ?? null;
  }

  // ── Vouchers ───────────────────────────────────────────────────────────────

  async createVoucher(v: any): Promise<Voucher> {
    const [row] = await db.insert(vouchers).values({
      code: v.code.toUpperCase(),
      label: v.label,
      grantType: v.grantType,
      brandUserId: v.brandUserId,
      roleRestriction: v.roleRestriction,
      maxRedemptions: v.maxRedemptions,
      expiresAt: v.expiresAt,
      createdBy: v.createdBy,
      batchId: v.batchId ?? null,
      assignedTo: v.assignedTo ?? null,
      activeFrom: v.activeFrom ?? null,
      freeDays: v.freeDays ?? null,
      // Listed field by field, so a new column is silently dropped unless it
      // is added here: creatorPasses, and partner (which invitation passes set
      // to the inviting brand and which was never being saved).
      creatorPasses: v.creatorPasses ?? null,
      partner: v.partner ?? null,
      referrerUserId: v.referrerUserId ?? null,
      creatorBonusPct: v.creatorBonusPct ?? null,
      creatorBonusMonths: v.creatorBonusMonths ?? null,
    }).returning();
    return row;
  }

  async getVoucherByCode(code: string): Promise<VoucherRecord | null> {
    /**
     * Compare on letters and digits only, BOTH SIDES.
     *
     * Matching used to be `upper(code) = upper(input)`, which stripped case but
     * not punctuation. Codes are minted as MTZ-CSCQ-SGPW-QYDA, so anyone who
     * typed MTZCSCQSGPWQYDA — the obvious thing to do when copying a code off a
     * phone — was told the code was not recognised, which is what a made-up
     * code is told. Migration 0021 adds a unique index on this same expression,
     * so this stays indexed and canonical duplicates stay impossible.
     */
    const canonical = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const [row] = await db.select().from(vouchers)
      .where(sql`regexp_replace(upper(${vouchers.code}), '[^A-Z0-9]', '', 'g') = ${canonical}`)
      .limit(1);
    return row ? {
      id: row.id, code: row.code, grantType: row.grantType as any,
      brandUserId: row.brandUserId, roleRestriction: row.roleRestriction,
      maxRedemptions: row.maxRedemptions,
      // Explicitly mapped, not spread: omitting this here is silent, because an
      // undefined activeFrom reads as "no start date" and the code redeems early.
      activeFrom: row.activeFrom, expiresAt: row.expiresAt, revokedAt: row.revokedAt,
      // Omitting freeDays would silently revert a rolling code to fixed-date
      // behavior — everyone free until 31 Oct instead of 30 days each.
      freeDays: row.freeDays ?? null,
      creatorPasses: row.creatorPasses ?? null,
      creatorBonusPct: row.creatorBonusPct ?? null,
      creatorBonusMonths: row.creatorBonusMonths ?? null,
    } : null;
  }

  async countVoucherRedemptions(voucherId: string): Promise<number> {
    const [row] = await db.select({ n: sql<number>`count(*)::int` })
      .from(voucherRedemptions).where(eq(voucherRedemptions.voucherId, voucherId));
    return row?.n ?? 0;
  }

  async listVouchers(): Promise<Array<Voucher & { redemptionCount: number; redeemedBy: string | null; referrerEmail: string | null }>> {
    // NOTE ON `${vouchers}.id` RATHER THAN `${vouchers.id}`
    // Drizzle renders an interpolated column inside a sql`` template UNQUALIFIED
    // — `${vouchers.id}` becomes bare "id". In a subquery whose own FROM has no
    // other `id` in scope that happens to resolve to the outer table, which is
    // why the count below worked. Add a join and it stops: `users u` and the
    // redemptions row each bring an `id`, and Postgres refuses the whole query
    // with `column reference "id" is ambiguous`. Interpolating the TABLE and
    // writing `.id` by hand yields "vouchers".id, which is unambiguous
    // everywhere. Both subqueries do it, so the next join added here is safe.
    const rows = await db.select({
      v: vouchers,
      redemptionCount: sql<number>`(
        select count(*) from ${voucherRedemptions} vr
        where vr.voucher_id = ${vouchers}.id)::int`,
      // Who actually used it. For a single-use code this is THE answer to
      // "which of the eighty has been taken, and by whom" — the question a
      // partner distributing them will ask first.
      redeemedBy: sql<string | null>`(
        select u.email from ${voucherRedemptions} vr
        join ${users} u on u.id = vr.user_id
        where vr.voucher_id = ${vouchers}.id
        order by vr.redeemed_at limit 1)`,
      // The partner account credited with this code's sign-ups, by email, so
      // the admin table can show and edit it.
      referrerEmail: sql<string | null>`(
        select u.email from ${users} u where u.id = ${vouchers}.referrer_user_id)`,
    }).from(vouchers).orderBy(desc(vouchers.createdAt)).limit(1000);
    return rows.map(r => ({ ...r.v, redemptionCount: r.redemptionCount, redeemedBy: r.redeemedBy, referrerEmail: r.referrerEmail }));
  }

  /**
   * Set the active/expiry window across a whole batch in one statement.
   *
   * Batch-at-a-time because the unit people think in is "Brooklyn's codes", not
   * one of eighty-one. Selecting by assignedTo as well as batchId because the
   * existing festival codes predate batching and have a null batch_id — without
   * that they could only be dated one at a time.
   *
   * `undefined` leaves a column alone; explicit `null` clears it. Those are
   * different operations and collapsing them would make "remove the expiry"
   * impossible to express.
   */
  async setVoucherWindow(
    target: { batchId?: string; assignedTo?: string },
    window: { activeFrom?: Date | null; expiresAt?: Date | null },
  ): Promise<number> {
    const patch: Record<string, unknown> = {};
    if (window.activeFrom !== undefined) patch.activeFrom = window.activeFrom;
    if (window.expiresAt !== undefined) patch.expiresAt = window.expiresAt;
    if (Object.keys(patch).length === 0) return 0;

    const where = target.batchId
      ? eq(vouchers.batchId, target.batchId)
      : eq(vouchers.assignedTo, target.assignedTo!);

    // Revoked codes are deliberately included: a revoked code stays refused by
    // checkRedeemable regardless, and excluding them would leave the export
    // showing a batch with inconsistent dates.
    const rows = await db.update(vouchers).set(patch).where(where).returning({ id: vouchers.id });
    if (window.expiresAt !== undefined) {
      await this.syncFreeAccessToVoucherExpiry(db, rows.map((r) => r.id));
    }
    return rows.length;
  }

  /**
   * A free-access code with no free_days frees its holder until the code's own
   * expiry, and sign-up COPIES that date onto the account. So moving the expiry
   * later (as with Brooklyn's extra weeks) used to change nothing for anyone who
   * had already signed up. This carries the new date to them: accounts still on
   * that voucher's free window get the code's current expiry.
   */
  private async syncFreeAccessToVoucherExpiry(exec: { execute: typeof db.execute }, voucherIds: string[]): Promise<number> {
    if (voucherIds.length === 0) return 0;
    const res = (await exec.execute(sql`
      UPDATE users u
         SET free_access_until = v.expires_at
        FROM voucher_redemptions r
        JOIN vouchers v ON v.id = r.voucher_id
       WHERE r.user_id = u.id
         AND v.id IN (${sql.join(voucherIds.map((id) => sql`${id}`), sql`, `)})
         AND v.grant_type = 'free_access'
         AND v.free_days IS NULL
         AND u.free_access = true
         AND u.free_access_until IS DISTINCT FROM v.expires_at
    `)) as unknown as { rowCount?: number };
    return res.rowCount ?? 0;
  }

  async bulkVoucherAction(ids: string[], action: VoucherBulkAction): Promise<VoucherBulkResult> {
    const out: VoucherBulkResult = { updated: 0, deleted: 0, revoked: 0, skipped: 0, accountsUpdated: 0 };
    if (ids.length === 0) return out;
    return db.transaction(async (tx) => {
      const usedRows = await tx
        .selectDistinct({ id: voucherRedemptions.voucherId })
        .from(voucherRedemptions)
        .where(inArray(voucherRedemptions.voucherId, ids));
      const used = new Set(usedRows.map((r) => r.id));
      const unused = ids.filter((id) => !used.has(id));

      if (action.kind === "role") {
        const rows = unused.length
          ? await tx.update(vouchers).set({ roleRestriction: action.role }).where(inArray(vouchers.id, unused)).returning({ id: vouchers.id })
          : [];
        out.updated = rows.length;
        out.skipped = ids.length - rows.length;
      } else if (action.kind === "dates") {
        const patch: Record<string, unknown> = {};
        if (action.activeFrom !== undefined) patch.activeFrom = action.activeFrom;
        if (action.expiresAt !== undefined) patch.expiresAt = action.expiresAt;
        const rows = Object.keys(patch).length
          ? await tx.update(vouchers).set(patch).where(inArray(vouchers.id, ids)).returning({ id: vouchers.id })
          : [];
        out.updated = rows.length;
        out.skipped = ids.length - rows.length;
        if (action.expiresAt !== undefined) {
          out.accountsUpdated = await this.syncFreeAccessToVoucherExpiry(tx, rows.map((r) => r.id));
        }
      } else if (action.kind === "passes") {
        const rows = await tx.update(vouchers).set({ creatorPasses: action.passes })
          .where(inArray(vouchers.id, ids)).returning({ id: vouchers.id });
        out.updated = rows.length;
        out.skipped = ids.length - rows.length;
        // Brands already signed up with these codes get the new allowance too.
        const res = (await tx.execute(sql`
          UPDATE brands b
             SET invite_pass_limit = ${action.passes}
            FROM voucher_redemptions r
           WHERE r.user_id = b.owner_id
             AND r.voucher_id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
        `)) as unknown as { rowCount?: number };
        out.accountsUpdated = res.rowCount ?? 0;
      } else {
        // Revoke: everything asked for. Delete: unused codes go; used codes are
        // revoked instead, so the account and its redemption record survive.
        const toRevoke = action.kind === "revoke" ? ids : Array.from(used);
        if (toRevoke.length) {
          const rows = await tx.update(vouchers).set({ revokedAt: new Date() })
            .where(and(inArray(vouchers.id, toRevoke), isNull(vouchers.revokedAt)))
            .returning({ id: vouchers.id });
          out.revoked = rows.length;
        }
        if (action.kind === "delete" && unused.length) {
          const rows = await tx.delete(vouchers).where(inArray(vouchers.id, unused)).returning({ id: vouchers.id });
          out.deleted = rows.length;
        }
        out.skipped = ids.length - out.revoked - out.deleted;
      }
      return out;
    });
  }

  /**
   * Write the partner column back from the organizer's spreadsheet.
   *
   * Matched on the canonical code — the same letters-and-digits comparison
   * redemption uses — because a spreadsheet round-trip is exactly where a code
   * loses its dashes or gains a space.
   */
  async setVoucherPartners(
    entries: Array<{ code: string; partner: string | null }>,
  ): Promise<{ updated: number; unmatched: string[] }> {
    const unmatched: string[] = [];
    let updated = 0;

    for (const { code, partner } of entries) {
      const canonical = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const rows = await db.update(vouchers)
        .set({ partner })
        .where(sql`regexp_replace(upper(${vouchers.code}), '[^A-Z0-9]', '', 'g') = ${canonical}`)
        .returning({ id: vouchers.id });
      if (rows.length === 0) unmatched.push(code);
      else updated += rows.length;
    }
    return { updated, unmatched };
  }

  /** Note who a code was handed to. Free text — see the note in 0020. */
  async setVoucherAssignee(id: string, assignedTo: string | null): Promise<boolean> {
    const [row] = await db.update(vouchers)
      .set({ assignedTo }).where(eq(vouchers.id, id)).returning({ id: vouchers.id });
    return !!row;
  }

  async setVoucherPartner(id: string, partner: string | null): Promise<boolean> {
    const [row] = await db.update(vouchers)
      .set({ partner }).where(eq(vouchers.id, id)).returning({ id: vouchers.id });
    return !!row;
  }

  async setVoucherReferrer(id: string, referrerUserId: string | null): Promise<boolean> {
    const [row] = await db.update(vouchers)
      .set({ referrerUserId }).where(eq(vouchers.id, id)).returning({ id: vouchers.id });
    return !!row;
  }

  async countVouchersInBatch(batchId: string): Promise<number> {
    const [row] = await db.select({ n: sql<number>`count(*)::int` })
      .from(vouchers).where(eq(vouchers.batchId, batchId));
    return row?.n ?? 0;
  }

  // ── Overage ────────────────────────────────────────────────────────────────

  async getPlanAllowances(): Promise<PlanAllowance[]> {
    return db.select().from(planAllowances);
  }

  async upsertPlanAllowance(a: {
    plan: string;
    includedVideos: number | null;
    includedViews: number | null;
    overagePerVideoCents: number | null;
    overagePer1000ViewsCents: number | null;
    billingEnabled: boolean;
  }): Promise<PlanAllowance> {
    const [row] = await db.insert(planAllowances)
      .values({ ...a, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: planAllowances.plan,
        set: {
          includedVideos: a.includedVideos,
          includedViews: a.includedViews,
          overagePerVideoCents: a.overagePerVideoCents,
          overagePer1000ViewsCents: a.overagePer1000ViewsCents,
          billingEnabled: a.billingEnabled,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  }

  async countVideosInPeriod(creatorId: string, from: Date, to: Date): Promise<number> {
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(videos)
      .where(and(eq(videos.creatorId, creatorId), gte(videos.createdAt, from), lt(videos.createdAt, to)));
    return row?.n ?? 0;
  }

  async countBillableViewsInPeriod(creatorId: string, from: Date, to: Date): Promise<number> {
    // viewerHash IS NOT NULL is what makes this the deduplicated billable count
    // — the partial unique index guarantees one such row per viewer/video/day.
    // Runs on analytics_events_creator_period_idx, which exists for exactly
    // this query shape.
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(analyticsEvents)
      .where(and(
        eq(analyticsEvents.creatorId, creatorId),
        eq(analyticsEvents.eventType, "view"),
        sql`${analyticsEvents.viewerHash} is not null`,
        gte(analyticsEvents.createdAt, from),
        lt(analyticsEvents.createdAt, to),
      ));
    return row?.n ?? 0;
  }

  async getSubscriptionsForOverage(): Promise<Array<{ userId: string; plan: string; stripeSubscriptionId: string | null; stripeCustomerId: string | null }>> {
    const rows = await db.select({
      userId: brandSubscriptions.userId,
      plan: brandSubscriptions.plan,
      stripeSubscriptionId: brandSubscriptions.stripeSubscriptionId,
      stripeCustomerId: users.stripeCustomerId,
    }).from(brandSubscriptions)
      .innerJoin(users, eq(users.id, brandSubscriptions.userId))
      .where(eq(brandSubscriptions.status, "active"));
    return rows;
  }

  async getFreeAccountsForOverage(): Promise<Array<{ userId: string; role: string; stripeCustomerId: string | null }>> {
    // NOT EXISTS an active subscription: a subscriber's overage rides their
    // renewal invoice instead, and the (user, period) claim would stop a
    // double-bill anyway — this keeps the populations disjoint at the source.
    const rows = await db.select({
      userId: users.id,
      role: users.role,
      stripeCustomerId: users.stripeCustomerId,
    }).from(users)
      .where(and(
        eq(users.cardOnFile, true),
        eq(users.overageCardRequired, true),
        sql`coalesce(${users.isAdmin}, false) = false`,
        sql`not exists (select 1 from ${brandSubscriptions} bs where bs.user_id = ${users.id} and bs.status = 'active')`,
      ));
    return rows;
  }

  async getRetentionCandidates(): Promise<Array<{
    videoId: string; userId: string; videoUrl: string;
    freeAccessEndedAt: Date | null; embedCount: number; licenseCount: number;
  }>> {
    // The protection counts travel WITH the row rather than as a follow-up
    // query per video: judgeRetention then decides from one object, and there
    // is no code path where the job forgets to ask.
    const rows = await db.select({
      videoId: videos.id,
      userId: users.id,
      videoUrl: videos.videoUrl,
      freeAccessEndedAt: users.freeAccessUntil,
      embedCount: sql<number>`(select count(*)::int from ${embedDeployments} e where e.video_id = ${videos.id})`,
      // A license is bought against a global-library LISTING, not a video, so
      // the count goes through that listing. Getting this wrong reads as zero
      // licenses, which is the answer that permits deletion.
      licenseCount: sql<number>`(
        select count(*)::int
        from ${videoLicensePurchases} l
        join ${globalVideoLibrary} g on g.id = l.global_listing_id
        where g.video_id = ${videos.id}
      )`,
    }).from(videos)
      .innerJoin(users, eq(users.id, videos.creatorId))
      .where(and(
        isNull(videos.mediaDeletedAt),
        sql`coalesce(${users.isAdmin}, false) = false`,
        // A paying account's videos never expire — excluded at the source, so
        // no later rule change can accidentally make them eligible.
        sql`not exists (select 1 from ${brandSubscriptions} bs where bs.user_id = ${users.id} and bs.status = 'active')`,
      ));
    return rows.map(r => ({ ...r, freeAccessEndedAt: r.freeAccessEndedAt ?? null }));
  }

  async markVideoMediaDeleted(videoId: string, at: Date): Promise<void> {
    // Archived in the same statement as the stamp: a row that says the file is
    // gone must never also say it is published.
    await db.update(videos)
      .set({ mediaDeletedAt: at, status: "archived" })
      .where(eq(videos.id, videoId));
  }

  async getBrandsDueTrialFollowup(now: Date): Promise<Array<{ id: string; email: string; displayName: string | null; freeAccessUntil: Date | null }>> {
    const cutoffNew = new Date(now.getTime() - 48 * 3_600_000);
    const cutoffOld = new Date(now.getTime() - 14 * 24 * 3_600_000);
    return await db.select({
      id: users.id, email: users.email, displayName: users.displayName, freeAccessUntil: users.freeAccessUntil,
    }).from(users)
      .where(and(
        eq(users.role, "brand"),
        eq(users.freeAccess, true),
        sql`${users.freeAccessUntil} is not null`,
        sql`${users.trialFollowupEmailSentAt} is null`,
        sql`coalesce(${users.isAdmin}, false) = false`,
        sql`${users.createdAt} <= ${cutoffNew}`,
        sql`${users.createdAt} >= ${cutoffOld}`,
        sql`not exists (select 1 from voucher_redemptions vr where vr.user_id = ${users.id})`,
      ));
  }

  async markTrialFollowupSent(userId: string, at: Date): Promise<void> {
    await db.update(users).set({ trialFollowupEmailSentAt: at }).where(eq(users.id, userId));
  }

  async findVideoByBunnyGuid(guid: string): Promise<Video | undefined> {
    const [row] = await db.select().from(videos)
      .where(sql`${videos.videoUrl} like ${"%" + guid + "%"}`)
      .limit(1);
    return row;
  }

  async claimOverageCharge(row: Omit<OverageCharge, "id" | "createdAt" | "stripeInvoiceItemId" | "error">): Promise<OverageCharge | null> {
    // onConflictDoNothing + returning: exactly one caller per (user, period)
    // gets the row back. The loser gets null and must not touch Stripe.
    const [rec] = await db.insert(overageCharges).values(row as any)
      .onConflictDoNothing().returning();
    return rec ?? null;
  }

  async markOverageBilled(id: string, stripeInvoiceItemId: string): Promise<void> {
    await db.update(overageCharges)
      .set({ status: "billed", stripeInvoiceItemId })
      .where(eq(overageCharges.id, id));
  }

  async markOverageFailed(id: string, error: string): Promise<void> {
    await db.update(overageCharges)
      .set({ status: "failed", error: error.slice(0, 500) })
      .where(eq(overageCharges.id, id));
  }

  async listOverageCharges(): Promise<OverageCharge[]> {
    return db.select().from(overageCharges).orderBy(desc(overageCharges.createdAt)).limit(500);
  }

  async getRedeemedVoucherForUser(userId: string): Promise<Voucher | null> {
    const [row] = await db.select({ v: vouchers })
      .from(voucherRedemptions)
      .innerJoin(vouchers, eq(vouchers.id, voucherRedemptions.voucherId))
      .where(eq(voucherRedemptions.userId, userId))
      .orderBy(desc(voucherRedemptions.redeemedAt))
      .limit(1);
    return row?.v ?? null;
  }

  async revokeVoucher(id: string): Promise<boolean> {
    const [row] = await db.update(vouchers)
      .set({ revokedAt: new Date() })
      .where(and(eq(vouchers.id, id), isNull(vouchers.revokedAt)))
      .returning({ id: vouchers.id });
    return !!row;
  }

  /**
   * Redeem, atomically.
   *
   * THE COUNT IS READ INSIDE THE TRANSACTION, UNDER A LOCK ON THE VOUCHER.
   * Twenty creators handed the same code redeem at the same moment, not in
   * turn; counting outside and inserting after is a read-modify-write that
   * hands out 21, 22, 25 seats. The advisory lock serialises them, and the
   * unique (voucher_id, user_id) index catches a double-submitted form even if
   * the lock is somehow bypassed.
   */
  async redeemVoucher(voucherId: string, userId: string, maxRedemptions: number | null) {
    return db.transaction(async (trx) => {
      await trx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`voucher:${voucherId}`}, 0))`);

      const [{ n }] = await trx.select({ n: sql<number>`count(*)::int` })
        .from(voucherRedemptions).where(eq(voucherRedemptions.voucherId, voucherId));

      if (maxRedemptions != null && n >= maxRedemptions) {
        return { redeemed: false, reason: "exhausted" as const };
      }

      try {
        await trx.insert(voucherRedemptions).values({ voucherId, userId });
      } catch (err: any) {
        const code = err?.code ?? err?.cause?.code;
        if (code === "23505") return { redeemed: false, reason: "already_redeemed" as const };
        throw err;
      }
      return { redeemed: true };
    });
  }

  async hasCommissionForExternalOrder(externalOrderId: string, storeConnectionId?: string | null): Promise<boolean> {
    // Store order ids are only unique within a store — when a store is supplied, scope by it
    // so store A's order id can't match store B's identical id. Legacy 1-arg callers keep the
    // order-id-only behavior.
    const predicate = storeConnectionId == null
      ? eq(commissionTransactions.externalOrderId, externalOrderId)
      : and(
          eq(commissionTransactions.externalOrderId, externalOrderId),
          eq(commissionTransactions.storeConnectionId, storeConnectionId),
        );
    const [row] = await db.select({ id: commissionTransactions.id }).from(commissionTransactions)
      .where(predicate).limit(1);
    return !!row;
  }

  async getCommissionsByExternalOrder(externalOrderId: string, storeConnectionId?: string | null): Promise<CommissionTransaction[]> {
    const predicate = storeConnectionId == null
      ? eq(commissionTransactions.externalOrderId, externalOrderId)
      : and(
          eq(commissionTransactions.externalOrderId, externalOrderId),
          eq(commissionTransactions.storeConnectionId, storeConnectionId),
        );
    return db.select().from(commissionTransactions).where(predicate);
  }

  async markCommissionsPaid(commissionIds: string[], payoutId: string): Promise<void> {
    if (commissionIds.length === 0) return;
    // Only advance rows still "approved". A concurrent refund clawback or transfer.reversed
    // can flip a row to "reversed" mid-payout-run; without this guard the paid stamp would
    // silently resurrect it, double-paying a refunded sale.
    await db.update(commissionTransactions)
      .set({ status: "paid", payoutId })
      .where(and(inArray(commissionTransactions.id, commissionIds), eq(commissionTransactions.status, "approved")));
  }
  // ── Uploaded brand fonts ─────────────────────────────────────────────────

  async createBrandFont(f: InsertBrandFont): Promise<BrandFont> {
    const [row] = await db.insert(brandFonts).values(f).returning();
    return row;
  }

  async getBrandFonts(userId: string): Promise<BrandFont[]> {
    return db.select().from(brandFonts)
      .where(and(eq(brandFonts.userId, userId), isNull(brandFonts.removedAt)))
      .orderBy(desc(brandFonts.createdAt));
  }

  /**
   * Take a font out of the account's list. The row stays, marked removed, so
   * getBrandFontById still finds it for a video that already uses it (0058):
   * deleting the row sent published videos back to the fallback font.
   */
  async deleteBrandFont(id: string, userId: string): Promise<boolean> {
    // userId in the predicate, not checked beforehand — one statement, so there
    // is no window between the check and the change.
    const rows = await db.update(brandFonts)
      .set({ removedAt: new Date() })
      .where(and(eq(brandFonts.id, id), eq(brandFonts.userId, userId), isNull(brandFonts.removedAt)))
      .returning({ id: brandFonts.id });
    return rows.length > 0;
  }

  async getBrandFontById(id: string): Promise<BrandFont | undefined> {
    const [row] = await db.select().from(brandFonts).where(eq(brandFonts.id, id)).limit(1);
    return row;
  }

  // ── Creator subscription bonuses ─────────────────────────────────────────

  async recordCreatorBonus(b: InsertCreatorBonus): Promise<CreatorBonus | null> {
    try {
      const [row] = await db.insert(creatorBonuses).values(b).returning();
      return row;
    } catch (err) {
      /**
       * The unique index on (stripe_invoice_id, creator_id) did its job.
       *
       * Stripe redelivers invoice.payment_succeeded on retry and on any manual
       * replay, and two deliveries can arrive at once. Letting the database
       * decide is the only version that holds under that race — a read-then-
       * insert check has both callers read nothing and both insert.
       */
      if (isUniqueViolation(err)) return null;
      throw err;
    }
  }

  async getCreatorBonusesByStatus(status: string): Promise<CreatorBonus[]> {
    return db.select().from(creatorBonuses)
      .where(eq(creatorBonuses.status, status as any));
  }

  async markCreatorBonusesPaid(ids: string[], payoutId: string): Promise<void> {
    if (ids.length === 0) return;
    // Same guard as commissions: only advance rows still "approved", so a
    // clawback landing mid-run cannot be overwritten back into a payment.
    await db.update(creatorBonuses)
      .set({ status: "paid", payoutId })
      .where(and(inArray(creatorBonuses.id, ids), eq(creatorBonuses.status, "approved")));
  }

  async reverseCreatorBonusesForInvoice(stripeInvoiceId: string): Promise<number> {
    // Only rows not yet paid out can be reversed here. One already transferred
    // needs a real clawback against the creator's balance, which is the
    // existing negative-commission path and not something to fake with a
    // status change.
    const rows = await db.update(creatorBonuses)
      .set({ status: "reversed" })
      .where(and(
        eq(creatorBonuses.stripeInvoiceId, stripeInvoiceId),
        eq(creatorBonuses.status, "approved"),
      ))
      .returning({ id: creatorBonuses.id });
    return rows.length;
  }

  async getCreatorBonusesForUser(creatorId: string): Promise<CreatorBonus[]> {
    return db.select().from(creatorBonuses)
      .where(eq(creatorBonuses.creatorId, creatorId))
      .orderBy(desc(creatorBonuses.createdAt)).limit(500);
  }


  async markCommissionsReversed(commissionIds: string[]): Promise<void> {
    if (commissionIds.length === 0) return;
    await db.update(commissionTransactions)
      .set({ status: "reversed" })
      .where(inArray(commissionTransactions.id, commissionIds));
  }

  async getCommissionsByPayoutId(payoutId: string): Promise<CommissionTransaction[]> {
    return db.select().from(commissionTransactions).where(eq(commissionTransactions.payoutId, payoutId));
  }

  async getCommissionTransaction(id: string): Promise<CommissionTransaction | undefined> {
    const [row] = await db.select().from(commissionTransactions).where(eq(commissionTransactions.id, id)).limit(1);
    return row;
  }

  async updatePayoutStatus(id: string, status: string, stripeTransferId?: string): Promise<AffiliatePayout | undefined> {
    const [updated] = await db.update(affiliatePayouts)
      .set({ status, ...(stripeTransferId ? { stripeTransferId } : {}) })
      .where(eq(affiliatePayouts.id, id))
      .returning();
    return updated;
  }

  async getPayoutByStripeTransferId(stripeTransferId: string): Promise<AffiliatePayout | undefined> {
    const [payout] = await db.select().from(affiliatePayouts)
      .where(eq(affiliatePayouts.stripeTransferId, stripeTransferId))
      .limit(1);
    return payout;
  }

  async getAffiliateEarningsFromLedger(affiliateId: string): Promise<{ totalSales: number; totalCommission: number; pendingCommission: number; approvedCommission: number; paidCommission: number; reversedCommission: number; transactionCount: number }> {
    const [result] = await db.select({
      // Headline totals exclude clawed-back (reversed) and moderation-rejected rows, so a
      // refunded sale stops counting toward the affiliate's sales/commission once reversed.
      totalSales: sql<number>`COALESCE(SUM(CASE WHEN ${commissionTransactions.status} NOT IN ('reversed', 'rejected') THEN ${commissionTransactions.saleAmount} ELSE 0 END), 0)::float`,
      totalCommission: sql<number>`COALESCE(SUM(CASE WHEN ${commissionTransactions.status} NOT IN ('reversed', 'rejected') THEN ${commissionTransactions.commissionAmount} ELSE 0 END), 0)::float`,
      pendingCommission: sql<number>`COALESCE(SUM(CASE WHEN ${commissionTransactions.status} = 'pending' THEN ${commissionTransactions.commissionAmount} ELSE 0 END), 0)::float`,
      approvedCommission: sql<number>`COALESCE(SUM(CASE WHEN ${commissionTransactions.status} = 'approved' THEN ${commissionTransactions.commissionAmount} ELSE 0 END), 0)::float`,
      paidCommission: sql<number>`COALESCE(SUM(CASE WHEN ${commissionTransactions.status} = 'paid' THEN ${commissionTransactions.commissionAmount} ELSE 0 END), 0)::float`,
      reversedCommission: sql<number>`COALESCE(SUM(CASE WHEN ${commissionTransactions.status} = 'reversed' THEN ${commissionTransactions.commissionAmount} ELSE 0 END), 0)::float`,
      transactionCount: sql<number>`COUNT(*)::int`,
    }).from(commissionTransactions).where(eq(commissionTransactions.affiliateId, affiliateId));
    return result || { totalSales: 0, totalCommission: 0, pendingCommission: 0, approvedCommission: 0, paidCommission: 0, reversedCommission: 0, transactionCount: 0 };
  }

  // UTM Resolution - looks up a UTM code across campaignAffiliates and videoLicensePurchases
  async resolveUtmToAffiliate(utmCode: string): Promise<{ affiliateId: string; campaignAffiliateId: string | null; videoId: string; commissionRate: string } | null> {
    const [caMatch] = await db.select({
      affiliateId: campaignAffiliates.affiliateId,
      id: campaignAffiliates.id,
      videoId: campaignAffiliates.videoId,
      commissionRate: campaignAffiliates.commissionRate,
    }).from(campaignAffiliates).where(eq(campaignAffiliates.utmCode, utmCode));
    if (caMatch) {
      return { affiliateId: caMatch.affiliateId, campaignAffiliateId: caMatch.id, videoId: caMatch.videoId, commissionRate: caMatch.commissionRate || "10.00" };
    }

    const [lpMatch] = await db.select({
      affiliateId: videoLicensePurchases.affiliateId,
      videoId: globalVideoLibrary.videoId,
      utmCode: videoLicensePurchases.utmCode,
      commissionRate: videoLicensePurchases.commissionRate,
    }).from(videoLicensePurchases)
      .leftJoin(globalVideoLibrary, eq(videoLicensePurchases.globalListingId, globalVideoLibrary.id))
      .where(eq(videoLicensePurchases.utmCode, utmCode));
    if (lpMatch && lpMatch.videoId) {
      return { affiliateId: lpMatch.affiliateId, campaignAffiliateId: null, videoId: lpMatch.videoId, commissionRate: lpMatch.commissionRate || "10.00" };
    }

    // Default self-attribution: a video's own utmCode attributes the sale to its
    // creator, so an ordinary (non-campaign) video still pays out to the creator.
    const [videoMatch] = await db
      .select({ id: videos.id, creatorId: videos.creatorId })
      .from(videos)
      .where(eq(videos.utmCode, utmCode));
    if (videoMatch) {
      return { affiliateId: videoMatch.creatorId, campaignAffiliateId: null, videoId: videoMatch.id, commissionRate: "8.00" };
    }

    return null;
  }

  // Platform fee/commission settings — DatabaseStorage (singleton row)
  async getPlatformSettings(): Promise<PlatformSettings | undefined> {
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.id, "singleton"));
    return row;
  }
  async updatePlatformSettings(data: Partial<InsertPlatformSettings>): Promise<PlatformSettings> {
    const [existing] = await db.select().from(platformSettings).where(eq(platformSettings.id, "singleton"));
    if (existing) {
      const [updated] = await db.update(platformSettings)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(platformSettings.id, "singleton"))
        .returning();
      return updated;
    }
    const [created] = await db.insert(platformSettings)
      .values({ ...data, id: "singleton" })
      .returning();
    return created;
  }

  // Publisher Notifications — DatabaseStorage implementations
  async getPublisherNotifications(affiliateId: string): Promise<PublisherNotification[]> {
    return db.select().from(publisherNotifications)
      .where(eq(publisherNotifications.affiliateId, affiliateId))
      .orderBy(desc(publisherNotifications.createdAt));
  }
  async getPublisherNotification(id: number): Promise<PublisherNotification | undefined> {
    const [n] = await db.select().from(publisherNotifications).where(eq(publisherNotifications.id, id));
    return n;
  }
  async createPublisherNotification(data: InsertPublisherNotification): Promise<PublisherNotification> {
    const [n] = await db.insert(publisherNotifications).values(data).returning();
    return n;
  }
  async markPublisherNotificationRead(id: number): Promise<void> {
    await db.update(publisherNotifications).set({ isRead: true }).where(eq(publisherNotifications.id, id));
  }
  async getUnreadNotificationCount(affiliateId: string): Promise<number> {
    const [{ count }] = await db.select({ count: sql<number>`count(*)::int` })
      .from(publisherNotifications)
      .where(and(eq(publisherNotifications.affiliateId, affiliateId), eq(publisherNotifications.isRead, false)));
    return count;
  }
  async getCampaignDetail(campaignId: string): Promise<any> {
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
    if (!campaign) return null;
    const affiliateRows = await db.select().from(campaignAffiliates).where(eq(campaignAffiliates.videoId, campaign.videoId ?? ""));
    // Enrich affiliates with user info
    const enriched = await Promise.all(affiliateRows.map(async (ca) => {
      const [user] = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, ca.affiliateId));
      return { ...ca, user };
    }));
    return { ...campaign, affiliates: enriched };
  }
  async disableCampaignPublisher(campaignAffiliateId: string): Promise<CampaignAffiliate | undefined> {
    const [updated] = await db.update(campaignAffiliates)
      .set({ isDisabled: true, disabledAt: new Date() })
      .where(eq(campaignAffiliates.id, campaignAffiliateId))
      .returning();
    return updated;
  }
  async extendCampaignPublisher(campaignAffiliateId: string, hours: number): Promise<CampaignAffiliate | undefined> {
    const graceUntil = new Date(Date.now() + hours * 60 * 60 * 1000);
    const [updated] = await db.update(campaignAffiliates)
      .set({ isDisabled: false, graceUntil })
      .where(eq(campaignAffiliates.id, campaignAffiliateId))
      .returning();
    return updated;
  }

  // Brand Billing & Account — DatabaseStorage implementations
  async getBrandSubscription(userId: string): Promise<BrandSubscription | undefined> {
    const [sub] = await db.select().from(brandSubscriptions).where(eq(brandSubscriptions.userId, userId));
    return sub;
  }
  async upsertBrandSubscription(data: InsertBrandSubscription): Promise<BrandSubscription> {
    const [existing] = await db.select().from(brandSubscriptions).where(eq(brandSubscriptions.userId, data.userId));
    if (existing) {
      const [updated] = await db.update(brandSubscriptions).set(data).where(eq(brandSubscriptions.userId, data.userId)).returning();
      return updated;
    }
    const [created] = await db.insert(brandSubscriptions).values(data).returning();
    return created;
  }
  async getBrandBillingRecords(userId: string, type?: string): Promise<BrandBillingRecord[]> {
    if (type) {
      return db.select().from(brandBillingRecords)
        .where(eq(brandBillingRecords.userId, userId))
        .orderBy(desc(brandBillingRecords.createdAt));
    }
    return db.select().from(brandBillingRecords)
      .where(eq(brandBillingRecords.userId, userId))
      .orderBy(desc(brandBillingRecords.createdAt));
  }
  async getBrandBillingRecord(id: number): Promise<BrandBillingRecord | undefined> {
    const [record] = await db.select().from(brandBillingRecords).where(eq(brandBillingRecords.id, id));
    return record;
  }
  async createBrandBillingRecord(data: InsertBrandBillingRecord): Promise<BrandBillingRecord> {
    const [record] = await db.insert(brandBillingRecords).values(data).returning();
    return record;
  }
  async getBrandPayoutMethod(userId: string): Promise<BrandPayoutMethod | undefined> {
    const [method] = await db.select().from(brandPayoutMethods).where(eq(brandPayoutMethods.userId, userId));
    return method;
  }
  async upsertBrandPayoutMethod(data: InsertBrandPayoutMethod): Promise<BrandPayoutMethod> {
    const [existing] = await db.select().from(brandPayoutMethods).where(eq(brandPayoutMethods.userId, data.userId));
    if (existing) {
      const [updated] = await db.update(brandPayoutMethods).set({ ...data, updatedAt: new Date() }).where(eq(brandPayoutMethods.userId, data.userId)).returning();
      return updated;
    }
    const [created] = await db.insert(brandPayoutMethods).values(data).returning();
    return created;
  }
  async getBrandBillingProfile(userId: string): Promise<BrandBillingProfile | undefined> {
    const [profile] = await db.select().from(brandBillingProfiles).where(eq(brandBillingProfiles.userId, userId));
    return profile;
  }
  async upsertBrandBillingProfile(data: InsertBrandBillingProfile): Promise<BrandBillingProfile> {
    const [existing] = await db.select().from(brandBillingProfiles).where(eq(brandBillingProfiles.userId, data.userId));
    if (existing) {
      const [updated] = await db.update(brandBillingProfiles).set({ ...data, updatedAt: new Date() }).where(eq(brandBillingProfiles.userId, data.userId)).returning();
      return updated;
    }
    const [created] = await db.insert(brandBillingProfiles).values(data).returning();
    return created;
  }
  async getBrandApiKeys(userId: string): Promise<BrandApiKey[]> {
    return db.select().from(brandApiKeys)
      .where(eq(brandApiKeys.userId, userId))
      .orderBy(desc(brandApiKeys.createdAt));
  }
  async createBrandApiKey(data: InsertBrandApiKey): Promise<BrandApiKey> {
    const [key] = await db.insert(brandApiKeys).values(data).returning();
    return key;
  }
  async revokeBrandApiKey(id: number, userId: string): Promise<void> {
    await db.update(brandApiKeys).set({ isActive: false }).where(eq(brandApiKeys.id, id));
  }

  // Playlists — DatabaseStorage
  async getUserPlaylists(userId: string): Promise<Playlist[]> {
    return db.select().from(playlists).where(eq(playlists.userId, userId)).orderBy(playlists.createdAt);
  }
  async getPlaylist(id: number): Promise<Playlist | undefined> {
    const [pl] = await db.select().from(playlists).where(eq(playlists.id, id));
    return pl;
  }
  async createPlaylist(data: InsertPlaylist): Promise<Playlist> {
    const [pl] = await db.insert(playlists).values(data).returning();
    return pl;
  }
  async updatePlaylist(id: number, data: Partial<Playlist>): Promise<Playlist | undefined> {
    const [pl] = await db.update(playlists).set(data).where(eq(playlists.id, id)).returning();
    return pl;
  }
  async deletePlaylist(id: number, userId: string): Promise<void> {
    // Delete the owned playlist first; only wipe its items if a row was actually
    // removed, so passing a victim's playlist id can't delete their items.
    const deleted = await db.delete(playlists)
      .where(and(eq(playlists.id, id), eq(playlists.userId, userId)))
      .returning();
    if (deleted.length === 0) return;
    await db.delete(playlistItems).where(eq(playlistItems.playlistId, id));
  }
  async getPlaylistItems(playlistId: number): Promise<PlaylistItem[]> {
    return db.select().from(playlistItems).where(eq(playlistItems.playlistId, playlistId)).orderBy(playlistItems.addedAt);
  }
  async addPlaylistItems(items: InsertPlaylistItem[]): Promise<PlaylistItem[]> {
    if (items.length === 0) return [];
    return db.insert(playlistItems).values(items).returning();
  }
  async removePlaylistItem(id: number, playlistId?: number, userId?: string): Promise<void> {
    // Defense-in-depth: when a playlist id + owner are supplied, only remove the
    // item if it belongs to that playlist and the playlist is owned by userId.
    if (playlistId !== undefined) {
      if (userId !== undefined) {
        const [owned] = await db.select({ id: playlists.id }).from(playlists)
          .where(and(eq(playlists.id, playlistId), eq(playlists.userId, userId)));
        if (!owned) return;
      }
      await db.delete(playlistItems).where(and(eq(playlistItems.id, id), eq(playlistItems.playlistId, playlistId)));
      return;
    }
    await db.delete(playlistItems).where(eq(playlistItems.id, id));
  }

  async getUserWishlist(userId: string): Promise<Wishlist[]> {
    return db.select().from(wishlists).where(eq(wishlists.userId, userId));
  }

  async addToWishlist(data: InsertWishlist): Promise<Wishlist> {
    const [entry] = await db.insert(wishlists).values(data).returning();
    return entry;
  }

  async removeFromWishlist(userId: string, globalListingId: string): Promise<void> {
    await db.delete(wishlists).where(
      and(eq(wishlists.userId, userId), eq(wishlists.globalListingId, globalListingId))
    );
  }

  async isInWishlist(userId: string, globalListingId: string): Promise<boolean> {
    const [entry] = await db.select().from(wishlists).where(
      and(eq(wishlists.userId, userId), eq(wishlists.globalListingId, globalListingId))
    );
    return !!entry;
  }
}

// Initialize database storage
const storage = new DatabaseStorage();

export { storage };
