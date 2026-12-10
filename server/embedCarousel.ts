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
import { fontStack, isEditorialFont, googleFontStylesheet } from "../shared/fonts";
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
    ${isEditorialFont(s.titleFont) ? editorialCardCss(s) : ""}
  `.replace(/\n\s+/g, "\n").trim();
}

/**
 * The editorial card, for a serif title font (client, 10 Dec 2026: "Can we
 * style the Default product carousel as per the vid I edited yesterday?").
 *
 * Her reel draws each product as its own dark card: the photo across the top,
 * edge to edge, a little taller than wide, then the brand in the serif, the
 * product name in its italic, the price, and the button inset at the foot.
 * So the panel moves from the dock onto each card, and the dock itself is only
 * the column the cards stand in. The panel colour, opacity and corners are the
 * same settings as before; they now style the card.
 */
function editorialCardCss(s: CarouselSettings): string {
  const panel = panelBackground(s);
  const glass = s.backgroundOpacity > 0
    ? "-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08),0 16px 34px -16px rgba(0,0,0,.6);"
    : "";
  const serif = fontStack(s.titleFont);
  return `
    #carousel{background:transparent;padding:0;border-radius:0;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;gap:calc(var(--gap,6px) + 2px);--ed-pad:calc(var(--card-pad,6px) + 2px)}
    .product-card{padding:0;overflow:hidden;border-radius:${s.cornerRadius}px;background-color:${panel};${glass}}
    /* The card is the panel, so hover and press must not repaint it. */
    .product-card:hover,.product-card:active{background-color:${panel}}
    .product-card:active{filter:brightness(1.15)}
    .product-card .thumb{aspect-ratio:4/5;border-radius:0;background:rgba(255,255,255,.06)}
    .product-card .thumb::after{display:none}
    .product-card .product-brand,.product-card .product-name,.product-card .product-price,.product-card .aff-text,.product-card .go-row{padding-left:var(--ed-pad);padding-right:var(--ed-pad)}
    .product-brand{font-weight:400;letter-spacing:.01em;opacity:1;line-height:1.1;font-size:calc(var(--card-name,11px) * 1.32 * ${s.titleFontSize / 100})}
    .product-card .product-brand{margin-top:var(--ed-pad)}
    .product-name{font-style:italic;font-weight:400;letter-spacing:0;line-height:1.12;min-height:2.24em;font-size:calc(var(--card-name,11px) * 1.08 * ${s.titleFontSize / 100})}
    .product-card .product-name{margin-top:2px}
    ${isStackedPosition(s.position) ? "/* Stacked, each card stands alone: no second line held for alignment. */ .product-name{min-height:0}" : ""}
    .product-price{font-family:${serif};font-weight:400;opacity:1;letter-spacing:0;font-size:calc(var(--card-price,10px) * 1.12 * ${s.priceFontSize / 100})}
    .product-card .product-price{margin-top:3px}
    .product-card .buy-btn{width:auto;margin:0 var(--ed-pad) var(--ed-pad);letter-spacing:.16em;box-shadow:none}
    /* A link card has no button to sit on: the card itself keeps the margin,
       or its last line touches the bottom edge. */
    .product-card:not(:has(.buy-btn)){padding-bottom:var(--ed-pad)}
    /* Floating, as in the client's reel: each card drifts a few pixels up and
       back. It moves translate, not transform, so it adds to the arrival rise
       and the hover grow instead of replacing them. */
    .product-card{animation:mtz-rise .45s cubic-bezier(.2,.8,.2,1) backwards,mtz-float 4.8s ease-in-out .45s infinite}
    .product-card:nth-child(2n){animation-duration:.45s,5.6s}
    @keyframes mtz-float{0%,100%{translate:0 0}50%{translate:0 -4px}}
    @media (prefers-reduced-motion:reduce){.product-card{animation:none}}
    .end-row .product-brand{margin-top:0}
    .end-row .product-name{min-height:0}
  `;
}

/**
 * The <link> tags for the Google-hosted fonts this carousel uses. The embed is
 * a bare document on a brand's page, so nothing else loads them; the font
 * stack's fallback covers the moment before they arrive.
 */
export function embedGoogleFontLinks(raw: CarouselSettings): string {
  const s = sanitiseSettings(raw);
  const hrefs = Array.from(new Set(
    [s.titleFont, s.buttonFont].map((f) => googleFontStylesheet(f)).filter((h): h is string => !!h),
  ));
  if (hrefs.length === 0) return "";
  return [
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    ...hrefs.map((h) => `<link rel="stylesheet" href="${h.replace(/"/g, "")}">`),
  ].join("\n  ");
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

  if (isEditorialFont(s.titleFont)) {
    // The editorial card (editorialCardCss above), in inline styles: the
    // panel on each card, the photo across its top, serif brand, italic name.
    const serif = fontStack(s.titleFont);
    const text = "padding:0 clamp(4px,1.4%,8px);";
    return {
      container:
        `position:absolute;${edges}display:${s.commerceEnabled ? "flex" : "none"};` +
        `flex-direction:${stacked ? "column" : "row"};gap:clamp(4px,1.2%,8px);` +
        `overflow-${stacked ? "y" : "x"}:auto;z-index:5;scrollbar-width:none;`,
      card:
        `flex:0 0 auto;display:block;overflow:hidden;background:${panelBackground(s)};border-radius:${s.cornerRadius}px;` +
        `padding:0 0 clamp(4px,1.4%,8px);` +
        `${stacked ? "width:100%;" : `width:calc(clamp(60px,20%,100px) * ${s.carouselWidth / 100});`}text-decoration:none;`,
      image: s.showThumbnail
        ? "width:100%;aspect-ratio:4/5;height:auto;object-fit:cover;display:block;border-radius:0"
        : "display:none",
      name:
        `font-size:calc(clamp(7px,2%,10px) * 1.08 * ${s.titleFontSize / 100});font-weight:400;font-style:italic;` +
        `color:${s.productTitleColor};font-family:${serif};margin-top:2px;line-height:1.12;${text}` +
        `overflow:hidden;text-overflow:ellipsis;white-space:nowrap;` +
        `${s.showTitle ? "" : "display:none;"}`,
      price:
        `font-size:calc(9px * 1.12 * ${s.priceFontSize / 100});color:${s.productTitleColor};font-weight:400;` +
        `font-family:${serif};margin-top:2px;${text}${s.showPrice ? "" : "display:none;"}`,
      brand:
        `font-size:calc(clamp(7px,2%,10px) * 1.32 * ${s.titleFontSize / 100});color:${s.brandTitleColor};` +
        `text-transform:uppercase;letter-spacing:.01em;line-height:1.1;margin-top:clamp(4px,1.4%,8px);${text}` +
        `font-family:${serif};${s.showBrand ? "" : "display:none;"}`,
    };
  }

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
