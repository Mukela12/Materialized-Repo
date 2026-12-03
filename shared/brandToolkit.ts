/**
 * The Brand Toolkit on the brand homepage (client, 3 Dec 2026: "when he jumps
 * in as a brand he can see the brand's toolkit ... and maybe if we even had a
 * card that said coming soon"). Up to four partner tool cards, like the
 * Creator Toolkit's, with one difference: a card can be marked "Coming soon",
 * which shows it with its picture, name and line and nothing to press.
 *
 * Admin edits it in Admin > Homepage; server/brandToolkit.ts stores it as one
 * more site_content row. Nothing here is locked: brands are paying accounts.
 */
import { z } from "zod";
import { toolCardSchema, type ToolCard } from "./creatorToolkit";

export const BRAND_TOOL_SLOTS = 4;

export const brandToolSchema = toolCardSchema.extend({
  /** Announced, not open yet: shown without a link, a video or a code. */
  comingSoon: z.boolean().default(false),
});
export type BrandTool = z.infer<typeof brandToolSchema>;

export const brandToolkitSchema = z.object({
  tools: z.array(brandToolSchema).length(BRAND_TOOL_SLOTS),
});
export type BrandToolkit = z.infer<typeof brandToolkitSchema>;

const emptyTool: BrandTool = {
  enabled: false, name: "", tagline: "", videoUrl: "", posterUrl: "", hoverText: "", ctaLabel: "Sign up", linkUrl: "", voucherCode: "", comingSoon: false,
};

/**
 * What shows before admin has edited anything: one "Coming soon" card for the
 * brief and search of series and films (proposed 24 Nov 2026), under the
 * partner's name (client, 3 Dec 2026: "we can add the name").
 */
export const DEFAULT_BRAND_TOOLKIT: BrandToolkit = {
  tools: [
    { ...emptyTool },
    { ...emptyTool },
    { ...emptyTool },
    {
      ...emptyTool,
      enabled: true,
      comingSoon: true,
      name: "Twisted Mirror TV",
      tagline: "Brief & Search: find series and films in production, and brief the producer to place your products before they shoot.",
      hoverText: "Product placement in high-value series and films",
    },
  ],
};

/**
 * A card is shown when it is switched on and has a name, and either a link
 * to send people to or the "Coming soon" mark.
 */
export function brandToolIsLive(t: BrandTool): boolean {
  return t.enabled && t.name.trim() !== "" && (t.comingSoon || t.linkUrl.trim() !== "");
}

/** A "Coming soon" card as a viewer gets it: nothing that could be opened or used. */
export function comingSoonTool<T extends ToolCard>(t: T): T {
  return { ...t, videoUrl: "", linkUrl: "", voucherCode: "" };
}

/** A Creator Toolkit card copied into a Brand Toolkit slot (Admin > Homepage). */
export function fromCreatorTool(t: ToolCard): BrandTool {
  return { ...t, comingSoon: false };
}
