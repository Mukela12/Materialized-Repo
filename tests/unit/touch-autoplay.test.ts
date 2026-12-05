import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pickCentred } from '@/components/HoverPreview';

const src = (p: string) => readFileSync(p, 'utf8');

describe('Ten-second previews on phones, no play button (client, 5 Dec 2026)', () => {
  it('on a touch screen the preview nearest the middle plays, one at a time', () => {
    const items = [
      { id: 1, top: -200, height: 300, ratio: 0.33 }, // mostly scrolled past
      { id: 2, top: 150, height: 200, ratio: 1 },
      { id: 3, top: 420, height: 200, ratio: 1 },
    ];
    expect(pickCentred(items, 800)).toBe(3);
    expect(pickCentred(items, 500)).toBe(2);
    expect(pickCentred([{ id: 1, top: 700, height: 200, ratio: 0.5 }], 800)).toBeNull();
  });

  it('the touch preview is skipped with Data Saver and reduced motion, and cards grow only on hover', () => {
    const hp = src('client/src/components/HoverPreview.tsx');
    expect(hp).toMatch(/canHover\(\) \|\| reducedMotion\(\) \|\| saveData\(\)/);
    expect(hp).toMatch(/intent\.byHover === false/);
    expect(src('client/src/components/VideoCard.tsx')).toMatch(/preview\.byHover \? "z-10 scale-\[1\.08\]/);
  });

  it('the Toolkit video has no play button and previews on its own', () => {
    const tk = src('client/src/components/CreatorToolkit.tsx');
    expect(tk).not.toMatch(/<Play /);
    expect(tk).toMatch(/<InlinePreview videoUrl=\{src\} open=\{preview\.open\} \/>/);
  });

  it('library, wishlist and publisher dashboard thumbnails preview too', () => {
    for (const p of ['client/src/pages/brand-library.tsx', 'client/src/pages/affiliate-library.tsx', 'client/src/pages/wishlist.tsx']) {
      expect(src(p)).toMatch(/<PreviewCover videoUrl=/);
    }
    expect(src('client/src/pages/affiliate-dashboard.tsx')).toMatch(/<PreviewVideoCell/);
    expect(src('server/routes.ts')).toMatch(/thumbnailUrl: video\.thumbnailUrl, videoUrl: video\.videoUrl \}/);
  });
});
