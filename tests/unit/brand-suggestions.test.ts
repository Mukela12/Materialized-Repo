import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SUGGESTED_BRANDS, brandCompletion, brandKey, suggestedBrandsFor } from '../../shared/brandSuggestions';

describe('Featured Brands suggestions (client, 4 Dec 2026)', () => {
  it('has the client\'s 26 brands, each once', () => {
    expect(SUGGESTED_BRANDS).toHaveLength(26);
    expect(new Set(SUGGESTED_BRANDS.map(brandKey)).size).toBe(26);
  });

  it('matches names however they are typed', () => {
    expect(brandKey('Dolce Gabbana')).toBe(brandKey('Dolce & Gabbana'));
    expect(brandKey('Barnes and Noble')).toBe(brandKey('Barnes & Noble'));
    expect(brandKey('Zadig et Voltaire')).not.toBe('');
    expect(brandKey('RODE')).toBe(brandKey('RØDE'));
    expect(brandKey("sotheby's")).toBe(brandKey("Sotheby's"));
    expect(brandKey('  Miu  Miu ')).toBe('miumiu');
  });

  it('stops suggesting a brand once it is on MTRLZD', () => {
    const left = suggestedBrandsFor(['NIKE', 'Rode']);
    expect(left).not.toContain('Nike');
    expect(left).not.toContain('RØDE');
    expect(left).toContain('Prada');
    expect(left).toHaveLength(24);
  });

  it('completes from the start of a name, brands on MTRLZD first', () => {
    expect(brandCompletion('pra', ['Prada'])).toBe('da');
    expect(brandCompletion('Mi', ['Mindful Co', 'Miu Miu'])).toBe('ndful Co');
    expect(brandCompletion('', ['Prada'])).toBe('');
    expect(brandCompletion('xyz', ['Prada'])).toBe('');
    expect(brandCompletion('Prada', ['Prada'])).toBe('');
  });

  it('suggestions cannot be picked, and inviting goes to the standard form', () => {
    const modal = readFileSync('client/src/components/VideoUploadModal.tsx', 'utf8');
    expect(modal).toMatch(/key=\{`suggested-\$\{name\}`\} value=\{name\} keywords=\{\[SUGGESTED\]\} disabled/);
    // Brands on MTRLZD always rank above the washed-out suggestions.
    expect(modal).toMatch(/return suggested \? score \* 0\.01 : 0\.5 \+ score \* 0\.5;/);
    expect(modal).toMatch(/referralForm\.setValue\("brandName"/);
    expect(modal).toMatch(/setStep\("refer"\)/);
    const css = readFileSync('client/src/index.css', 'utf8');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.brand-beat i \{ animation: none; \} \}/);
  });
});
