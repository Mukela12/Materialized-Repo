/**
 * What a product carousel looks like, and where its values come from.
 *
 * ── Why this is shared, and why it is one file ───────────────────────────────
 * The settings shape was declared twice — once in ProductCarouselEditor, once
 * in the Brand Kit page — with the mapping to and from the database written out
 * by hand in each. They drifted, as duplicated lists do: the Brand Kit preview
 * honoured two of the eight carousel positions, so choosing "bottom-right"
 * drew the carousel bottom-center. The setting saved correctly the whole time;
 * only the picture lied, and the client reasonably concluded the positioning
 * options did not exist.
 *
 * Adding a setting now means editing this file, the schema and the migration.
 * Nothing else needs to know the full list.
 *
 * ── The precedence rule ──────────────────────────────────────────────────────
 *   base defaults  ->  the user's brand kit  ->  this video's override
 * with NULL at any layer meaning "inherit from the one before". That is what
 * lets the client restyle a single video for a season without disturbing the
 * thirty others that use her defaults.
 */
import { BUTTON_LABEL_OPTIONS, CAROUSEL_POSITION_OPTIONS, FONT_OPTIONS } from "./schema";
import { isCustomFontKey } from "./brandFonts";

/** The font keys that may appear in a stylesheet. See sanitiseSettings. */
const FONT_KEYS = FONT_OPTIONS.map((f) => f.value) as readonly string[];

export type CarouselPosition = (typeof CAROUSEL_POSITION_OPTIONS)[number];
/** One of the ready-made labels. */
export type PresetButtonLabel = (typeof BUTTON_LABEL_OPTIONS)[number];
/**
 * The text on the buy button: a ready-made label, or the account's own text of
 * up to BUTTON_LABEL_MAX characters (client, 23 Nov 2026: 'a "Custom" (up to 9
 * characters) button text'). Always read it through safeButtonLabel.
 */
export type ButtonLabel = string;

/** The longest ready-made labels ("PRE ORDER", "APPLY NOW") are nine too. */
export const BUTTON_LABEL_MAX = 9;

export interface CarouselSettings {
  position: CarouselPosition;
  positionOffsetX: number;
  positionOffsetY: number;
  delayUntilEnd: boolean;

  /** The panel. */
  carouselBackgroundColor: string;
  backgroundOpacity: number;
  cornerRadius: number;

  /** The button. Its radius is deliberately NOT the panel's — see 0022. */
  buttonColor: string;
  buttonTextColor: string;
  buttonHoverColor: string;
  buttonOpacity: number;
  buttonCornerRadius: number;
  buttonLabel: ButtonLabel;

  /** Text. Both were previously locked to the theme's white. */
  brandTitleColor: string;
  productTitleColor: string;

  buttonFont: string;
  titleFont: string;
  titleFontSize: number;
  priceFontSize: number;
  buttonFontSize: number;

  showThumbnail: boolean;
  showButton: boolean;
  showPrice: boolean;
  /** The product name. */
  showTitle: boolean;
  /** The brand line above it. It shared showTitle until 10 Nov 2026. */
  showBrand: boolean;
  /** Card width as a % of the size the player picks for the video (60-160). */
  carouselWidth: number;

  /**
   * Sell during playback, or list the products at the end instead.
   * The client's "Enable Commerce / Disable Commerce" radio.
   */
  commerceEnabled: boolean;
}

/** The single source for what a carousel looks like before anyone styles it. */
export const CAROUSEL_DEFAULTS: CarouselSettings = {
  /*
   * The client's own reel, 9 Dec 2026 ("Can we style the Default product
   * carousel as per the vid I edited yesterday?", 10 Dec): one dark card at
   * the left of the frame as each product comes on screen, its photo across
   * the top, the brand in a narrow serif, the product name in italic, and a
   * dark grey BUY NOW pill. Her same message gave the exact values, applied
   * the same day: "Floating animation; 30px corners; button is #ffffff with
   * 50% opacity; container background color is #000000 with 70% opacity".
   * The float lives in the editorial card CSS (server/embedCarousel.ts).
   * Until then the default was a glass dock along the
   * bottom with a blue button (black panel at 55%, #1351aa, system font).
   * Only an account that saved its own Brand Kit, or a video with its own
   * style, keeps a different look: each saved value wins over these.
   */
  position: "left",
  positionOffsetX: 0,
  positionOffsetY: 0,
  delayUntilEnd: false,

  carouselBackgroundColor: "#000000",
  backgroundOpacity: 70,
  cornerRadius: 30,

  // A clear white pill: white at 50% over the dark card, white label.
  buttonColor: "#FFFFFF",
  buttonTextColor: "#FFFFFF",
  // Turns solid white on hover; buttonHoverTextColor turns the label black.
  buttonHoverColor: "#FFFFFF",
  buttonOpacity: 50,
  buttonCornerRadius: 999,
  buttonLabel: "BUY NOW",

  brandTitleColor: "#FFFFFF",
  productTitleColor: "#FFFFFF",

  buttonFont: "system",
  titleFont: "instrument-serif",
  titleFontSize: 100,
  priceFontSize: 100,
  buttonFontSize: 100,

  showThumbnail: true,
  showButton: true,
  showPrice: true,
  showTitle: true,
  showBrand: true,
  carouselWidth: 100,

  commerceEnabled: true,
};

/** Only the keys that exist on both a brand kit and a per-video override. */
const SHARED_KEYS = [
  "position", "cornerRadius", "backgroundOpacity",
  "showThumbnail", "showButton", "showPrice", "showTitle",
  "buttonLabel", "buttonFont", "buttonColor", "buttonTextColor",
  "carouselBackgroundColor", "buttonCornerRadius", "brandTitleColor",
  "productTitleColor", "buttonHoverColor", "buttonOpacity", "commerceEnabled",
  "showBrand", "carouselWidth",
  // 0057. These four had controls and no column, so they were shown, changed
  // and dropped on save.
  "titleFont", "titleFontSize", "priceFontSize", "buttonFontSize",
] as const;

/** Keys that only a per-video override carries. */
const OVERRIDE_ONLY_KEYS = ["positionOffsetX", "positionOffsetY", "delayUntilEnd"] as const;

/** `default`-prefixed name of a shared key, as stored on brand_kits. */
function defaultKey(key: string): string {
  return "default" + key.charAt(0).toUpperCase() + key.slice(1);
}

/**
 * Fold a brand kit row into settings. Anything unset on the row is left at the
 * base default rather than becoming null — a half-populated settings object is
 * how a color picker ends up rendering "undefined".
 */
export function settingsFromBrandKit(kit: Record<string, any> | null | undefined): CarouselSettings {
  const out: CarouselSettings = { ...CAROUSEL_DEFAULTS };
  if (!kit) return out;
  for (const key of SHARED_KEYS) {
    const v = kit[defaultKey(key)];
    if (v !== null && v !== undefined) (out as any)[key] = v;
  }
  return out;
}

/** Settings back into the `default*` columns, for saving a brand kit. */
export function brandKitFromSettings(s: CarouselSettings): Record<string, any> {
  const out: Record<string, any> = {};
  for (const key of SHARED_KEYS) out[defaultKey(key)] = (s as any)[key];
  return out;
}

/**
 * Apply a per-video override on top of settings.
 *
 * NULL means inherit — the whole point of the override table — so only values
 * that are actually set replace what came before.
 */
export function applyOverride(
  base: CarouselSettings,
  override: Record<string, any> | null | undefined,
): CarouselSettings {
  const out: CarouselSettings = { ...base };
  if (!override) return out;
  for (const key of [...SHARED_KEYS, ...OVERRIDE_ONLY_KEYS]) {
    const v = override[key];
    if (v !== null && v !== undefined) (out as any)[key] = v;
  }
  return out;
}

/**
 * The panel's background as a CSS color.
 *
 * Opacity is stored 0–100 separately from the hex so the two controls the
 * client asked for stay independent: changing the color must not reset the
 * transparency, and vice versa.
 */
export function panelBackground(s: Pick<CarouselSettings, "carouselBackgroundColor" | "backgroundOpacity">): string {
  return withAlpha(s.carouselBackgroundColor, s.backgroundOpacity);
}

/** The button's background, same treatment. */
export function buttonBackground(s: Pick<CarouselSettings, "buttonColor" | "buttonOpacity">): string {
  return withAlpha(s.buttonColor, s.buttonOpacity);
}

/**
 * `#rrggbb` + 0–100 -> `rgba(...)`.
 *
 * Handles #rgb and #rrggbb. Anything else is returned untouched rather than
 * mangled into `rgba(NaN,NaN,NaN)`, which renders as transparent black and
 * looks exactly like the carousel having disappeared.
 */
export function withAlpha(hex: string, opacityPct: number): string {
  const a = Math.min(100, Math.max(0, opacityPct)) / 100;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return hex;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Relative luminance of a hex colour, 0 (black) to 1 (white); null if it is not one. */
function luminance(hex: string): number | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  const lin = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** WCAG contrast between two hex colours, 1 to 21; 1 when either is not a colour. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  if (la == null || lb == null) return 1;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The button's text colour while it is hovered (client, 2 Dec 2026: the button
 * "grows and flicks color on-hover"). The chosen text colour stays when it can
 * still be read on the hover colour; a black button that turns white on hover
 * gets black text, so the label never disappears into the button.
 */
export function buttonHoverTextColor(s: Pick<CarouselSettings, "buttonTextColor" | "buttonHoverColor">): string {
  if (contrastRatio(s.buttonTextColor, s.buttonHoverColor) >= 3) return s.buttonTextColor;
  return contrastRatio("#000000", s.buttonHoverColor) >= contrastRatio("#FFFFFF", s.buttonHoverColor) ? "#000000" : "#FFFFFF";
}

/**
 * Does this position lay products side by side, or stack them?
 *
 * The client's rule: anchored top or bottom there is width to spare, so several
 * products sit next to each other; anchored to a side there is not, so they
 * stack. A side-by-side row pinned to the left edge would run the width of the
 * video and cover the thing being sold.
 */
export function isStackedPosition(position: CarouselPosition | string): boolean {
  return position === "left" || position === "right";
}

// ── Sanitising, for anywhere settings are interpolated into CSS or HTML ──────
//
// THE THREAT
//   Colors and fonts are free-text columns a creator controls. The embed is
//   server-rendered HTML served INSIDE A BRAND'S PAGE, so a value like
//       #fff;} #pay{display:none} .x{
//   would close the rule it sits in and write arbitrary CSS — hiding the
//   checkout, covering the video, or overlaying content on someone else's site.
//   Nothing about the storage path prevents that: the column is `text`, and the
//   admin screen is not the only way to write it.
//
//   So no value reaches a stylesheet without passing through here. Anything
//   that does not match its expected shape falls back to the default rather
//   than being escaped and emitted — an invalid color has no correct rendering
//   anyway, and a fallback is the only safe interpretation.

/** `#rgb` or `#rrggbb`, and nothing else. */
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** A color, or the given fallback if it is not one. */
export function safeColor(value: unknown, fallback: string): string {
  const v = typeof value === "string" ? value.trim() : "";
  return HEX.test(v) ? v : fallback;
}

/** A built-in font key, an uploaded font's `custom:<uuid>`, or the fallback. */
export function safeFontKey(value: unknown, fallback: string): string {
  if (isCustomFontKey(value)) return (value as string).trim();
  return safeEnum(value, FONT_KEYS, fallback);
}

/**
 * Everything that may NOT appear in custom button text. Allowed: digits,
 * spaces, . ! + - %, and letters (Latin with accents, Greek, Cyrillic, kana,
 * CJK, Hangul). Written as ranges because the build targets a level without
 * \p{L}. No quote, bracket, ampersand, slash or backslash is in the set.
 */
const NOT_LABEL_TEXT = /[^0-9A-Za-z .!+%\-\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0370-\u03FF\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g;

/**
 * The buy button's text: a ready-made label, or custom text.
 *
 * Custom text is letters, digits, spaces and . ! + - % only, in capitals (the
 * button is set in capitals everywhere it is drawn), at most BUTTON_LABEL_MAX
 * characters. Anything else is removed rather than escaped: this string is
 * written into the embed's script and into a brand's page, and none of the
 * characters that can close a string or a tag are in the allowed set. Text
 * with nothing left after cleaning falls back.
 */
export function safeButtonLabel(value: unknown, fallback: ButtonLabel): ButtonLabel {
  if (typeof value !== "string") return fallback;
  const preset = BUTTON_LABEL_OPTIONS.find((o) => o.toLowerCase() === value.trim().toLowerCase());
  if (preset) return preset;
  const cleaned = cleanButtonLabel(value).trim();
  return cleaned || fallback;
}

/**
 * Custom button text as the box holds it while someone types: the same
 * cleaning as safeButtonLabel, but a space at the end is kept (so "SHOP " can
 * become "SHOP NOW") and an empty box stays empty.
 */
export function cleanButtonLabel(value: string): string {
  const kept = value
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(NOT_LABEL_TEXT, "")
    .replace(/^ /, "")
    .toUpperCase();
  // Every allowed character is one UTF-16 unit, so this counts characters.
  return kept.slice(0, BUTTON_LABEL_MAX);
}

/** Is this the account's own text, not one of the ready-made labels? */
export function isCustomButtonLabel(value: unknown): boolean {
  return typeof value === "string"
    && !BUTTON_LABEL_OPTIONS.some((o) => o.toLowerCase() === value.trim().toLowerCase());
}

/** A whole number inside [min, max], or the fallback. */
export function safeInt(value: unknown, min: number, max: number, fallback: number): number {
  // `Number("")` and `Number(null)` are both 0, and 0 is finite — so an unset
  // value would sail through as a real zero. For backgroundOpacity that is an
  // invisible carousel, reached by leaving a field blank.
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string" && value.trim() === "") return fallback;
  if (typeof value === "boolean") return fallback;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** One of `allowed`, compared case-insensitively, or the fallback. */
export function safeEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const v = typeof value === "string" ? value.trim().toLowerCase() : "";
  return (allowed.find((a) => a.toLowerCase() === v) ?? fallback) as T;
}

/**
 * Every field validated against its own shape.
 *
 * Call this on anything read from the database before it is rendered. It is
 * deliberately total — it returns a complete settings object, so a caller
 * cannot forget one field and interpolate the raw value by accident.
 */
export function sanitiseSettings(raw: Partial<CarouselSettings> | null | undefined): CarouselSettings {
  const d = CAROUSEL_DEFAULTS;
  const r = raw ?? {};
  return {
    position: safeEnum(r.position, CAROUSEL_POSITION_OPTIONS, d.position),
    positionOffsetX: safeInt(r.positionOffsetX, -200, 200, d.positionOffsetX),
    positionOffsetY: safeInt(r.positionOffsetY, -200, 200, d.positionOffsetY),
    delayUntilEnd: typeof r.delayUntilEnd === "boolean" ? r.delayUntilEnd : d.delayUntilEnd,

    carouselBackgroundColor: safeColor(r.carouselBackgroundColor, d.carouselBackgroundColor),
    backgroundOpacity: safeInt(r.backgroundOpacity, 0, 100, d.backgroundOpacity),
    cornerRadius: safeInt(r.cornerRadius, 0, 80, d.cornerRadius),

    buttonColor: safeColor(r.buttonColor, d.buttonColor),
    buttonTextColor: safeColor(r.buttonTextColor, d.buttonTextColor),
    buttonHoverColor: safeColor(r.buttonHoverColor, d.buttonHoverColor),
    buttonOpacity: safeInt(r.buttonOpacity, 0, 100, d.buttonOpacity),
    buttonCornerRadius: safeInt(r.buttonCornerRadius, 0, 999, d.buttonCornerRadius),
    buttonLabel: safeButtonLabel(r.buttonLabel, d.buttonLabel),

    brandTitleColor: safeColor(r.brandTitleColor, d.brandTitleColor),
    productTitleColor: safeColor(r.productTitleColor, d.productTitleColor),

    /**
     * A built-in key, or an uploaded font's generated key.
     *
     * Never a raw family name: that string ends up inside `font-family:` and
     * closes on an apostrophe like any other. A built-in is checked against the
     * fixed list; an uploaded one is checked STRUCTURALLY, because this
     * function cannot reach the database — `custom:<uuid>` contains nothing
     * that can escape a CSS context, so it is safe to pass through even if it
     * names a font that has since been deleted.
     *
     * Without this branch an uploaded font would fail safeEnum and revert to
     * system-ui on every render — the setting saving, and doing nothing, which
     * is the failure this project keeps producing.
     */
    buttonFont: safeFontKey(r.buttonFont, d.buttonFont),
    titleFont: safeFontKey(r.titleFont, d.titleFont),
    titleFontSize: safeInt(r.titleFontSize, 50, 200, d.titleFontSize),
    priceFontSize: safeInt(r.priceFontSize, 50, 200, d.priceFontSize),
    buttonFontSize: safeInt(r.buttonFontSize, 50, 200, d.buttonFontSize),

    showThumbnail: typeof r.showThumbnail === "boolean" ? r.showThumbnail : d.showThumbnail,
    showButton: typeof r.showButton === "boolean" ? r.showButton : d.showButton,
    showPrice: typeof r.showPrice === "boolean" ? r.showPrice : d.showPrice,
    showTitle: typeof r.showTitle === "boolean" ? r.showTitle : d.showTitle,
    showBrand: typeof r.showBrand === "boolean" ? r.showBrand : d.showBrand,
    carouselWidth: safeInt(r.carouselWidth, 60, 160, d.carouselWidth),

    commerceEnabled: typeof r.commerceEnabled === "boolean" ? r.commerceEnabled : d.commerceEnabled,
  };
}

/**
 * What this video overrides, relative to the creator's defaults.
 *
 * ── Why a diff, and not just "save the settings" ─────────────────────────────
 * The client's intent: "Product Carousel Styling are Default settings for this
 * user and all of their videos. However, the user should have capabilities to
 * edit each unique video setting."
 *
 * Both halves matter. If editing one video wrote all eighteen fields as
 * overrides — which is what saving a whole settings object does — that video
 * would be permanently detached from the brand kit. She changes her palette for
 * a season, every video follows except the ones she once tweaked, and nothing
 * on screen explains why. The override table's nullable columns exist precisely
 * to avoid that: NULL means inherit.
 *
 * So only fields that actually DIFFER from the baseline are stored. Everything
 * else is explicitly NULLed, which also means unticking a change restores
 * inheritance rather than freezing the current value.
 */
export function overrideFromSettings(
  base: CarouselSettings,
  edited: CarouselSettings,
): Record<string, any> {
  const out: Record<string, any> = {};
  for (const key of [...SHARED_KEYS, ...OVERRIDE_ONLY_KEYS]) {
    const a = (base as any)[key];
    const b = (edited as any)[key];
    // Colors compare case-insensitively: a picker returns "#1F1B6D" for a
    // stored "#1f1b6d", and storing that as an override would detach the field
    // from the brand kit over a difference nobody can see.
    const same = typeof a === "string" && typeof b === "string"
      ? a.toLowerCase() === b.toLowerCase()
      : a === b;
    out[key] = same ? null : b;
  }
  return out;
}

/** Which fields this video overrides. For telling someone what is not inherited. */
export function overriddenKeys(override: Record<string, any> | null | undefined): string[] {
  if (!override) return [];
  return [...SHARED_KEYS, ...OVERRIDE_ONLY_KEYS].filter(
    (k) => override[k] !== null && override[k] !== undefined,
  );
}

/** An override that inherits everything — used to reset a video to the defaults. */
export function emptyOverride(): Record<string, any> {
  const out: Record<string, any> = {};
  for (const key of [...SHARED_KEYS, ...OVERRIDE_ONLY_KEYS]) out[key] = null;
  return out;
}
