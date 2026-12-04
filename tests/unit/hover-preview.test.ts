import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PREVIEW_SECONDS, popBox, previewPoster } from '@/components/HoverPreview';
import { CATEGORY_CHIP } from '@/lib/categoryColors';
import { videoRow } from '../../server/creatorDashboard';

const src = (p: string) => readFileSync(p, 'utf8');
const view = { width: 1440, height: 900 };

describe('Hover previews and the 4 Dec 2026 polish (client, 4 Dec 2026)', () => {
  it('plays for ten seconds', () => {
    expect(PREVIEW_SECONDS).toBe(10);
    const s = src('client/src/components/HoverPreview.tsx');
    expect(s).toMatch(/PREVIEW_SECONDS \* 1000/);
    // Muted, inline and looped, so a short clip fills the ten seconds.
    expect(s).toMatch(/muted\s+playsInline\s+loop/);
    // Only for a real mouse; a touch screen keeps the tap.
    expect(s).toMatch(/e\.pointerType !== "mouse" \|\| !canHover\(\)/);
  });

  it('grows the small thumbnail into a large preview that stays on screen', () => {
    const thumb = { left: 329, top: 460, width: 44, height: 44 };
    const tall = popBox(thumb, 9 / 16, view);
    expect(tall.width).toBe(300);
    expect(tall.height).toBeCloseTo(533.3, 0);
    expect(tall.from).toBeCloseTo(44 / 300, 3);
    // Centred on the thumbnail.
    expect(tall.left + tall.originX).toBeCloseTo(351, 3);
    // Kept inside the window.
    const corner = popBox({ left: 2, top: 880, width: 44, height: 44 }, 16 / 9, view);
    expect(corner.left).toBeGreaterThanOrEqual(12);
    expect(corner.top + corner.height).toBeLessThanOrEqual(view.height - 12);
    // A short window caps the height and keeps the shape.
    const short = popBox(thumb, 9 / 16, { width: 1440, height: 500 });
    expect(short.height).toBe(350);
    expect(short.width / short.height).toBeCloseTo(9 / 16, 3);
  });

  it('falls back to a frame of the video when there is no stored thumbnail', () => {
    expect(previewPoster('https://x/t.jpg', null)).toBe('https://x/t.jpg');
    expect(previewPoster(null, 'https://res.cloudinary.com/d/video/upload/v1/a.mp4')).toMatch(/so_1/);
  });

  it('dashboard rows carry the video so they can preview', () => {
    const row = videoRow({ id: 'a', title: 'A', thumbnail_url: null, video_url: 'https://x/a.mp4', categories: null, status: 'published', created_at: null }, undefined);
    expect(row.videoUrl).toBe('https://x/a.mp4');
    expect(src('server/creatorDashboard.ts')).toMatch(/select v\.id, v\.title, v\.thumbnail_url, v\.video_url,/);
    for (const f of ['client/src/components/HomeHighlights.tsx', 'client/src/components/CreatorDashboard.tsx', 'client/src/components/AffiliateTable.tsx']) {
      expect(src(f)).toMatch(/<PreviewVideoCell /);
    }
  });

  it('My Campaigns cards grow and play, with no play button', () => {
    const card = src('client/src/components/VideoCard.tsx');
    expect(card).toMatch(/scale-\[1\.08\]/);
    expect(card).toMatch(/<InlinePreview videoUrl=\{video\.videoUrl\}/);
    expect(card).not.toMatch(/fill-black/);
  });

  it('My Campaigns category filter uses the Editing Suite colours', () => {
    expect(src('client/src/pages/my-videos.tsx')).toMatch(/CATEGORY_CHIP\[cat\.value\]/);
    expect(src('client/src/pages/my-videos.tsx')).not.toMatch(/bg-primary text-primary-foreground border-primary/);
    expect(src('client/src/components/VideoDetailSheet.tsx')).toMatch(/color: CATEGORY_CHIP\.fashion/);
    expect(CATEGORY_CHIP.fashion).toMatch(/pink/);
    expect(CATEGORY_CHIP.travel).toMatch(/blue/);
    expect(CATEGORY_CHIP.skincare).toMatch(/violet/);
  });

  it('toolkit cards grow on hover instead of only lifting', () => {
    const tk = src('client/src/components/CreatorToolkit.tsx');
    expect(tk).toMatch(/hover:scale-\[1\.06\]/);
    expect(tk).not.toMatch(/hover:-translate-y-1/);
  });

  it('upload steps are stars with dust, and waits show the galaxy; all still with reduced motion', () => {
    const modal = src('client/src/components/VideoUploadModal.tsx');
    expect(modal).toMatch(/<StepStars steps=\{STEP_ORDER\}/);
    expect(modal).toMatch(/<GalaxyBackdrop/);
    expect(src('client/src/components/PlacementReview.tsx')).toMatch(/!frameReady && <GalaxyBackdrop/);
    const css = src('client/src/index.css');
    expect(css).toMatch(/\.step-star\[data-state="current"\] \{ animation: none; \} \.step-dust \{ display: none; \}/);
    expect(css).toMatch(/\.hover-pop \{ animation: none; \}/);
  });
});
