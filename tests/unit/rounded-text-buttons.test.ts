import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { textFrom, textOnlyClass, TEXT_ONLY } from '@/components/ui/button';

const src = (p: string) => readFileSync(p, 'utf8');
const Icon = () => h('svg');

describe('Rounded corners and text-only buttons (client, 4-5 Dec 2026)', () => {
  it('a button with words hides its icons; an icon button keeps its icon', () => {
    expect(textFrom([h(Icon, { key: 1 }), 'Upload Video'])).toBe('always');
    expect(textOnlyClass([h(Icon, { key: 1 }), 'Continue'])).toBe(TEXT_ONLY.always);
    expect(textFrom(h(Icon))).toBeNull();
    // A screen-reader label is not words on screen.
    expect(textFrom([h(Icon, { key: 1 }), h('span', { key: 2, className: 'sr-only' }, 'Close')])).toBeNull();
    // asChild: the link's own children are looked into.
    expect(textFrom(h('a', { href: '/x' }, h(Icon), 'Download'))).toBe('always');
    // A spinner stays while a button is busy.
    expect(TEXT_ONLY.always).toMatch(/:not\(\.animate-spin\)/);
  });

  it('a label shown only from a breakpoint up hides the icon only from there', () => {
    const kids = [h(Icon, { key: 1 }), h('span', { key: 2, className: 'hidden sm:inline' }, 'Reset')];
    expect(textFrom(kids)).toBe('sm');
    expect(textOnlyClass(kids)).toBe(TEXT_ONLY.sm);
    expect(textFrom(h('span', { className: 'hidden' }, 'Never shown'))).toBeNull();
  });

  it('containers are 30px, boxes inside them 20px, controls are pills, checkboxes round', () => {
    const tw = src('tailwind.config.ts');
    expect(tw).toMatch(/panel: "30px"/);
    expect(tw).toMatch(/inner: "20px"/);
    expect(src('client/src/components/ui/card.tsx')).toMatch(/rounded-panel/);
    expect(src('client/src/components/ui/dialog.tsx')).toMatch(/sm:rounded-panel/);
    expect(src('client/src/components/ui/input.tsx')).toMatch(/rounded-full/);
    expect(src('client/src/components/ui/select.tsx')).toMatch(/justify-between rounded-full/);
    expect(src('client/src/components/ui/checkbox.tsx')).toMatch(/shrink-0 rounded-full/);
    expect(src('client/src/index.css')).toMatch(/input\[type="checkbox"\] \{[^}]*border-radius: 100px/);
    expect(src('client/src/components/ui/button.tsx')).toMatch(/whitespace-nowrap rounded-full/);
  });

  it('the Paris Creator Week buttons are text only', () => {
    const pcw = src('client/src/pages/paris-creator-week.tsx');
    expect(pcw).not.toMatch(/Get your voucher <ArrowRight/);
    expect(pcw).not.toMatch(/ArrowDownRight/);
    expect(pcw).toMatch(/>Activate my pass<\/a>/);
  });
});
