/**
 * Something to watch while the AI scans a video for products (client, 1 Dec
 * 2026: "Check their 'data loading' screen. Can we try to achieve something
 * similar that relates to our galaxy background, during the Object Detection
 * phase, to give users something interesting to look at while waiting").
 *
 * A spiral galaxy of a couple of thousand points turns slowly on a dark
 * panel, the same night sky as the homepage's galaxy banner. A ring sweeps
 * out from the core as the scan runs, lighting the stars it passes. When the
 * scan finishes, one star flares for each product found and the headline
 * counts up to the number.
 *
 * Drawn on a 2D canvas, with no library. It stops when the tab is hidden, and
 * with reduced motion it is one still frame.
 */
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

interface Star {
  /** Distance from the core, 0 to about 1.15. */
  r: number;
  /** Angle around the core at time 0. */
  a: number;
  /** Height off the disc. */
  y: number;
  size: number;
  /** Twinkle phase and speed. */
  tw: number; tws: number;
  /** Index into PALETTE. */
  c: number;
  /** Base brightness, 0 to 1. */
  b: number;
}

/** Star colours: warm core, blue-white arms, a little violet and rose dust. */
const PALETTE = ["255,244,226", "214,228,255", "167,190,255", "190,170,255", "255,176,214"] as const;

/** A small seeded generator, so the galaxy is the same shape every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A bright core, two wound arms, a faint disc between them and a thin halo. Exported for tests. */
export function makeGalaxy(count: number, seed = 7): Star[] {
  const rand = rng(seed);
  const gauss = () => (rand() + rand() + rand() + rand() - 2) / 1.15;
  const stars: Star[] = [];
  for (let i = 0; i < count; i++) {
    const kind = rand();
    let r: number, a: number, y: number, c: number, b: number;
    if (kind < 0.15) {
      r = Math.abs(gauss()) * 0.12;
      a = rand() * Math.PI * 2;
      y = gauss() * 0.045;
      c = 0; b = 0.85;
    } else if (kind < 0.7) {
      const t = 0.05 + Math.pow(rand(), 0.8) * 0.95;
      const arm = i % 2;
      r = t + gauss() * 0.045;
      a = arm * Math.PI + t * 6.4 + gauss() * (0.46 - t * 0.2);
      y = gauss() * 0.02;
      const tint = rand();
      c = tint < 0.48 ? 1 : tint < 0.8 ? 2 : tint < 0.93 ? 3 : 4;
      b = 0.55 + rand() * 0.45;
    } else if (kind < 0.93) {
      r = Math.min(1.08, -Math.log(1 - rand() * 0.97) * 0.3);
      a = rand() * Math.PI * 2;
      y = gauss() * 0.03;
      c = rand() < 0.6 ? 2 : 1; b = 0.22 + rand() * 0.26;
    } else {
      r = 0.2 + rand() * 0.95;
      a = rand() * Math.PI * 2;
      y = gauss() * 0.12;
      c = rand() < 0.7 ? 2 : 3; b = 0.25 + rand() * 0.22;
    }
    stars.push({ r: Math.max(0.004, r), a, y, size: 0.7 + rand() * rand() * 2.1, tw: rand() * Math.PI * 2, tws: 0.6 + rand() * 1.8, c, b });
  }
  return stars;
}

/** How many stars for a panel this size: enough to read as a galaxy, few enough for any phone. */
export function starCount(width: number, height: number): number {
  return Math.round(Math.max(1400, Math.min(3600, (width * height) / 60)));
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function GalaxyCanvas({ found }: { found: number | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const foundRef = useRef<number | null>(found);
  const foundAt = useRef<number | null>(null);
  useEffect(() => {
    foundRef.current = found;
    foundAt.current = found == null ? null : performance.now();
  }, [found]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = reducedMotion();
    let w = 0, h = 0, stars: Star[] = [], sky: { x: number; y: number; s: number; b: number }[] = [];
    let raf = 0;
    const started = performance.now();
    /** Star index to the order it lights in, once the scan has found products. */
    const chosen = new Map<number, number>();

    const layout = () => {
      const box = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(1, box.width); h = Math.max(1, box.height);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = makeGalaxy(starCount(w, h));
      chosen.clear();
      const rand = rng(31);
      sky = Array.from({ length: Math.round((w * h) / 2600) }, () => ({ x: rand() * w, y: rand() * h, s: 0.5 + rand() * 0.8, b: 0.12 + rand() * 0.3 }));
    };

    const draw = (now: number) => {
      const t = still ? 6 : (now - started) / 1000;
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, w, h);
      for (const s of sky) {
        ctx.fillStyle = `rgba(200,214,255,${s.b})`;
        ctx.fillRect(s.x, s.y, s.s, s.s);
      }

      const cx = w / 2, cy = h / 2;
      // The disc is seen from above its edge and leans a little, like a photograph of one.
      const R = Math.min(w * 0.5, h * 1.02);
      const flat = 0.5, lean = -0.3, cosL = Math.cos(lean), sinL = Math.sin(lean);
      const done = foundRef.current != null;
      const sinceFound = foundAt.current == null ? 0 : (now - foundAt.current) / 1000;
      // The scan: a ring that leaves the core every few seconds.
      const ring = done || still ? -1 : ((t * 0.32) % 1.35);

      ctx.globalCompositeOperation = "lighter";
      // The core's glow, the one soft light in the picture.
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.42);
      glow.addColorStop(0, "rgba(255,236,208,0.34)");
      glow.addColorStop(0.35, "rgba(150,170,255,0.10)");
      glow.addColorStop(1, "rgba(120,140,255,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(cx - R * 0.42, cy - R * 0.42, R * 0.84, R * 0.84);

      // One star for each product found, chosen once and spread round the
      // disc, so they don't bunch up or jump from star to star.
      const flares = done ? Math.min(12, foundRef.current ?? 0) : 0;
      if (flares > 0 && chosen.size === 0) {
        const taken = new Set<number>();
        for (let i = 0; i < stars.length && chosen.size < flares; i++) {
          const s = stars[i];
          if (s.c === 0 || s.r < 0.28 || s.r > 0.85 || s.b < 0.5) continue;
          const ang = (s.a + t * (0.085 / (0.3 + s.r))) % (Math.PI * 2);
          const sector = Math.floor(((ang + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * flares);
          if (taken.has(sector)) continue;
          taken.add(sector);
          chosen.set(i, chosen.size);
        }
      }
      if (flares === 0 && chosen.size) chosen.clear();

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        // Inner stars go round faster than outer ones, as they do.
        const ang = s.a + t * (0.085 / (0.3 + s.r));
        const x = s.r * Math.cos(ang), z = s.r * Math.sin(ang);
        const px = x, py = z * flat - s.y;
        const sx = cx + (px * cosL - py * sinL) * R;
        const sy = cy + (px * sinL + py * cosL) * R;
        if (sx < -4 || sx > w + 4 || sy < -4 || sy > h + 4) continue;
        let alpha = s.b * (0.72 + 0.28 * Math.sin(s.tw + t * s.tws)) * (0.8 + 0.2 * (z + 1) / 2);
        let size = s.size;
        if (ring >= 0) {
          const d = Math.abs(s.r - ring);
          if (d < 0.06) { const k = 1 - d / 0.06; alpha = Math.min(1, alpha + k * 0.6); size += k * 0.9; }
        }
        // The found stars light a moment apart.
        let flare = 0;
        const order = chosen.get(i);
        if (order !== undefined) flare = still ? 1 : Math.max(0, Math.min(1, (sinceFound - order * 0.09) / 0.45));
        ctx.fillStyle = `rgba(${PALETTE[s.c]},${alpha})`;
        if (size < 1.4) ctx.fillRect(sx, sy, size, size);
        else { ctx.beginPath(); ctx.arc(sx, sy, size * 0.55, 0, Math.PI * 2); ctx.fill(); }
        if (flare > 0) {
          const pulse = still ? 1 : 0.82 + 0.18 * Math.sin(t * 3 + i);
          const len = (7 + 9 * flare) * pulse;
          ctx.fillStyle = `rgba(255,255,255,${0.9 * flare})`;
          ctx.beginPath(); ctx.arc(sx, sy, 1.9 * flare + 0.6, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = `rgba(214,228,255,${0.55 * flare})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(sx - len, sy); ctx.lineTo(sx + len, sy);
          ctx.moveTo(sx, sy - len); ctx.lineTo(sx, sy + len);
          ctx.stroke();
        }
      }

      if (ring > 0.05) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(lean);
        ctx.strokeStyle = `rgba(167,190,255,${0.2 * Math.max(0, 1 - ring / 1.35)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(0, 0, ring * R, ring * R * flat, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (!still) raf = requestAnimationFrame(draw);
    };

    layout();
    raf = requestAnimationFrame(draw);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { layout(); if (still) requestAnimationFrame(draw); }) : null;
    ro?.observe(canvas);
    const onVisible = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(draw);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  return <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />;
}

/**
 * The same turning galaxy behind anything the user waits for (client, 4 Dec
 * 2026: "Loading (video): same galactic background to the container while the
 * user waits, so there is something interesting on the screen"). Fills its
 * container; put content in `children`.
 */
export function GalaxyBackdrop({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("relative isolate overflow-hidden bg-[#020410] text-white", className)} data-testid="galaxy-backdrop">
      <GalaxyCanvas found={null} />
      {children && <div className="relative z-10 h-full">{children}</div>}
    </div>
  );
}

/** Count from 0 to `target` over `ms`, easing out. Jumps straight there with reduced motion. */
export function useCountUp(target: number | null, ms = 900): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (target == null) { setN(0); return; }
    if (reducedMotion() || target <= 1) { setN(target); return; }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      setN(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return n;
}

/**
 * The scan panel: the galaxy with the headline over it, the brands being
 * scanned as pills, and a thin progress line. `found` is null while the scan
 * runs and the number of products once it has finished.
 */
export function ScanGalaxy({ message, brands, progress, found, children, className }: {
  /** What the scan is doing right now. */
  message: string;
  brands: string[];
  /** 0 to 100. */
  progress: number;
  found: number | null;
  /** Anything to show under the progress line, such as the way out of a slow scan. */
  children?: React.ReactNode;
  className?: string;
}) {
  const count = useCountUp(found);
  const done = found != null;
  return (
    <div
      className={cn("relative isolate flex min-h-[340px] flex-col overflow-hidden rounded-2xl bg-[#020410] text-white sm:min-h-[380px]", className)}
      data-testid="scan-galaxy"
    >
      <GalaxyCanvas found={found} />
      <div className="relative z-10 px-5 pt-6 text-center">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#a7beff]">AI product scan</p>
        <p className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl" aria-live="polite" data-testid="text-scan-headline">
          {done
            ? found === 0 ? "No products found this time" : <><span className="tabular-nums">{count}</span> {found === 1 ? "product" : "products"} found</>
            : message}
        </p>
      </div>
      <div className="relative z-10 mt-auto space-y-3 px-5 pb-5">
        {brands.length > 0 && (
          <ul className="flex flex-wrap justify-center gap-1.5" aria-label="Brands being scanned">
            {brands.slice(0, 8).map((b) => (
              <li key={b} className="max-w-[11rem] truncate rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-1 text-xs font-medium text-white/85 backdrop-blur-sm">{b}</li>
            ))}
            {brands.length > 8 && <li className="rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-1 text-xs font-medium text-white/85">+{brands.length - 8}</li>}
          </ul>
        )}
        <div className="mx-auto w-full max-w-xs">
          <div className="h-1 overflow-hidden rounded-full bg-white/12" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} aria-label="Scan progress">
            <div className="h-full rounded-full bg-[#a7beff] transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ width: `${Math.max(2, Math.min(100, progress))}%` }} />
          </div>
        </div>
        {children && <div className="text-center text-xs text-white/70">{children}</div>}
      </div>
    </div>
  );
}
