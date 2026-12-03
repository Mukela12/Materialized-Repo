import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  winkConfig, isWinkSlug, winkBookingUrl, formatFromPrice, fromPriceLabel, winkImageUrl,
  hotelFromSearchResult, hotelFromDestination, cityFromDestination, hotelOverlayFields,
  talentRegistration, talentUrlName,
} from '../../server/integrations/wink/winkHotels';
import { creatorCustomizationId } from '../../server/integrations/wink/winkAccounts';
import { parsePriceToCents } from '../../server/inVideoCheckout';

const full = {
  WINK_CLIENT_ID: 'id', WINK_CLIENT_SECRET: 'secret',
  WINK_ACCOUNT_ID: 'acct', WINK_CUSTOMIZATION_ID: 'cust-123',
} as NodeJS.ProcessEnv;

describe('WINK config', () => {
  it('is off until all four values are set', () => {
    expect(winkConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(winkConfig({ ...full, WINK_CUSTOMIZATION_ID: ' ' })).toBeNull();
    expect(winkConfig(full)).not.toBeNull();
  });

  it('uses staging unless WINK_ENV is production', () => {
    expect(winkConfig(full)!.bookHost).toBe('https://staging-book.wink.travel');
    expect(winkConfig({ ...full, WINK_ENV: 'prod' })!.env).toBe('staging');
    const live = winkConfig({ ...full, WINK_ENV: 'production' })!;
    expect(live.bookHost).toBe('https://book.wink.travel');
    expect(live.partnerHost).toBe('partner.wink.travel:443');
    expect(live.tokenUrl).toBe('https://iam.wink.travel/oauth2/token');
  });
});

describe('booking link', () => {
  it('carries our customization id so WINK credits the booking', () => {
    const url = new URL(winkBookingUrl(winkConfig(full)!, 'traveligo-hotel-bangkok-thailand'));
    expect(url.origin).toBe('https://staging-book.wink.travel');
    expect(url.pathname).toBe('/hotel/traveligo-hotel-bangkok-thailand');
    expect(url.searchParams.get('cid')).toBe('cust-123');
  });

  it('only accepts WINK slugs', () => {
    expect(isWinkSlug('hotel-wink')).toBe(true);
    for (const bad of ['', 'a', '../admin', 'Hotel-Wink', 'x/y', 'a--b', '-a', 'a b', 'javascript:alert(1)', null, 5]) {
      expect(isWinkSlug(bad)).toBe(false);
    }
    expect(() => winkBookingUrl(winkConfig(full)!, '../x')).toThrow();
  });
});

describe('hotel cards from WINK search results', () => {
  const result = {
    urlName: 'hotel-wink', name: 'Hotel <b>Wink</b>', starRating: 5, commission: 0.1,
    heroImageUrl: 'https://staging-cdn.wink.travel/img/x?w={size}&f=jpg',
    city: { name: 'Bangkok' }, asLowAs: 450000,
    currency: { currencyCode: 'THB', currencyExponent: 2, fxQuotes: [{ currencyCode: 'USD', rate: '0.0315' }] },
  };

  it('converts to dollars with WINK\'s quote, rounding up', () => {
    // 4,500 THB x 0.0315 = 141.75 -> from $142
    expect(hotelFromSearchResult(result)!.fromPrice).toBe('from $142');
  });

  it('keeps the hotel currency when there is no USD quote', () => {
    expect(fromPriceLabel(90000, { currencyCode: 'THB', currencyExponent: 2, fxQuotes: [] })).toBe('from 900 THB');
    expect(fromPriceLabel(12000, { currencyCode: 'USD', currencyExponent: 2 })).toBe('from $120');
    expect(formatFromPrice(0, 'USD', 2)).toBeNull();
    expect(formatFromPrice(100, 'usd', 2)).toBeNull();
  });

  it('reads commission as a fraction and fills in the image width', () => {
    const h = hotelFromSearchResult(result)!;
    expect(h.commissionPct).toBe(10);
    expect(h.imageUrl).toBe('https://staging-cdn.wink.travel/img/x?w=640&f=jpg');
    expect(winkImageUrl('http://insecure.example/x.jpg')).toBeNull();
  });

  it('strips markup from names', () => {
    expect(hotelFromSearchResult(result)!.name).toBe('Hotel bWink/b');
  });

  it('skips results without a slug or name', () => {
    expect(hotelFromSearchResult({ ...result, urlName: 'Bad Slug' })).toBeNull();
    expect(hotelFromSearchResult({ ...result, name: '  ' })).toBeNull();
  });

  it('reads hotels and cities from Lookup', () => {
    const d = { type: 'DESTINATION_TYPE_PROPERTY', urlName: 'rakyim', name: 'RakYim', cityName: 'Bangkok', countryName: 'Thailand' };
    expect(hotelFromDestination(d)).toMatchObject({ urlName: 'rakyim', city: 'Bangkok', country: 'Thailand', imageUrl: null });
    expect(hotelFromDestination({ ...d, type: 'DESTINATION_TYPE_CITY' })).toBeNull();
    expect(cityFromDestination({ ...d, type: 'DESTINATION_TYPE_CITY', urlName: 'bangkok-thailand', name: 'Bangkok' }))
      .toEqual({ urlName: 'bangkok-thailand', name: 'Bangkok', country: 'Thailand' });
  });
});

describe('hotel carousel card', () => {
  const hotel = hotelFromSearchResult({
    urlName: 'hotel-wink', name: 'Hotel Wink', city: { name: 'Bangkok' }, asLowAs: 12000,
    currency: { currencyCode: 'USD', currencyExponent: 2 },
  })!;

  it('points at our redirect, not WINK, so the id stays on the server', () => {
    const f = hotelOverlayFields(hotel, 'https://www.mtrlzd.com/');
    expect(f.productUrl).toBe('https://www.mtrlzd.com/api/wink/book/hotel-wink');
    expect(f.productUrl).not.toContain('cid=');
    expect(f).toMatchObject({ buttonLabel: 'BOOK NOW', brandName: 'Bangkok', source: 'wink', price: 'from $120' });
  });

  it('is never chargeable in the video', () => {
    const f = hotelOverlayFields(hotel, 'https://www.mtrlzd.com');
    expect(f.priceCents).toBeNull();
    // and even the label would not parse as a price if it were re-derived
    expect(parsePriceToCents(f.price)).toBeNull();
  });
});

describe('vendored WINK protos', () => {
  it('are the three files the client loads, with the licence', () => {
    const dir = path.join(__dirname, '../../server/integrations/wink/proto');
    for (const f of ['partner_destination_lookup', 'partner_search', 'partner_common']) {
      expect(fs.existsSync(path.join(dir, `wink/partner/v1/${f}.proto`))).toBe(true);
    }
    expect(fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8')).toContain('Apache License');
  });
});

describe('creator WINK accounts', () => {
  const cfg = winkConfig(full)!;
  const creatorCid = '01a21861-92a1-75b0-8695-d814de264757';

  it('credits the booking to the creator when they have an account', () => {
    const url = new URL(winkBookingUrl(cfg, 'hotel-wink', creatorCid));
    expect(url.searchParams.get('cid')).toBe(creatorCid);
  });

  it('falls back to MTRLZD for no account or a malformed id', () => {
    for (const bad of [null, undefined, '', 'cust-999', '../x', `${creatorCid}&cid=evil`]) {
      expect(new URL(winkBookingUrl(cfg, 'hotel-wink', bad as any)).searchParams.get('cid')).toBe('cust-123');
    }
  });

  it('only uses an id from the same WINK site', () => {
    expect(creatorCustomizationId(cfg, { winkCustomizationId: creatorCid, winkEnv: 'staging' })).toBe(creatorCid);
    expect(creatorCustomizationId(cfg, { winkCustomizationId: creatorCid, winkEnv: 'production' })).toBeNull();
    expect(creatorCustomizationId(cfg, { winkCustomizationId: creatorCid, winkEnv: null })).toBeNull();
    expect(creatorCustomizationId(cfg, null)).toBeNull();
  });

  it('cards carry the video so the redirect knows whose account to credit', () => {
    const hotel = hotelFromSearchResult({ urlName: 'hotel-wink', name: 'Hotel Wink', city: { name: 'Bangkok' } })!;
    const f = hotelOverlayFields(hotel, 'https://www.mtrlzd.com', 'vid-1');
    expect(f.productUrl).toBe('https://www.mtrlzd.com/api/wink/book/hotel-wink?v=vid-1');
  });

  it('registers creators as INFLUENCER accounts with a unique WINK slug', () => {
    const reg = talentRegistration({ id: '6f1c2d3e-aaaa-bbbb-cccc-000000000000', displayName: 'Zoë Martín & Co!' });
    expect(reg).toMatchObject({ type: 'INFLUENCER', ownerType: 'INDIVIDUAL', name: 'Zoë Martín & Co!' });
    expect(reg.urlName).toBe('mtrlzd-zoe-martin-co-6f1c2d3e');
    expect(isWinkSlug(reg.urlName)).toBe(true);
    expect(talentUrlName('', 'abc')).toBe('mtrlzd-creator-abc');
    expect(isWinkSlug(talentUrlName('x'.repeat(200), '6f1c2d3e-aaaa'))).toBe(true);
  });
});

describe('hotel cards say they are paid links (WINK DPA s.9)', () => {
  const src = (f: string) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
  it('the iframe embed and the script widget both send the flag and draw the label', () => {
    const routes = src('server/routes.ts');
    // embed, widget and the downloadable clip
    expect(routes.match(/affiliate: o\.source === "wink"/g)?.length).toBe(3);
    expect(routes.match(/var AFF_LABEL="Affiliate"/g)?.length).toBe(2);
    // On the photo, sized from the photo, with a short form for small photos.
    expect(routes).toMatch(/\.product-card \.thumb\{container-type:inline-size\}/);
    expect(routes).toMatch(/@container \(max-width:63\.9px\)\{\.aff-tag \.aff-long\{display:none\}/);
    expect(routes).toMatch(/at\.className="aff-tag"/);
    // In text where there is no photo, and in the end-of-video list.
    expect(routes.match(/className="aff-text"/g)?.length).toBe(2);
    // The widget's own pill, and its text fallback when photos are off.
    expect(routes).toMatch(/at\.className="mtz-aff-tag"/);
    expect(routes).toMatch(/var NO_THUMB=\/display:none\/\.test\(WSTYLE\.image\)/);
  });
  it('photos switched off show the disclosure as text', async () => {
    const { embedCarouselCss } = await import('../../server/embedCarousel');
    const { CAROUSEL_DEFAULTS: DEFAULT_CAROUSEL_SETTINGS } = await import('../../shared/carousel');
    expect(embedCarouselCss({ ...DEFAULT_CAROUSEL_SETTINGS, showThumbnail: false })).toMatch(/\.product-card \.aff-text\{ display:block; \}/);
    // With photos on, the pill on the photo carries it and the text line stays hidden.
    const withPhotos = embedCarouselCss({ ...DEFAULT_CAROUSEL_SETTINGS, showThumbnail: true });
    expect(withPhotos).not.toMatch(/aff-text\{ display:block/);
    // Either way the line reads in the title's colour, not the page's black.
    expect(withPhotos).toMatch(/\.product-card \.aff-text, \.end-row \.aff-text\{ color:#FFFFFF; \}/);
  });
  it('a link-only card shows that it opens (4 Dec 2026)', async () => {
    const routes = src('server/routes.ts');
    // The arrow chip goes on cards with a link and no button of their own.
    expect(routes).toMatch(/if\(p\.productUrl&&!p\.buyable&&!p\.linkButton\)\{\s*a\.classList\.add\("go-card"\)/);
    // It is decoration for the link the card already is, so it is hidden from screen readers.
    expect(routes).toMatch(/g\.className="go-chip";g\.setAttribute\("aria-hidden","true"\)/);
    // The press state and the two beats are for touch screens only, and reduced motion stills them.
    expect(routes).toMatch(/@media \(hover:none\)\{[^}]*\.product-card:active\{/);
    expect(routes).toMatch(/prefers-reduced-motion:reduce\)\{\.product-card,#carousel,\.go-chip\{animation:none\}/);
    const { embedCarouselCss } = await import('../../server/embedCarousel');
    const { CAROUSEL_DEFAULTS: DEFAULT_CAROUSEL_SETTINGS } = await import('../../shared/carousel');
    // Photos off: the chip under the text stands in for the one on the photo.
    expect(embedCarouselCss({ ...DEFAULT_CAROUSEL_SETTINGS, showThumbnail: false })).toMatch(/\.product-card \.go-row\{ display:flex; \}/);
    expect(embedCarouselCss({ ...DEFAULT_CAROUSEL_SETTINGS, showThumbnail: true })).not.toMatch(/\.product-card \.go-row\{ display:flex; \}/);
  });
  it('button labels are fitted to their button', () => {
    const routes = src('server/routes.ts');
    expect(routes).toMatch(/function fitButtons\(\)/);
    expect(routes).toMatch(/new ResizeObserver\(function\(\)\{fitButtons\(\);updateFades\(\);\}\)\.observe\(carousel\)/);
    // Long words in names are fitted before they would be split.
    expect(routes).toMatch(/function fitNames\(\)/);
  });
  it('the in-app player marks WINK cards and shows a "from" price as written', () => {
    expect(src('client/src/components/VideoPlayerWithCarousel.tsx')).toMatch(/affiliate: o\.source === "wink"/);
    const carousel = src('client/src/components/VideoProductCarousel.tsx');
    expect(carousel).toMatch(/item\.affiliate &&/);
    expect(carousel).toMatch(/\{priceLabel\(item\.product\.price\)\}/);
  });
});
