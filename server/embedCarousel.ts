/**
 * Carousel styling for the embed.
 *
 * ── Why the embed is the surface that actually matters ───────────────────────
 * Every styling control the client asked for was built, saved and previewed —
 * and the embed ignored all of it. `/embed/:videoId` had the carousel pinned to
 * the bottom in hard-coded CSS, a hard-coded `#1351aa` button, and the word
 * "Buy" written into the JavaScript regardless of the label chosen.
 *
 * That is the one place a viewer ever sees a carousel. So a brand could set
 * their colors, watch the preview change, publish, and find their own site
 * showing the platform's default blue.
 *
 * ── Everything here is sanitised first ───────────────────────────────────────
 * These values are creator-controlled free text, and this CSS is served inside
 * a BRAND'S page. `sanitiseSettings` is what stands between a `text` column and
 * arbitrary CSS on somebody else's site — see tests/unit/carousel-sanitise.
 * Nothing in this file interpolates a value that has not been through it.
 */
import {
  sanitiseSettings, panelBackground, buttonBackground, buttonHoverTextColor, isStackedPosition,
  settingsFromBrandKit, applyOverride, type CarouselSettings,
} from "../shared/carousel";
import { fontStack } from "../shared/fonts";
import {
  isCustomFontKey, customFontId, fontFaceRule, type FontFormat,
} from "../shared/brandFonts";

/**
 * Resolve the settings for one video: base defaults, then the creator's brand
 * kit, then this video's override. Mirrors the precedence the editor previews.
 */
export function resolveEmbedSettings(
  brandKit: Record<string, any> | null | undefined,
  override: Record<string, any> | null | undefined,
): CarouselSettings {
  return sanitiseSettings(applyOverride(settingsFromBrandKit(brandKit), override));
}

/** Where the carousel strip sits, as CSS edges. */
function positionCss(s: CarouselSettings): string {
  // --edge is set by the player from the size of the video (fitPlayer).
  const gap = "var(--edge,12px)";
  const x = `calc(${gap} + ${s.positionOffsetX}px)`;
  const y = `calc(${gap} + ${s.positionOffsetY}px)`;
  const yUp = `calc(${gap} - ${s.positionOffsetY}px)`;
  const xIn = `calc(${gap} - ${s.positionOffsetX}px)`;

  /**
   * EVERY EDGE, EVERY TIME — including the ones this position does not anchor.
   *
   * This block is appended after the base #carousel rule, which sets bottom,
   * left AND right. Naming only the edges a position cares about left the
   * others in force, so the element ended up anchored to all four and stretched
   * to fill the whole video. "top-right" produced a full-frame panel; with
   * backgroundOpacity set that is a dark sheet over the footage, and with no
   * products in it yet, a large blank rectangle — which is exactly how the
   * client reported it: "blank container sits over the video".
   *
   * Top and bottom are a centred dock that is as wide as its products (30 Sep
   * 2026). They were a strip across the whole video, a slab that covered a
   * third of a landscape frame whatever was in it.
   */
  const dock = `left:calc(50% + ${s.positionOffsetX}px);right:auto;transform:translateX(-50%);width:max-content;max-width:calc(100% - 2 * ${gap})`;
  switch (s.position) {
    case "top":          return `top:${y};bottom:auto;${dock}`;
    case "bottom":       return `bottom:${yUp};top:auto;${dock}`;
    case "left":         return `left:${x};right:auto;top:50%;bottom:auto;transform:translateY(-50%);max-width:40%`;
    case "right":        return `right:${xIn};left:auto;top:50%;bottom:auto;transform:translateY(-50%);max-width:40%`;
    case "top-left":     return `top:${y};bottom:auto;left:${x};right:auto;transform:none;max-width:72%`;
    case "top-right":    return `top:${y};bottom:auto;right:${xIn};left:auto;transform:none;max-width:72%`;
    case "bottom-left":  return `bottom:${yUp};top:auto;left:${x};right:auto;transform:none;max-width:72%`;
    case "bottom-right": return `bottom:${yUp};top:auto;right:${xIn};left:auto;transform:none;max-width:72%`;
    default:             return `bottom:${yUp};top:auto;${dock}`;
  }
}

/**
 * The stylesheet for one video's carousel.
 *
 * Emitted as a block appended after the base rules, so it overrides them
 * without the base needing to know these settings exist. The base rules (in
 * the embed document) carry the design: glass dock, square product shots,
 * type hierarchy, motion. This block carries the creator's choices.
 */
export function embedCarouselCss(raw: CarouselSettings): string {
  const s = sanitiseSettings(raw);

  // The client's rule: anchored to a side there is no width to spare, so
  // products stack; anchored top or bottom they run side by side.
  const stacked = isStackedPosition(s.position);
  // A panel set fully transparent is a choice for no panel: no glass, no edge.
  const glass = s.backgroundOpacity > 0;
  // Hovered, the button takes its hover colour and a text colour that can be
  // read on it. When that flips the text (a white button that turns black on
  // a black panel), a hairline in the new text colour keeps the button's edge.
  const hoverText = buttonHoverTextColor(s);
  const hoverEdge = hoverText.toLowerCase() !== s.buttonTextColor.toLowerCase() ? ` box-shadow:inset 0 0 0 1px ${hoverText};` : "";

  return `
    #carousel{
      ${positionCss(s)};
      flex-direction:${stacked ? "column" : "row"};
      overflow-${stacked ? "y" : "x"}:auto;
      scroll-snap-type:${stacked ? "y" : "x"} proximity;
      /* Stretch, not bottom-aligned: every card in a row is the same height,
         so photos line up along the top and buttons along the bottom (a
         spacer in each card takes up the difference). Bottom-aligned, a card
         with a longer name sat higher than its neighbours. */
      align-items:stretch;
      ${stacked ? "max-height:78%;" : ""}
      background:${panelBackground(s)};
      border-radius:${s.cornerRadius}px;
      padding:var(--card-pad,6px);
      ${glass ? "-webkit-backdrop-filter:blur(18px) saturate(1.5);backdrop-filter:blur(18px) saturate(1.5);box-shadow:inset 0 0 0 1px rgba(255,255,255,.09),inset 0 1px 0 rgba(255,255,255,.16),0 1px 2px rgba(0,0,0,.34),0 18px 40px -18px rgba(0,0,0,.6);" : ""}
    }
    .product-card{ border-radius:${Math.max(0, s.cornerRadius - 4)}px; width:calc(var(--card-w,96px) * ${s.carouselWidth / 100}); }
    ${s.backgroundOpacity < 25 ? `/* Little or no panel: the text would sit straight on the footage and
       vanish on a bright frame, so each card carries its own frosted glass. */
    .product-card{ background:rgba(10,10,14,.4); -webkit-backdrop-filter:blur(14px) saturate(1.4); backdrop-filter:blur(14px) saturate(1.4); box-shadow:inset 0 0 0 1px rgba(255,255,255,.12),0 8px 24px -12px rgba(0,0,0,.5); }
    .product-card .product-name, .product-card .product-price, .product-card .product-brand, .product-card .aff-text{ text-shadow:0 1px 2px rgba(0,0,0,.35); }` : ""}
    .product-card .thumb{ border-radius:${Math.max(0, s.cornerRadius - 7)}px; ${s.showThumbnail ? "" : "display:none;"} }
    /* The arrow chip under the text takes the title's colour, and stands in
       for the one on the photo when photos are switched off. */
    .go-row{ color:${s.productTitleColor}; }
    /* The paid-link line had no colour of its own, so it took the page's
       black and all but vanished on a dark panel. It is a disclosure: it
       reads in the title's colour. */
    .product-card .aff-text, .end-row .aff-text{ color:${s.productTitleColor}; }
    ${s.showThumbnail ? "" : ".product-card .go-row{ display:flex; }"}
    ${s.showThumbnail ? "" : "/* No photo to carry the paid-link pill: say it in text. */ .product-card .aff-text{ display:block; }"}
    .product-name{
      color:${s.productTitleColor};
      font-family:${fontStack(s.titleFont)};
      font-size:calc(var(--card-name,11px) * ${s.titleFontSize / 100});
      ${s.showTitle ? "" : "display:none;"}
    }
    /* PRICE FOLLOWS THE PRODUCT TITLE, NOT THE BRAND TITLE.
       It was bound to brandTitleColor, so changing "Brand title color"
       recoloured the price and nothing else — the client reported exactly
       that. The price belongs to the product line; the brand name is its own
       element, styled below. */
    .product-price{
      color:${s.productTitleColor};
      font-size:calc(var(--card-price,10px) * ${s.priceFontSize / 100});
      ${s.showPrice ? "" : "display:none;"}
    }
    /* The brand name — what brandTitleColor is actually for. */
    .product-brand{
      color:${s.brandTitleColor};
      font-family:${fontStack(s.titleFont)};
      font-size:calc(var(--card-brand,8px) * ${s.titleFontSize / 100});
      ${s.showBrand ? "" : "display:none;"}
    }
    .buy-btn{
      background:${buttonBackground(s)};
      color:${s.buttonTextColor};
      border-radius:${s.buttonCornerRadius}px;
      font-family:${fontStack(s.buttonFont)};
      font-size:calc(var(--card-buy,9px) * ${s.buttonFontSize / 100});
      ${s.showButton ? "" : "display:none;"}
    }
    /* Hovered: the hover colour, with text that can still be read on it. A
       link card is one link, so hovering the card lights its button too. */
    .buy-btn:hover, .product-card:hover span.buy-btn, .end-row:hover .buy-btn{ background:${s.buttonHoverColor}; color:${hoverText};${hoverEdge} }
    /* ── The end-of-video list, when commerce is off ──────────────────────
       Its elements reuse .product-brand/.product-name/.product-price/.buy-btn
       above, so the client's show/hide toggles apply to BOTH places without
       being decided twice. Only the layout differs. */
    .end-thumb{ ${s.showThumbnail ? "" : "display:none;"} }
    /* Commerce off: nothing over the video during playback. The end-of-video
       list is rendered by the embed's own script, not by this rule. */
    ${s.commerceEnabled ? "" : "#carousel{display:none}"}
  `.replace(/\n\s+/g, "\n").trim();
}

/**
 * The same styling, as inline-style strings for the script embed.
 *
 * `/embed/:videoId/widget.js` builds its carousel in JavaScript with inline
 * styles rather than a stylesheet, so it could not use the CSS above — and it
 * was therefore a SECOND surface ignoring every setting. A brand using the
 * script tag rather than the iframe got the platform's defaults no matter what
 * they chose.
 *
 * Values come from the same sanitised object, so the two surfaces cannot
 * disagree about what a carousel looks like or differ in what they let through.
 */
export function widgetInlineStyles(raw: CarouselSettings) {
  const s = sanitiseSettings(raw);
  const stacked = isStackedPosition(s.position);
  const gap = "clamp(4px,2%,12px)";

  const edges = (() => {
    switch (s.position) {
      case "top":          return `top:${gap};left:${gap};right:${gap};justify-content:center;`;
      case "left":         return `left:${gap};top:50%;transform:translateY(-50%);max-width:38%;`;
      case "right":        return `right:${gap};top:50%;transform:translateY(-50%);max-width:38%;`;
      case "top-left":     return `top:${gap};left:${gap};max-width:70%;`;
      case "top-right":    return `top:${gap};right:${gap};max-width:70%;justify-content:flex-end;`;
      case "bottom-left":  return `bottom:${gap};left:${gap};max-width:70%;`;
      case "bottom-right": return `bottom:${gap};right:${gap};max-width:70%;justify-content:flex-end;`;
      default:             return `bottom:${gap};left:${gap};right:${gap};justify-content:center;`;
    }
  })();

  return {
    container:
      `position:absolute;${edges}display:${s.commerceEnabled ? "flex" : "none"};` +
      `flex-direction:${stacked ? "column" : "row"};gap:clamp(3px,1%,6px);` +
      `overflow-${stacked ? "y" : "x"}:auto;z-index:5;scrollbar-width:none;` +
      `background:${panelBackground(s)};border-radius:${s.cornerRadius}px;padding:4px;`,
    card:
      `flex:0 0 auto;background:transparent;padding:clamp(3px,1%,6px);` +
      `${stacked ? "width:100%;" : `width:calc(clamp(60px,20%,100px) * ${s.carouselWidth / 100});`}text-decoration:none;`,
    image: s.showThumbnail
      ? "width:100%;height:clamp(30px,8vw,60px);object-fit:cover;border-radius:clamp(4px,1%,6px)"
      : "display:none",
    name:
      `font-size:calc(clamp(7px,2%,10px) * ${s.titleFontSize / 100});font-weight:600;` +
      `color:${s.productTitleColor};font-family:${fontStack(s.titleFont)};margin-top:2px;` +
      `overflow:hidden;text-overflow:ellipsis;white-space:nowrap;` +
      `${s.showTitle ? "" : "display:none;"}`,
    price:
      `font-size:calc(9px * ${s.priceFontSize / 100});color:${s.productTitleColor};font-weight:700;` +
      `${s.showPrice ? "" : "display:none;"}`,
    brand:
      `font-size:calc(7px * ${s.titleFontSize / 100});color:${s.brandTitleColor};` +
      `text-transform:uppercase;letter-spacing:.04em;opacity:.85;` +
      `font-family:${fontStack(s.titleFont)};${s.showBrand ? "" : "display:none;"}`,
  };
}


/**
 * The @font-face rules a video's carousel needs.
 *
 * Without these the stylesheet references `font-family:'custom:<uuid>'`, the
 * browser has never heard of it, and the text falls back to system-ui — the
 * setting saving and doing nothing, which is the failure mode this project has
 * produced three times over. So the embed must declare the face, not just name
 * it.
 *
 * Only fonts actually referenced by these settings are emitted. A creator with
 * nine uploaded faces should not have all nine downloaded by every visitor to
 * a brand's page.
 */
export async function embedFontFaceCss(
  settings: CarouselSettings,
  lookup: (id: string) => Promise<{ fileUrl: string; format: string } | undefined>,
): Promise<string> {
  const keys = Array.from(new Set(
    [settings.buttonFont, settings.titleFont].filter(isCustomFontKey),
  ));
  if (keys.length === 0) return "";

  const rules: string[] = [];
  for (const key of keys) {
    const id = customFontId(key);
    if (!id) continue;
    const font = await lookup(id).catch(() => undefined);
    // A deleted font leaves the setting pointing at nothing. Emitting no rule
    // is correct: the text falls back rather than the page 404ing on a file.
    if (!font) continue;
    const rule = fontFaceRule(key, font.fileUrl, font.format as FontFormat);
    if (rule) rules.push(rule);
  }
  return rules.join("\n");
}
