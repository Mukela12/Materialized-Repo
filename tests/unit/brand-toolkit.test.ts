import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  BRAND_TOOL_SLOTS, DEFAULT_BRAND_TOOLKIT, brandToolkitSchema, brandToolIsLive, comingSoonTool, fromCreatorTool, type BrandTool,
} from '../../shared/brandToolkit';
import { brandToolkitView, brandToolTarget } from '../../server/brandToolkit';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '../..', p), 'utf8');

const tool = (over: Partial<BrandTool> = {}): BrandTool => ({
  enabled: true, name: 'CHIRP', tagline: 'Find customers', videoUrl: 'https://cdn.example.com/a.mp4', posterUrl: 'https://cdn.example.com/a.jpg',
  hoverText: '', ctaLabel: 'Sign up', linkUrl: 'https://partner.example.com/?ref=mtrlzd', voucherCode: 'MTRLZD20', comingSoon: false, ...over,
});
const kit = (...tools: BrandTool[]) => {
  const t = structuredClone(DEFAULT_BRAND_TOOLKIT);
  t.tools = t.tools.map((x) => ({ ...x, enabled: false }));
  tools.forEach((x, i) => { t.tools[i] = x; });
  return t;
};

describe('Brand Toolkit content', () => {
  it('the defaults are valid: four slots, one coming soon card with nothing to open', () => {
    expect(brandToolkitSchema.safeParse(DEFAULT_BRAND_TOOLKIT).success).toBe(true);
    expect(DEFAULT_BRAND_TOOLKIT.tools).toHaveLength(BRAND_TOOL_SLOTS);
    const live = DEFAULT_BRAND_TOOLKIT.tools.filter(brandToolIsLive);
    expect(live).toHaveLength(1);
    expect(live[0].comingSoon).toBe(true);
    expect(live[0].linkUrl).toBe('');
    expect(live[0].name).toBe('Twisted Mirror TV');
    expect(live[0].tagline.length).toBeLessThanOrEqual(160);
  });

  it('an open card needs a name and a link; a coming soon card needs only a name', () => {
    expect(brandToolIsLive(tool())).toBe(true);
    expect(brandToolIsLive(tool({ linkUrl: '' }))).toBe(false);
    expect(brandToolIsLive(tool({ name: '  ' }))).toBe(false);
    expect(brandToolIsLive(tool({ enabled: false }))).toBe(false);
    expect(brandToolIsLive(tool({ comingSoon: true, linkUrl: '' }))).toBe(true);
    expect(brandToolIsLive(tool({ comingSoon: true, name: '' }))).toBe(false);
  });

  it('links must be https, and the number of slots is fixed', () => {
    const bad = kit(tool({ linkUrl: 'javascript:alert(1)' }));
    expect(brandToolkitSchema.safeParse(bad).success).toBe(false);
    bad.tools[0].linkUrl = 'http://x.com';
    expect(brandToolkitSchema.safeParse(bad).success).toBe(false);
    const short = { tools: DEFAULT_BRAND_TOOLKIT.tools.slice(0, 3) };
    expect(brandToolkitSchema.safeParse(short).success).toBe(false);
  });

  it('content saved without the coming soon mark reads as an open card', () => {
    const saved = { tools: DEFAULT_BRAND_TOOLKIT.tools.map(({ comingSoon: _c, ...rest }) => rest) };
    const parsed = brandToolkitSchema.parse(saved);
    expect(parsed.tools.every((t) => t.comingSoon === false)).toBe(true);
  });

  it('a card copied from the Creator Toolkit keeps everything and is open', () => {
    const { comingSoon: _c, ...creator } = tool();
    expect(fromCreatorTool(creator)).toEqual(tool());
  });
});

describe('what a brand is sent', () => {
  it('only live cards, each with its slot', () => {
    const v = brandToolkitView(kit(tool({ enabled: false }), tool({ name: 'Shooting Draft' }), tool({ linkUrl: '' })));
    expect(v.tools.map((t) => [t.slot, t.name])).toEqual([[1, 'Shooting Draft']]);
  });

  it('a coming soon card is sent without its link, video or code, whatever was typed', () => {
    const v = brandToolkitView(kit(tool({ comingSoon: true })));
    expect(v.tools).toHaveLength(1);
    expect(v.tools[0]).toMatchObject({ comingSoon: true, name: 'CHIRP', linkUrl: '', videoUrl: '', voucherCode: '' });
    expect(v.tools[0].posterUrl).toBe('https://cdn.example.com/a.jpg');
    expect(comingSoonTool(tool()).tagline).toBe('Find customers');
  });

  it('the default toolkit shows the Brief & Search card under its partner name', () => {
    const v = brandToolkitView(DEFAULT_BRAND_TOOLKIT);
    expect(v.tools.map((t) => t.name)).toEqual(['Twisted Mirror TV']);
    expect(v.tools[0].tagline).toMatch(/^Brief & Search/);
  });
});

describe('where a click goes', () => {
  const t = kit(tool(), tool({ comingSoon: true }), tool({ enabled: false }));
  it('an open card goes to its saved link', () => {
    expect(brandToolTarget(t, 0)).toEqual({ name: 'CHIRP', linkUrl: 'https://partner.example.com/?ref=mtrlzd' });
  });
  it('a coming soon card, a hidden card and an empty slot go nowhere', () => {
    expect(brandToolTarget(t, 1)).toBeNull();
    expect(brandToolTarget(t, 2)).toBeNull();
    expect(brandToolTarget(t, 3)).toBeNull();
  });
  it('anything that is not a slot goes nowhere', () => {
    for (const s of [-1, BRAND_TOOL_SLOTS, 1.5, NaN, Infinity]) expect(brandToolTarget(t, s)).toBeNull();
  });
});

describe('wiring', () => {
  const routes = read('server/routes.ts');
  it('the brand homepage shows it and Admin > Homepage edits it', () => {
    expect(read('client/src/pages/brand-dashboard.tsx')).toContain('<BrandToolkit />');
    expect(read('client/src/pages/admin-pipeline.tsx')).toContain('<AdminBrandToolkit />');
  });
  it('reading needs a session and saving needs an admin', () => {
    expect(routes).toMatch(/app\.get\("\/api\/brand-toolkit", async[\s\S]{0,200}Authentication required/);
    expect(routes).toContain('app.get("/api/admin/brand-toolkit", requireAdmin');
    expect(routes).toContain('app.put("/api/admin/brand-toolkit", requireAdmin');
  });
  it('brand clicks are counted apart from creator clicks', () => {
    expect(read('server/brandToolkit.ts')).toMatch(/insert into toolkit_clicks[\s\S]{0,160}'brand'/);
    expect(read('server/brandToolkit.ts')).toContain("where audience = 'brand'");
    expect(read('server/creatorToolkit.ts')).toContain("where audience = 'creator'");
    expect(read('migrations/0066_brand_toolkit.sql')).toMatch(/ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'creator'/);
  });
  it('no emoji in the brand cards', () => {
    for (const f of ['client/src/components/BrandToolkit.tsx', 'client/src/components/AdminBrandToolkit.tsx', 'shared/brandToolkit.ts']) {
      expect(read(f)).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    }
  });
});
