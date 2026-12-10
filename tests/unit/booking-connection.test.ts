/**
 * A hotel's booking platform (server/bookingConnection.ts, a preview for admin
 * accounts) and in-video booking in the embed player.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("../../server/db", () => ({ db: {} }));
vi.mock("../../server/storage", () => ({ storage: {} }));

import { bookingConnectionInput, bookingPlatformLabel, BOOKING_PLATFORMS } from "../../shared/bookingConnection";
import { keyEnding, toView } from "../../server/bookingConnection";
import { encryptSecret } from "../../server/crypto";
import { buttonHoverTextColor, contrastRatio, CAROUSEL_DEFAULTS } from "../../shared/carousel";
import { embedCarouselCss } from "../../server/embedCarousel";

const read = (p: string) => readFileSync(join(__dirname, "../..", p), "utf8");
const ok = { platform: "synxis", propertyName: "Château de la Rivière", propertyId: "RC-48213", apiKey: "key_abcdefgh1234", bookingUrl: "https://book.example.com" };

describe("what a hotel may save", () => {
  it("takes a platform from the list, a name, an id, a key and an https address", () => {
    expect(bookingConnectionInput.safeParse(ok).success).toBe(true);
    expect(bookingConnectionInput.safeParse({ ...ok, bookingUrl: "" }).success).toBe(true);
    expect(bookingConnectionInput.safeParse({ ...ok, bookingUrl: undefined, apiKey: undefined }).success).toBe(true);
  });

  it("refuses a platform that is not on the list", () => {
    expect(bookingConnectionInput.safeParse({ ...ok, platform: "my-own" }).success).toBe(false);
    expect(BOOKING_PLATFORMS.map((p) => p.id)).toContain("other");
  });

  it("refuses a booking page that is not https, or is not an address at all", () => {
    for (const bookingUrl of ["http://book.example.com", "javascript:alert(1)", "book.example.com", "data:text/html,x"]) {
      expect(bookingConnectionInput.safeParse({ ...ok, bookingUrl }).success).toBe(false);
    }
  });

  it("refuses a property id with anything but letters, numbers, dots, dashes and colons", () => {
    for (const propertyId of ["", "RC 48213", "<script>", "a/b", "x'; drop table"]) {
      expect(bookingConnectionInput.safeParse({ ...ok, propertyId }).success).toBe(false);
    }
    expect(bookingConnectionInput.safeParse({ ...ok, propertyId: "hotel:FR.75-001" }).success).toBe(true);
  });

  it("trims what was typed and caps the lengths", () => {
    const r = bookingConnectionInput.parse({ ...ok, propertyName: "  Le Grand  ", propertyId: " A1 " });
    expect(r.propertyName).toBe("Le Grand");
    expect(r.propertyId).toBe("A1");
    expect(bookingConnectionInput.safeParse({ ...ok, propertyName: "x".repeat(121) }).success).toBe(false);
    expect(bookingConnectionInput.safeParse({ ...ok, apiKey: "k".repeat(401) }).success).toBe(false);
  });

  it("names the platform for the page", () => {
    expect(bookingPlatformLabel("d-edge")).toBe("D-EDGE");
    expect(bookingPlatformLabel("nope")).toBe("Booking platform");
  });
});

describe("what the browser is told", () => {
  const row = {
    id: "1", user_id: "u1", platform: "mews", property_name: "Le Grand", property_id: "A1",
    api_key: encryptSecret("dummy_key_NOTAREALKEY_9f3c"), booking_url: null, status: "saved", updated_at: "2026-12-02T10:00:00Z",
  };

  it("never the key: only its last four characters", () => {
    const v = toView(row);
    expect(v.keyEnding).toBe("9f3c");
    expect(JSON.stringify(v)).not.toContain("NOTAREALKEY");
    expect(Object.keys(v)).not.toContain("api_key");
    expect(Object.keys(v)).not.toContain("apiKey");
    expect(v).toMatchObject({ platform: "mews", platformLabel: "Mews", propertyName: "Le Grand", propertyId: "A1", bookingUrl: null, status: "saved" });
  });

  it("a short key shows nothing of itself", () => {
    expect(keyEnding("abc1234")).toBe("");
    expect(keyEnding("abcd1234")).toBe("1234");
  });

  it("an unknown status reads as saved, never as connected", () => {
    expect(toView({ ...row, status: "anything" }).status).toBe("saved");
    expect(toView({ ...row, status: "connected" }).status).toBe("connected");
  });
});

describe("it is a preview, gated on the server", () => {
  const src = read("server/bookingConnection.ts");
  it("every route asks for a signed-in admin before it reads or writes", () => {
    const routes = src.split("export function registerBookingConnectionRoutes")[1];
    const handlers = routes.split(/app\.(?:get|put|delete)\(/).slice(1);
    expect(handlers).toHaveLength(3);
    for (const h of handlers) {
      expect(h.indexOf("await previewUser(req, res)")).toBeGreaterThan(-1);
      expect(h.indexOf("await previewUser(req, res)")).toBeLessThan(h.indexOf("booking_connections"));
    }
    expect(src).toContain("if (!user?.isAdmin)");
  });

  it("the key is encrypted before it is stored", () => {
    expect(src).toContain("encryptSecret(key)");
    expect(src).not.toMatch(/values \([^)]*\$\{key\}/);
  });

  it("the page shows the card to admins only", () => {
    expect(read("client/src/pages/brand-inventory.tsx")).toContain("{me?.isAdmin && <BookingConnectCard />}");
  });
});

describe("the button's hover colours", () => {
  it("contrast is 21 between black and white, 1 for a colour with itself or a non-colour", () => {
    expect(Math.round(contrastRatio("#000000", "#FFFFFF"))).toBe(21);
    expect(contrastRatio("#1351aa", "#1351aa")).toBe(1);
    expect(contrastRatio("red", "#fff")).toBe(1);
    expect(Math.round(contrastRatio("#000", "#fff"))).toBe(21);
  });

  it("keeps the chosen text colour when it can still be read on the hover colour", () => {
    expect(buttonHoverTextColor({ buttonTextColor: "#FFFFFF", buttonHoverColor: "#0f3f85" })).toBe("#FFFFFF");
  });

  it("a black button that flicks to white gets black text, and the other way round", () => {
    expect(buttonHoverTextColor({ buttonTextColor: "#FFFFFF", buttonHoverColor: "#FFFFFF" })).toBe("#000000");
    expect(buttonHoverTextColor({ buttonTextColor: "#000000", buttonHoverColor: "#000000" })).toBe("#FFFFFF");
    expect(buttonHoverTextColor({ buttonTextColor: "#FFFFFF", buttonHoverColor: "#f5f0e6" })).toBe("#000000");
  });

  it("the embed's CSS sets the hover text with the hover background", () => {
    const css = embedCarouselCss({ ...CAROUSEL_DEFAULTS, buttonColor: "#000000", buttonTextColor: "#FFFFFF", buttonHoverColor: "#FFFFFF" });
    expect(css).toContain(".buy-btn:hover, .product-card:hover span.buy-btn, .end-row:hover .buy-btn{ background:#FFFFFF; color:#000000; box-shadow:inset 0 0 0 1px #000000; }");
  });

  it("a button whose text does not flip keeps its own edge", () => {
    // A dark hover colour under white text: nothing to flip. (The default
    // since 10 Dec 2026 hovers to white, which does flip; see above.)
    const s = { ...CAROUSEL_DEFAULTS, buttonHoverColor: "#0f3f85" };
    const css = embedCarouselCss(s);
    const rule = css.split(".end-row:hover .buy-btn{")[1].split("}")[0];
    expect(rule.toLowerCase()).toContain(`background:${s.buttonHoverColor.toLowerCase()}; color:${s.buttonTextColor.toLowerCase()};`);
    expect(rule).not.toContain("box-shadow");
  });
});

describe("in-video booking in the embed player", () => {
  const routes = read("server/routes.ts");
  it("only a hotel card with a link books in video", () => {
    expect(routes).toContain('booking: o.source === "wink" && !!o.productUrl,');
  });

  it("a small player, or a click meant for a new tab, keeps the plain link", () => {
    expect(routes).toContain("var BOOK_MIN_W=340,BOOK_MIN_H=440");
    expect(routes).toContain("if(p.booking&&!ev.metaKey&&!ev.ctrlKey&&!ev.shiftKey&&!ev.altKey&&ev.button===0&&canBookHere()){ev.preventDefault();openBook(p,a);}");
  });

  it("the panel says it is a paid link and offers the page in a new tab", () => {
    expect(routes).toContain('<span id="book-aff" title="Paid link: bookings through it earn a commission">Affiliate link</span>');
    expect(routes).toContain('<a id="book-out" target="_blank" rel="noopener">Open in a new tab</a>');
  });

  it("closing unloads the booking page and plays the video again", () => {
    const close = routes.split("function closeBook(){")[1].split("document.addEventListener")[0];
    expect(close).toContain('frame.src="about:blank"');
    expect(close).toContain("vid.play()");
  });

  it("the button grows only where there is a real pointer", () => {
    expect(routes).toContain("@media (hover:hover){.buy-btn:hover,.product-card:hover span.buy-btn{transform:scale(1.06)}}");
  });
});
