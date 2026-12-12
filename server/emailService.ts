import { Resend } from "resend";
import { publicOrigin } from "./publicOrigin";
import { escapeHtml, mergeFields, messageToHtml } from "./programInvites";

/**
 * Constructed on first use, not at import.
 *
 * `new Resend(undefined)` THROWS. Building it at module scope meant that
 * importing anything that transitively reached this file — the payout runner,
 * for one — exploded the moment no key was set, which is every test run. The
 * module already has isEmailConfigured() for the no-key case; the constructor
 * was simply running before anyone could check.
 */
let _resend: Resend | null = null;
function client(): Resend {
  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY);
  return _resend;
}

const FROM_ADDRESS = process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "missbethanieashton@gmail.com";

/**
 * A creator's Instagram handle, safe to place in HTML.
 *
 * It reaches a brand's inbox inside a mail template, so it is restricted to
 * the characters Instagram itself permits rather than escaped — a handle has
 * no legitimate reason to contain a bracket or a quote, and allowing them
 * would put user text into markup we send on someone's behalf.
 */
export function formatCreatorHandle(handle: string | null | undefined): string | null {
  const clean = (handle ?? "").trim().replace(/^@+/, "").replace(/[^A-Za-z0-9._]/g, "");
  return clean ? `@${clean.slice(0, 30)}` : null;
}

function baseTemplate(body: string): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    body { margin: 0; padding: 0; background: #f6f6f6; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; }
    .wrapper { max-width: 580px; margin: 40px auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,0.08); }
    .header { background: #202120; padding: 32px 40px; text-align: center; }
    .header-title { color: #ffffff; font-size: 13px; letter-spacing: 3px; text-transform: uppercase; margin-top: 12px; opacity: 0.6; }
    .body { padding: 40px; }
    .body h1 { font-size: 22px; color: #202120; margin: 0 0 16px; font-weight: 700; }
    .body p { font-size: 15px; color: #555; line-height: 1.7; margin: 0 0 16px; }
    .video-box { background: #f9f9f9; border: 1px solid #e8e8e8; border-radius: 10px; padding: 20px; margin: 24px 0; }
    .video-box p { margin: 0; font-size: 14px; color: #777; }
    .video-box a { color: #677A67; font-weight: 600; text-decoration: none; }
    .cta-wrap { text-align: center; margin: 32px 0; }
    .cta { display: inline-block; background: #677A67; color: #ffffff !important; text-decoration: none; font-size: 15px; font-weight: 700; padding: 14px 36px; border-radius: 50px; letter-spacing: 0.5px; }
    .cta:hover { background: #556655; }
    .note { font-size: 12px; color: #aaa; text-align: center; margin-top: 8px; }
    .footer { background: #202120; padding: 24px 40px; text-align: center; }
    .footer p { color: #ffffff; opacity: 0.4; font-size: 11px; margin: 0; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <!-- The mark, per the client: "Can email pls use MTRLZD logo at the top
           of email layout for branding". Served from the canonical host as a
           stable, unhashed path — a bundled asset's filename changes on every
           build, which would silently break the logo in every email already
           sent. alt text carries the brand for clients that block images. -->
      <!-- mtrlzd-logo-email.png is the wordmark trimmed and small (about 2 KB,
           was 906 KB with a large transparent margin), so it shows at once
           and the header is no taller than the mark. The old file stays at
           its path for emails already sent. -->
      <img src="${publicOrigin()}/mtrlzd-logo-email.png" alt="MTRLZD"
           width="150" height="27" style="display:block;margin:0 auto;width:150px;max-width:150px;height:auto;border:0;" />
      <div class="header-title">Video Commerce Platform</div>
    </div>
    <div class="body">
      ${body}
    </div>
    <div class="footer">
      <p>&copy; 2026 Materialized. All rights reserved.</p>
    </div>
  </div>
</body>
</html>
  `.trim();
}

async function sendEmail(to: string, subject: string, html: string, replyTo?: string): Promise<void> {
  await client().emails.send({
    from: `Materialized <${FROM_ADDRESS}>`,
    to,
    subject,
    html,
    ...(replyTo ? { replyTo } : {}),
  });
}

// ── Email Verification ─────────────────────────────────────────────────────

export async function sendVerificationEmail(opts: {
  email: string;
  displayName: string;
  verifyUrl: string;
}): Promise<void> {
  const firstName = opts.displayName.split(" ")[0];
  const body = `
    <h1>Welcome to Materialized, ${firstName}!</h1>
    <p>
      Thank you for joining the future of video commerce. To get started,
      please verify your email address by clicking the button below.
    </p>
    <div class="cta-wrap">
      <a href="${opts.verifyUrl}" class="cta">Verify My Email</a>
    </div>
    <p class="note">This link expires in 24 hours. If you didn't create an account, you can safely ignore this email.</p>
  `;
  await sendEmail(opts.email, "Verify your Materialized account", baseTemplate(body));
}

// ── Password Reset ───────────────────────────────────────────────────────────

export async function sendPasswordResetEmail(opts: {
  email: string;
  displayName: string;
  resetUrl: string;
}): Promise<void> {
  const firstName = opts.displayName.split(" ")[0];
  const body = `
    <h1>Reset your password, ${firstName}</h1>
    <p>
      We received a request to reset your Materialized password. Click the button
      below to choose a new one.
    </p>
    <div class="cta-wrap">
      <a href="${opts.resetUrl}" class="cta">Reset Password</a>
    </div>
    <p class="note">This link expires in 1 hour. If you didn't request this, you can safely ignore this email. Your password won't change.</p>
  `;
  await sendEmail(opts.email, "Reset your Materialized password", baseTemplate(body));
}

// ── Brand Outreach ─────────────────────────────────────────────────────────

export interface BrandOutreachEmailOpts {
  prContactName: string;
  prContactEmail: string;
  creatorDisplayName: string;
  /** Preferred over the display name — see below. */
  creatorInstagramHandle?: string | null;
  brandName: string;
  videoTitle: string;
  videoPreviewUrl: string;
  /**
   * A still from the video, shown as a clickable poster with a watch button.
   * Email clients do not play embedded video — Gmail and Outlook strip it —
   * so the universal pattern is a thumbnail that clicks through to the real
   * player. Null falls back to the text-only preview link.
   */
  videoThumbnailUrl?: string | null;
  authorizeUrl: string;
  creatorMessage?: string;
}

/**
 * Rendering split from sending so the client can be shown the exact HTML a
 * brand receives (she edits copy against previews, not source), and so tests
 * can pin the layout without an outbox.
 */
export function renderBrandOutreachEmailHtml(opts: BrandOutreachEmailOpts): string {
  const firstName = opts.prContactName.split(" ")[0];

  /**
   * WHO THE EMAIL SAYS IT IS FROM.
   *
   * The client: replace "by a creator" with "by [Creator_Instagram_Handle]".
   * A PR contact can look up a handle and size the audience in ten seconds; a
   * display name tells them nothing, which is the difference between a reply
   * and a deletion. Falls back to the display name when a creator has not set
   * one, rather than printing an empty "by".
   */
  const handle = formatCreatorHandle(opts.creatorInstagramHandle);
  const creator = handle ?? opts.creatorDisplayName;

  const body = `
    <h1>Hey ${firstName},</h1>
    <p>
      <strong>${creator}</strong> would like to make their latest video featuring
      <strong>${opts.brandName}</strong> products shoppable using MTRLZD, turning it into
      a fully interactive, commission-tracked experience your customers can shop directly from.
    </p>
    ${opts.creatorMessage ? `<p style="font-style:italic;border-left:3px solid #677A67;padding-left:14px;color:#444;">"${opts.creatorMessage}"</p>` : ""}
    ${opts.videoThumbnailUrl ? `
    <!-- The video, as email allows it: a poster frame that clicks through to
         the live shoppable player. -->
    <div style="margin:22px 0;text-align:center;">
      <a href="${opts.videoPreviewUrl}" style="text-decoration:none;">
        <img src="${opts.videoThumbnailUrl}" alt="${opts.videoTitle || "Campaign video"}. Tap to watch"
             width="480" style="display:block;margin:0 auto;width:100%;max-width:480px;border-radius:12px;border:0;" />
        <span style="display:inline-block;margin-top:12px;background:#202120;color:#ffffff;border-radius:999px;padding:10px 22px;font-weight:700;font-size:14px;">
          &#9654;&nbsp; Watch ${opts.videoTitle || "the campaign preview"}
        </span>
      </a>
    </div>` : `
    <div class="video-box">
      <p><strong>${opts.videoTitle || "Video Preview"}</strong></p>
      <p style="margin-top:8px;">
        <a href="${opts.videoPreviewUrl}">Preview the campaign &rarr;</a>
      </p>
    </div>`}

    <!-- What it costs and what it buys. The client asked for this stated up
         front: a PR contact who does not know the price cannot say yes, and
         finding out later reads as a hidden fee. -->
    <div style="background:#f7f7f5;border:1px solid #e8e8e8;border-radius:10px;padding:16px;margin:22px 0;">
      <p style="margin:0 0 8px;font-weight:700;color:#202120;">One-time $29 campaign activation</p>
      <p style="margin:0;font-size:14px;color:#555;line-height:1.7;">
        The admin set-up fee covers <strong>30 days of licensing</strong>, and the video can be
        <strong>embedded on your own eCommerce site</strong> for the duration, shoppable
        with every click and sale tracked back to it.
      </p>
      <!-- The marketplace fee, stated quietly (Beth, 12 Dec 2026: "mention the
           15% marketplace fee during the brand invitation email, in a subtle
           way"). Until then the brand first met the 15% after saying yes. -->
      <p style="margin:10px 0 0;padding-top:10px;border-top:1px solid #e8e8e8;font-size:12px;color:#888;line-height:1.6;">
        On each sale made in the video, you receive 85% at the moment of sale,
        and MTRLZD keeps a 15% marketplace fee.
      </p>
    </div>

    <p>
      Clicking below authorizes ${creator} to make this video shoppable with your products.
      You'll then receive a <strong>MTRLZD Brand Agreement</strong> (via DocuSign) covering
      video marketplace commissions.
    </p>
    <div class="cta-wrap">
      <a href="${opts.authorizeUrl}" class="cta">Let's Do This!</a>
    </div>

    <p style="font-size:14px;color:#555;">
      And if you like how well in-video shopping works, ask us about our latest Offers for
      Brands who wish to integrate their Influencer Content 💥
    </p>

    <p class="note">If you weren't expecting this email, you can safely ignore it.</p>
  `;
  return baseTemplate(body);
}

export function brandOutreachEmailSubject(opts: BrandOutreachEmailOpts): string {
  const handle = formatCreatorHandle(opts.creatorInstagramHandle);
  const creator = handle ?? opts.creatorDisplayName;
  return `${creator} wants to make their video shoppable with ${opts.brandName}`;
}

export async function sendBrandOutreachEmail(opts: BrandOutreachEmailOpts): Promise<void> {
  await sendEmail(opts.prContactEmail, brandOutreachEmailSubject(opts), renderBrandOutreachEmailHtml(opts));
}

export async function sendBrandAgreementEmail(opts: {
  prContactName: string;
  prContactEmail: string;
  creatorDisplayName: string;
  brandName: string;
  videoTitle: string;
  docuSignUrl: string;
  embedCode: string;
}): Promise<void> {
  const firstName = opts.prContactName.split(" ")[0];
  const body = `
    <h1>Hey ${firstName}, you're almost there!</h1>
    <p>
      Thank you for authorizing <strong>${opts.creatorDisplayName}</strong> to make their
      <em>${opts.videoTitle || "video"}</em> shoppable with <strong>${opts.brandName}</strong> products.
    </p>
    <p>
      The next step is to review and sign the <strong>Materialized Brand Agreement</strong>.
      Click below to open the agreement in DocuSign:
    </p>
    <div class="cta-wrap">
      <a href="${opts.docuSignUrl}" class="cta">Review &amp; Sign Agreement</a>
    </div>
    <p>
      Once signed, here is the <strong>embeddable code</strong> for the shoppable video:
    </p>
    <div class="video-box">
      <p style="font-family:monospace;font-size:12px;word-break:break-all;color:#333;">${opts.embedCode.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>
    </div>
  `;
  await sendEmail(
    opts.prContactEmail,
    `Your Materialized Brand Agreement: ${opts.brandName} × ${opts.creatorDisplayName}`,
    baseTemplate(body)
  );
}

export async function sendDocuSignReminderEmail(opts: {
  prContactName: string;
  prContactEmail: string;
  brandName: string;
  videoTitle: string;
  docuSignUrl: string;
}): Promise<void> {
  const firstName = opts.prContactName.split(" ")[0];
  const body = `
    <h1>Hey ${firstName}, just a nudge</h1>
    <p>
      You authorized <strong>${opts.brandName}</strong> to feature in a shoppable video on Materialized.
      That's great! The final step is reviewing and signing the <strong>Materialized Brand Agreement</strong>
      via DocuSign. It takes less than two minutes.
    </p>
    <div class="cta-wrap">
      <a href="${opts.docuSignUrl}" class="cta">Sign the Agreement</a>
    </div>
    <p class="note">Questions? Reply to this email and our team will be happy to help.</p>
  `;
  await sendEmail(
    opts.prContactEmail,
    `Reminder: your Materialized Brand Agreement for ${opts.brandName} is waiting`,
    baseTemplate(body)
  );
}

export async function sendVideoResultsExcitementEmail(opts: {
  prContactName: string;
  prContactEmail: string;
  brandName: string;
  videoTitle: string;
  videoViews: number;
  videoClicks: number;
  subscribeUrl: string;
}): Promise<void> {
  const firstName = opts.prContactName.split(" ")[0];
  const body = `
    <h1>The results are in, ${firstName}!</h1>
    <p>
      Your shoppable video <em>${opts.videoTitle}</em> is already making waves.
      Here's a snapshot of how <strong>${opts.brandName}</strong> is performing:
    </p>
    <div class="video-box" style="text-align:center;">
      <p style="font-size:28px;font-weight:800;color:#202120;margin:0;">${opts.videoViews.toLocaleString()}</p>
      <p style="margin-top:4px;color:#677A67;font-weight:600;">Video views</p>
      <p style="font-size:28px;font-weight:800;color:#202120;margin:16px 0 0;">${opts.videoClicks.toLocaleString()}</p>
      <p style="margin-top:4px;color:#677A67;font-weight:600;">Product clicks</p>
    </div>
    <p>
      Imagine scaling this across <strong>hundreds of creator campaigns globally</strong>, each one driving
      tracked, commission-based sales directly attributed to your brand.
    </p>
    <div class="cta-wrap">
      <a href="${opts.subscribeUrl}" class="cta">Start Your Brand Journey</a>
    </div>
  `;
  await sendEmail(
    opts.prContactEmail,
    `Your video results are in: here's what Materialized did for ${opts.brandName}`,
    baseTemplate(body)
  );
}

export async function sendGlobalPitchEmail(opts: {
  prContactName: string;
  prContactEmail: string;
  brandName: string;
  subscribeUrl: string;
}): Promise<void> {
  const firstName = opts.prContactName.split(" ")[0];
  const body = `
    <h1>Think bigger, ${firstName}.</h1>
    <p>
      One shoppable video is just the beginning. The world's fastest-growing brands are building
      entire creator ecosystems, and Materialized is the infrastructure that powers them.
    </p>
    <div class="video-box">
      <p>&#10003; <strong>Unlimited shoppable video campaigns</strong> across any creator, any region</p>
      <p>&#10003; <strong>Real-time ROI dashboard</strong>: revenue, clicks, commissions, by creator</p>
      <p>&#10003; <strong>Affiliate management</strong>: invite, manage, and pay creators automatically</p>
      <p>&#10003; <strong>Global product catalog</strong>: sync your inventory once, sell everywhere</p>
      <p>&#10003; <strong>Stripe Connect payouts</strong>: automated, compliant, instant</p>
    </div>
    <div class="cta-wrap">
      <a href="${opts.subscribeUrl}" class="cta">Scale ${opts.brandName} Globally</a>
    </div>
  `;
  await sendEmail(
    opts.prContactEmail,
    `${opts.brandName} × Materialized: let's build your global creator program`,
    baseTemplate(body)
  );
}

export async function sendSubscriptionNudgeEmail(opts: {
  prContactName: string;
  prContactEmail: string;
  brandName: string;
  subscribeUrl: string;
}): Promise<void> {
  const firstName = opts.prContactName.split(" ")[0];
  const body = `
    <h1>Ready to unlock everything, ${firstName}?</h1>
    <p>
      Your shoppable video is live, and your brand's products are already being discovered by
      new audiences through Materialized. Now it's time to take full control.
    </p>
    <p>
      A <strong>${opts.brandName} Brand subscription</strong> gives you the complete dashboard:
      campaign management, product analytics, affiliate recruitment, and one-click payouts.
    </p>
    <div class="cta-wrap">
      <a href="${opts.subscribeUrl}" class="cta">Subscribe &amp; Unlock Your Dashboard</a>
    </div>
    <p class="note">Your first 14 days are on us. No credit card required to start.</p>
  `;
  await sendEmail(
    opts.prContactEmail,
    `${opts.brandName} × Materialized: unlock your full Brand dashboard`,
    baseTemplate(body)
  );
}

export async function sendContactEnquiryEmail(opts: {
  firstName: string;
  surname: string;
  email: string;
  role: string;
  igHandle: string;
  message: string;
}): Promise<void> {
  const roleLabel = opts.role === "creator" ? "Creator" : opts.role === "brand" ? "Brand" : "Publisher";
  const body = `
    <h1>New Contact Enquiry</h1>
    <div class="video-box">
      <p><strong>Name:</strong> ${opts.firstName} ${opts.surname}</p>
      <p><strong>Email:</strong> <a href="mailto:${opts.email}">${opts.email}</a></p>
      <p><strong>Role:</strong> ${roleLabel}</p>
      <p><strong>Instagram:</strong> @${opts.igHandle.replace(/^@/, "")}</p>
    </div>
    <p><strong>Message:</strong></p>
    <p style="background:#f9f9f9;border-left:3px solid #677A67;padding:12px 16px;border-radius:6px;font-style:italic;color:#444;">${opts.message}</p>
  `;
  await sendEmail(
    ADMIN_EMAIL,
    `[Materialized] New ${roleLabel} inquiry from ${opts.firstName} ${opts.surname}`,
    baseTemplate(body),
    opts.email
  );
}

// ── Creator Invitation (brand → creator) ────────────────────────────────────

export async function sendCreatorInvitationEmail(opts: {
  creatorName: string;
  creatorEmail: string;
  brandName: string;
  category?: string | null;
  message?: string | null;
  acceptUrl: string;
  /** The invitation's own voucher. Null only if minting failed. */
  voucherCode?: string | null;
}): Promise<void> {
  // Escaped: the names and the message are typed by people, and went into
  // the email as raw HTML, so a message could carry its own links and markup
  // under the platform's name.
  const firstName = escapeHtml(opts.creatorName.split(" ")[0]);
  const brandName = escapeHtml(opts.brandName);
  const body = `
    <h1>You're invited, ${firstName}!</h1>
    <p>
      <strong>${brandName}</strong> would love to collaborate with you on Materialized,
      the platform that turns your videos into fully shoppable, commission-earning experiences.
    </p>
    ${opts.category ? `<div class="video-box"><p><strong>Content category:</strong> ${escapeHtml(opts.category)}</p></div>` : ""}
    ${opts.message ? `<p style="font-style:italic;border-left:3px solid #677A67;padding-left:14px;color:#444;">"${escapeHtml(mergeFields(opts.message, { name: opts.creatorName }))}"</p>` : ""}
    <p>
      Join Materialized to start making your content shoppable and earning commissions on every sale
      you drive.
    </p>
    <div class="cta-wrap">
      <a href="${opts.acceptUrl}" class="cta">Join Materialized</a>
    </div>
    ${opts.voucherCode ? `
    <!-- The code is in the link already. It is repeated in the open because mail
         clients mangle long links, and a creator who cannot use their invitation
         is a creator the brand has to chase by hand. -->
    <div class="video-box" style="text-align:center;">
      <p style="margin:0 0 6px;color:#444;">Your voucher code, if you need to enter it by hand:</p>
      <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:18px;font-weight:700;letter-spacing:.08em;color:#111;">${opts.voucherCode}</p>
    </div>` : ""}
    <p class="note">If you weren't expecting this invitation, you can safely ignore this email.</p>
  `;
  await sendEmail(
    opts.creatorEmail,
    `${opts.brandName} invited you to collaborate on Materialized`,
    baseTemplate(body)
  );
}

// ── Program invite (producer → designer or influencer) ──────────────────────

export interface ProgramInviteEmail {
  to: string;
  subject: string;
  /** The sender's message, already merged for this person (plain text). */
  message: string;
  senderName: string;
  programName: string;
  offer: string;
  code: string;
  signupUrl: string;
  /** Replies go to the person who sent it, not to the platform. */
  replyTo?: string | null;
}

/** The invite as HTML. Exported so the page can preview exactly what is sent. */
export function programInviteHtml(e: Omit<ProgramInviteEmail, "to" | "subject" | "replyTo">): string {
  const body = `
    ${messageToHtml(e.message)}
    <div class="video-box" style="text-align:center;">
      <p style="margin:0 0 4px;color:#444;"><strong>${escapeHtml(e.programName)}</strong></p>
      <p style="margin:0;color:#555;">${escapeHtml(e.offer)}</p>
    </div>
    <div class="cta-wrap">
      <a href="${escapeHtml(e.signupUrl)}" class="cta">Join MTRLZD</a>
    </div>
    <div class="video-box" style="text-align:center;">
      <p style="margin:0 0 6px;color:#444;">Your personal code, if you need to enter it by hand:</p>
      <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:18px;font-weight:700;letter-spacing:.08em;color:#111;">${escapeHtml(e.code)}</p>
    </div>
    <p class="note">Sent by ${escapeHtml(e.senderName)} through MTRLZD. Reply to this email to reach them.</p>
  `;
  return baseTemplate(body);
}

/**
 * Many invites at once, through Resend's batch endpoint (100 per call), so a
 * 200-person list goes out in two requests instead of 200 one-by-one sends
 * that would outrun both the rate limit and the request's own timeout.
 * Returns which ones failed, by index, so their codes can be released.
 */
export async function sendProgramInvites(emails: ProgramInviteEmail[]): Promise<{ failed: Set<number>; error?: string }> {
  const failed = new Set<number>();
  let error: string | undefined;
  for (let i = 0; i < emails.length; i += 100) {
    const chunk = emails.slice(i, i + 100);
    try {
      const res: any = await client().batch.send(chunk.map((e) => ({
        from: `MTRLZD <${FROM_ADDRESS}>`,
        to: e.to,
        subject: e.subject,
        html: programInviteHtml(e),
        ...(e.replyTo ? { replyTo: e.replyTo } : {}),
      })));
      if (res?.error) throw new Error(res.error.message || String(res.error));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      for (let j = 0; j < chunk.length; j++) failed.add(i + j);
    }
  }
  return { failed, error };
}

// ── Campaign passes (server/parisCampaign.ts) ───────────────────────────────

export interface CampaignPassesEmail {
  to: string; firstName: string; campaignName: string;
  creatorCode: string; friendCode: string; friendHandle: string;
  expiresAt: Date; freeDays: number; creatorUrl: string; friendUrl: string;
}

/** The two Creator Passes someone claimed on a campaign page. Exported for tests. */
export function campaignPassesEmail(e: CampaignPassesEmail): { subject: string; html: string; text: string } {
  const first = escapeHtml(e.firstName.trim().split(/\s+/)[0] || "there");
  const by = e.expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  const pass = (label: string, code: string, url: string, button: string) => `
    <div class="video-box" style="text-align:center;margin:18px 0;">
      <p style="margin:0 0 6px;color:#444;font-size:12px;letter-spacing:.12em;text-transform:uppercase;">${label}</p>
      <p style="margin:0 0 14px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:18px;font-weight:700;letter-spacing:.06em;color:#111;">${escapeHtml(code)}</p>
      <a href="${escapeHtml(url)}" class="cta" style="padding:11px 26px;font-size:14px;">${button}</a>
    </div>`;
  const body = `
    <h1>Your ${escapeHtml(e.campaignName)} Creator Passes</h1>
    <p>Hi ${first},</p>
    <p>Here are your two MTRLZD Creator Passes: one for you, and one for <strong>@${escapeHtml(e.friendHandle)}</strong>.
      Each gives ${e.freeDays} days of MTRLZD free, to turn videos into shoppable experiences.</p>
    ${pass("Your pass", e.creatorCode, e.creatorUrl, "Activate My Pass")}
    ${pass("Your friend's pass", e.friendCode, e.friendUrl, "Friend's Sign-Up Link")}
    <p>Send your friend their code or link. Both passes need to be activated by <strong>${by}</strong>.</p>
  `;
  const text = `Hi ${e.firstName.trim().split(/\s+/)[0] || "there"},\n\nYour ${e.campaignName} Creator Passes (${e.freeDays} days of MTRLZD free each):\n\n`
    + `Your pass: ${e.creatorCode}\n${e.creatorUrl}\n\nYour friend's pass (@${e.friendHandle}): ${e.friendCode}\n${e.friendUrl}\n\n`
    + `Activate both by ${by}.`;
  return { subject: `Your ${e.campaignName} Creator Passes`, html: baseTemplate(body), text };
}

export async function sendCampaignPassesEmail(e: CampaignPassesEmail): Promise<void> {
  const { subject, html, text } = campaignPassesEmail(e);
  const res: any = await client().emails.send({ from: `MTRLZD <${FROM_ADDRESS}>`, to: e.to, subject, html, text });
  if (res?.error) throw new Error(res.error.message || String(res.error));
}

// ── A brand's answer to a creator's "make it shoppable" request ─────────────

export interface OutreachAnswerEmail {
  to: string; creatorName: string; brandName: string; videoTitle: string | null;
  accepted: boolean; note: string; dashboardUrl: string;
}

/**
 * Sent to the creator when the brand they asked answers (23 Oct 2026). Before
 * this the creator was never told either way. Exported for the tests.
 */
export function outreachAnswerEmail(e: OutreachAnswerEmail): { subject: string; html: string } {
  const first = e.creatorName.trim().split(/\s+/)[0] || "there";
  const brand = escapeHtml(e.brandName);
  const video = e.videoTitle ? ` for <strong>${escapeHtml(e.videoTitle)}</strong>` : "";
  const body = e.accepted ? `
    <h1>${brand} said yes 🎉</h1>
    <p>Hi ${escapeHtml(first)},</p>
    <p>${brand} has agreed to your request to make your video shoppable${video}. We've sent them the brand agreement,
      and once it's signed their products go live in your video.</p>
    <p>Nothing more to do for now. We'll let you know when it's live.</p>
    <div class="cta-wrap"><a href="${escapeHtml(e.dashboardUrl)}" class="cta">See My Videos</a></div>
  ` : `
    <h1>${brand} has passed for now</h1>
    <p>Hi ${escapeHtml(first)},</p>
    <p>${brand} has decided not to go ahead with your request${video} this time.</p>
    ${e.note ? `<div class="video-box"><p style="margin:0 0 6px;color:#444;">Their note:</p><p style="margin:0;color:#555;">${escapeHtml(e.note).replace(/\n/g, "<br>")}</p></div>` : ""}
    <p>It's not a no to your video. Tag another brand that appears in it, and they can make it shoppable instead.</p>
    <div class="cta-wrap"><a href="${escapeHtml(e.dashboardUrl)}" class="cta">Tag Another Brand</a></div>
  `;
  return {
    subject: e.accepted ? `${e.brandName} said yes to your video` : `${e.brandName} has passed on your request`,
    html: baseTemplate(body),
  };
}

export async function sendOutreachAnswerEmail(e: OutreachAnswerEmail): Promise<void> {
  const { subject, html } = outreachAnswerEmail(e);
  await sendEmail(e.to, subject.slice(0, 200), html);
}

// ── Email journeys (server/journeys.ts) ─────────────────────────────────────

export interface JourneyEmail {
  to: string;
  subject: string;
  bodyHtml: string;
  text: string;
  ctaLabel: string | null;
  ctaUrl: string;
  unsubscribeUrl: string;
  /** The one-click endpoint mail clients POST to (RFC 8058). */
  unsubscribePostUrl: string;
  /** No logo or layout: reads like a personal email, which spam filters favour. */
  plain?: boolean;
  /** The journey's sender name and reply-to (server/journeys.ts checkSender). */
  fromName?: string | null;
  replyTo?: string | null;
}

/**
 * A plain email: the words, a link if there is one, and the unsubscribe line.
 * No images, no blocks of colour, no web fonts, which is what makes a first
 * email from a new sender look like a person wrote it.
 */
function plainJourneyHtml(e: Pick<JourneyEmail, "bodyHtml" | "ctaLabel" | "ctaUrl" | "unsubscribeUrl">): string {
  const link = e.ctaLabel ? `<p><a href="${escapeHtml(e.ctaUrl)}" style="color:#1a56b0;">${escapeHtml(e.ctaLabel)}</a></p>` : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:16px;background:#ffffff;">
<div style="max-width:560px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222;">
${e.bodyHtml.replace(/<p>/g, '<p style="margin:0 0 14px;">').replace(/<ul style="[^"]*">/g, '<ul style="margin:0 0 14px;padding-left:20px;">')}
${link}
<p style="margin:24px 0 0;font-size:12px;color:#888;">You're getting this because you have a MTRLZD account. <a href="${escapeHtml(e.unsubscribeUrl)}" style="color:#888;">Unsubscribe</a></p>
</div></body></html>`;
}

/** A journey email in the site's layout. Exported so the admin preview is the real thing. */
export function journeyEmailHtml(e: Pick<JourneyEmail, "bodyHtml" | "ctaLabel" | "ctaUrl" | "unsubscribeUrl" | "plain">): string {
  if (e.plain) return plainJourneyHtml(e);
  const body = `
    ${e.bodyHtml}
    ${e.ctaLabel ? `<div class="cta-wrap"><a href="${escapeHtml(e.ctaUrl)}" class="cta">${escapeHtml(e.ctaLabel)}</a></div>` : ""}
    <p class="note">You're getting this because you have a MTRLZD account.
      <a href="${escapeHtml(e.unsubscribeUrl)}" style="color:#999;">Unsubscribe from these emails</a>.</p>
  `;
  return baseTemplate(body);
}

/**
 * Journey emails, through the batch endpoint (100 per call). Each carries
 * List-Unsubscribe headers, which Gmail and Yahoo require of bulk senders and
 * which put an "Unsubscribe" link beside the sender's name.
 */
export async function sendJourneyEmails(emails: JourneyEmail[]): Promise<{ failed: Set<number>; error?: string }> {
  const failed = new Set<number>();
  let error: string | undefined;
  for (let i = 0; i < emails.length; i += 100) {
    const chunk = emails.slice(i, i + 100);
    try {
      const res: any = await client().batch.send(chunk.map((e) => ({
        from: `${e.fromName || "MTRLZD"} <${FROM_ADDRESS}>`,
        to: e.to,
        subject: e.subject,
        html: journeyEmailHtml(e),
        ...(e.replyTo ? { replyTo: e.replyTo } : {}),
        text: `${e.text}\n\nUnsubscribe: ${e.unsubscribeUrl}`,
        headers: {
          "List-Unsubscribe": `<${e.unsubscribePostUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      })));
      if (res?.error) throw new Error(res.error.message || String(res.error));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      for (let j = 0; j < chunk.length; j++) failed.add(i + j);
    }
  }
  return { failed, error };
}

// ── Invite campaigns (server/inviteCampaigns.ts) ────────────────────────────

/** The address invites come from: contact@ on the domain the email service sends for. */
export function inviteSenderAddress(): string {
  const domain = FROM_ADDRESS.split("@")[1] ?? "";
  return domain && domain !== "resend.dev" ? `contact@${domain}` : FROM_ADDRESS;
}

/**
 * Invites to people with no account, through the batch endpoint, each with
 * one-click List-Unsubscribe headers as Gmail and Yahoo require of bulk mail.
 */
export async function sendCampaignInvites(emails: import("./inviteCampaignStore").OutgoingInvite[]): Promise<{ failed: Set<number>; error?: string }> {
  const failed = new Set<number>();
  let error: string | undefined;
  const from = inviteSenderAddress();
  for (let i = 0; i < emails.length; i += 100) {
    const chunk = emails.slice(i, i + 100);
    try {
      const res: any = await client().batch.send(chunk.map((e) => ({
        from: `${e.fromName || "MTRLZD"} <${from}>`,
        to: e.to,
        subject: e.subject,
        html: e.html,
        text: e.text,
        ...(e.replyTo ? { replyTo: e.replyTo } : {}),
        headers: {
          "List-Unsubscribe": `<${e.unsubscribePostUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      })));
      if (res?.error) throw new Error(res.error.message || String(res.error));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      for (let j = 0; j < chunk.length; j++) failed.add(i + j);
    }
  }
  return { failed, error };
}

// ── Affiliate / Publisher Invitation ─────────────────────────────────────────

export async function sendAffiliateInvitationEmail(opts: {
  affiliateName: string;
  affiliateEmail: string;
  inviterName: string;
  commissionRate: string;
  message?: string | null;
  acceptUrl: string;
}): Promise<void> {
  const firstName = opts.affiliateName.split(" ")[0];
  const body = `
    <h1>You've been invited, ${firstName}!</h1>
    <p>
      <strong>${opts.inviterName}</strong> has invited you to join their affiliate program on
      Materialized. Earn commissions by promoting shoppable videos and driving sales.
    </p>
    <div class="video-box">
      <p><strong>Your commission rate:</strong> ${opts.commissionRate}%</p>
    </div>
    ${opts.message ? `<p style="font-style:italic;border-left:3px solid #677A67;padding-left:14px;color:#444;">"${opts.message}"</p>` : ""}
    <p>
      Click the button below to accept your invitation and set up your affiliate account.
    </p>
    <div class="cta-wrap">
      <a href="${opts.acceptUrl}" class="cta">Accept Invitation</a>
    </div>
    <p class="note">If you weren't expecting this invitation, you can safely ignore this email.</p>
  `;
  await sendEmail(
    opts.affiliateEmail,
    `${opts.inviterName} invited you to join their affiliate program on Materialized`,
    baseTemplate(body)
  );
}

// ── Referral (creator → brand PR contact) ────────────────────────────────────

export async function sendReferralEmail(opts: {
  prContactName: string;
  prContactEmail: string;
  creatorDisplayName: string;
  brandName: string;
  message?: string | null;
  signupUrl: string;
}): Promise<void> {
  const firstName = opts.prContactName.split(" ")[0];
  const body = `
    <h1>Hey ${firstName},</h1>
    <p>
      <strong>${opts.creatorDisplayName}</strong> thinks <strong>${opts.brandName}</strong> would be a
      great fit for Materialized, the platform that turns creator videos into fully shoppable,
      commission-tracked experiences.
    </p>
    ${opts.message ? `<p style="font-style:italic;border-left:3px solid #677A67;padding-left:14px;color:#444;">"${opts.message}"</p>` : ""}
    <p>
      Get started below to see how ${opts.brandName} can turn creator content into a new,
      fully tracked sales channel.
    </p>
    <div class="cta-wrap">
      <a href="${opts.signupUrl}" class="cta">Get Started with Materialized</a>
    </div>
    <p class="note">If you weren't expecting this email, you can safely ignore it.</p>
  `;
  await sendEmail(
    opts.prContactEmail,
    `${opts.creatorDisplayName} thinks ${opts.brandName} should be on Materialized`,
    baseTemplate(body)
  );
}

// ── Payout Executed (to the affiliate who got paid) ──────────────────────────

export async function sendPayoutExecutedEmail(opts: {
  affiliateName: string;
  affiliateEmail: string;
  amount: string;
  transferId: string;
  payoutId: string;
}): Promise<void> {
  const firstName = opts.affiliateName.split(" ")[0];
  const body = `
    <h1>You've been paid, ${firstName}!</h1>
    <p>
      Great news! Your Materialized affiliate payout has been processed and is on its way to
      your connected account.
    </p>
    <div class="video-box" style="text-align:center;">
      <p style="font-size:28px;font-weight:800;color:#202120;margin:0;">${opts.amount}</p>
      <p style="margin-top:4px;color:#677A67;font-weight:600;">Payout amount</p>
    </div>
    <div class="video-box">
      <p><strong>Payout reference:</strong> ${opts.payoutId}</p>
      <p style="margin-top:8px;"><strong>Transfer reference:</strong> ${opts.transferId}</p>
    </div>
    <p class="note">Funds are typically available in your account within a few business days, depending on your bank.</p>
  `;
  await sendEmail(
    opts.affiliateEmail,
    `Your Materialized payout of ${opts.amount} is on its way`,
    baseTemplate(body)
  );
}

// ── Commission Approved (to the affiliate) ───────────────────────────────────

export async function sendCommissionApprovedEmail(opts: {
  affiliateName: string;
  affiliateEmail: string;
  commissionAmount: string;
  saleAmount: string;
  commissionRate: string;
}): Promise<void> {
  const firstName = opts.affiliateName.split(" ")[0];
  const body = `
    <h1>Commission approved, ${firstName}!</h1>
    <p>
      One of your commissions on Materialized has been approved and is now eligible for payout.
      Here are the details:
    </p>
    <div class="video-box" style="text-align:center;">
      <p style="font-size:28px;font-weight:800;color:#202120;margin:0;">${opts.commissionAmount}</p>
      <p style="margin-top:4px;color:#677A67;font-weight:600;">Approved commission</p>
    </div>
    <div class="video-box">
      <p><strong>Sale amount:</strong> ${opts.saleAmount}</p>
      <p style="margin-top:8px;"><strong>Commission rate:</strong> ${opts.commissionRate}%</p>
    </div>
    <p>
      Approved commissions are batched and paid out to your connected account automatically. Keep up
      the great work!
    </p>
  `;
  await sendEmail(
    opts.affiliateEmail,
    `Your Materialized commission of ${opts.commissionAmount} has been approved`,
    baseTemplate(body)
  );
}

export function isEmailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

// ── Operations alerts ──────────────────────────────────────────────────────
/**
 * Infrastructure alarms (certificate expiry, host unreachable) for whoever
 * operates the platform. Exists because the client's marketing agency found
 * out about a certificate problem before we did — "we need to keep on top of
 * this always and forever", and forever is a cron job, not a person's memory.
 */
export async function sendOpsAlertEmail(opts: {
  to: string;
  subject: string;
  lines: string[];
}): Promise<void> {
  const items = opts.lines.map((l) => `<li style="margin-bottom:8px;">${l}</li>`).join("");
  const body = `
    <p style="margin-bottom:16px;"><strong>${opts.subject}</strong></p>
    <ul style="padding-left:18px;">${items}</ul>
    <p style="color:#888;font-size:12px;">Automated check from the MTRLZD scheduler.</p>
  `;
  await sendEmail(opts.to, `[MTRLZD ops] ${opts.subject}`, baseTemplate(body));
}

/** The Monday and Thursday snapshot (server/snapshotReport.ts writes it). */
export async function sendSnapshotEmail(to: string, subject: string, html: string): Promise<void> {
  await sendEmail(to, subject, html);
}

// ── Day-2 trial nurture ────────────────────────────────────────────────────
export interface TrialFollowupEmailOpts {
  to: string;
  brandDisplayName: string;
  /** Days left of the trial at send time, so the copy never overpromises. */
  trialDaysLeft: number;
  dashboardUrl: string;
}

/**
 * Sent once, 48 hours after a brand starts their free trial. The client's
 * brief, verbatim: it "explains as part of their free trial ... they can
 * integrate their existing Affiliate program and invite five Content
 * Creators to their account ... present their opportunity to integrate
 * creator marketing into their e-commerce and maximize their sales revenue
 * from video. This should be like icing on the cake."
 */
export function renderTrialFollowupEmailHtml(opts: TrialFollowupEmailOpts): string {
  const body = `
    <h1>You're set up, ${opts.brandDisplayName}. Now bring your creators</h1>
    <p>
      Two days in, and the best part of your trial is still ahead: as part of your
      free trial, for the next ${opts.trialDaysLeft} days you can put
      <strong>creator marketing</strong> to work on your own store.
    </p>
    <div style="background:#f7f7f5;border:1px solid #e8e8e8;border-radius:10px;padding:18px;margin:22px 0;">
      <p style="margin:0 0 10px;font-weight:700;color:#202120;">Included in your trial:</p>
      <p style="margin:0 0 8px;font-size:14px;color:#555;line-height:1.7;">
        <strong>Connect your existing affiliate program</strong>. Your current
        partners and commission terms carry straight over, and every click and sale
        from video is tracked back to the creator who made it.
      </p>
      <p style="margin:0;font-size:14px;color:#555;line-height:1.7;">
        <strong>Invite five content creators</strong> to your account. They tag your
        products in their videos, and their audiences shop what they see, on your
        site, at your prices.
      </p>
    </div>
    <p>
      Brands using creator video turn an audience's attention into store revenue
      without making a single ad. Your shelf is already in their videos, and this
      makes it shoppable.
    </p>
    <div class="cta-wrap">
      <a href="${opts.dashboardUrl}" class="cta">Invite Your Creators</a>
    </div>
    <p class="note">You're on a free trial with ${opts.trialDaysLeft} day${opts.trialDaysLeft === 1 ? "" : "s"} to go. No card on file, nothing charged.</p>
  `;
  return baseTemplate(body);
}

export async function sendTrialFollowupEmail(opts: TrialFollowupEmailOpts): Promise<void> {
  await sendEmail(
    opts.to,
    "Your trial's best feature: creators selling for you",
    renderTrialFollowupEmailHtml(opts),
  );
}
