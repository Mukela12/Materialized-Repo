/**
 * The editorial card (client, 10 Dec 2026: "Can we style the Default product
 * carousel as per the vid I edited yesterday?"). A serif title font sets each
 * product as its own dark card: photo across the top, brand in the serif,
 * name in italic. Every surface must agree: the embed, the script widget and
 * the font each one loads.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { CAROUSEL_DEFAULTS, sanitiseSettings } from "../../shared/carousel";
import { isEditorialFont, googleFontStylesheet, fontStack } from "../../shared/fonts";
import { embedCarouselCss, widgetInlineStyles, embedGoogleFontLinks } from "../../server/embedCarousel";

describe("the editorial card", () => {
  it("is the default, and only serif title fonts get it", () => {
    expect(isEditorialFont(CAROUSEL_DEFAULTS.titleFont)).toBe(true);
    for (const f of ["instrument-serif", "playfair", "lora"]) expect(isEditorialFont(f)).toBe(true);
    for (const f of ["system", "inter", "aileron", "custom:abc", "", null, undefined]) expect(isEditorialFont(f as any)).toBe(false);
  });

  it("survives sanitising, so the embed is allowed to use it", () => {
    expect(sanitiseSettings({ ...CAROUSEL_DEFAULTS }).titleFont).toBe("instrument-serif");
    expect(fontStack("instrument-serif")).toContain("'Instrument Serif'");
  });

  it("moves the panel from the dock onto each card, photo 4:5, name in italic", () => {
    const css = embedCarouselCss(CAROUSEL_DEFAULTS);
    expect(css).toMatch(/#carousel\{background:transparent;padding:0/);
    expect(css).toMatch(/\.product-card\{padding:0;overflow:hidden;border-radius:30px;background-color:rgba\(0, 0, 0, 0\.7\)/);
    expect(css).toMatch(/\.product-card \.thumb\{aspect-ratio:4\/5/);
    expect(css).toMatch(/\.product-name\{font-style:italic/);
    // Hover and press keep the card's own colour rather than the dock's tint.
    expect(css).toMatch(/\.product-card:hover,\.product-card:active\{background-color:rgba\(0, 0, 0, 0\.7\)\}/);
  });

  it("floats, as in the client's reel, without fighting the rise or the hover", () => {
    const css = embedCarouselCss(CAROUSEL_DEFAULTS);
    expect(css).toContain("mtz-float 4.8s ease-in-out .45s infinite");
    expect(css).toContain("@keyframes mtz-float{0%,100%{translate:0 0}50%{translate:0 -4px}}");
    expect(css).toMatch(/prefers-reduced-motion:reduce\)\{\.product-card\{animation:none\}/);
    // Only the editorial card floats.
    expect(embedCarouselCss({ ...CAROUSEL_DEFAULTS, titleFont: "system" })).not.toContain("mtz-float");
  });

  it("keeps a margin under a link card's last line, and never cuts a brand off", () => {
    expect(embedCarouselCss(CAROUSEL_DEFAULTS)).toContain(".product-card:not(:has(.buy-btn)){padding-bottom:var(--ed-pad)}");
    const routes = readFileSync("server/routes.ts", "utf8");
    expect(routes).toMatch(/function fitButtons\(\)\{\s*fitNames\(\);\s*fitBrands\(\);/);
    // Several words wrap to a second line before the brand shrinks hard.
    expect(routes).toContain('if((b.textContent||"").trim().indexOf(" ")>-1){');
    expect(routes).toContain('b.style.overflowWrap="anywhere"');
  });

  it("holds no second name line when the cards stack, and does in a row", () => {
    const lone = /stands alone[^\n]*\.product-name\{min-height:0\}/;
    expect(embedCarouselCss(CAROUSEL_DEFAULTS)).toMatch(lone);
    expect(embedCarouselCss({ ...CAROUSEL_DEFAULTS, position: "bottom" })).not.toMatch(lone);
  });

  it("leaves a sans title font with the dock and its spaced brand line", () => {
    const css = embedCarouselCss({ ...CAROUSEL_DEFAULTS, titleFont: "system" });
    expect(css).not.toMatch(/font-style:italic/);
    expect(css).not.toMatch(/#carousel\{background:transparent/);
  });

  it("is drawn by the script widget too", () => {
    const w = widgetInlineStyles(CAROUSEL_DEFAULTS);
    expect(w.container).not.toMatch(/background:/);
    expect(w.card).toMatch(/background:rgba\(0, 0, 0, 0\.7\);border-radius:30px/);
    expect(w.image).toMatch(/aspect-ratio:4\/5/);
    expect(w.name).toMatch(/font-style:italic/);
    expect(widgetInlineStyles({ ...CAROUSEL_DEFAULTS, titleFont: "system" }).name).not.toMatch(/italic/);
  });

  it("loads the Google font in the embed and the widget, and nothing for a local one", () => {
    expect(googleFontStylesheet("instrument-serif")).toBe("https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&display=swap");
    expect(googleFontStylesheet("aileron")).toBeNull();
    expect(googleFontStylesheet("custom:abc")).toBeNull();
    expect(embedGoogleFontLinks(CAROUSEL_DEFAULTS)).toContain('href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&display=swap"');
    expect(embedGoogleFontLinks({ ...CAROUSEL_DEFAULTS, titleFont: "aileron", buttonFont: "system" })).toBe("");
    const routes = readFileSync("server/routes.ts", "utf8");
    expect(routes).toContain("${embedGoogleFontLinks(carousel)}");
    expect(routes).toContain("var FONT_HREF=${JSON.stringify(widgetFontHref)};");
  });

  it("lets an unset brand kit column inherit the new default (0068)", () => {
    const m = readFileSync("migrations/0068_carousel_defaults_inherit.sql", "utf8");
    for (const c of ["default_position", "default_background_opacity", "default_corner_radius"]) {
      expect(m).toContain(`ALTER COLUMN ${c} DROP DEFAULT`);
    }
  });
});
