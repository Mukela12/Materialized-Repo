/**
 * An animated Lordicon, from a JSON file in /icons/lordicon.
 *
 * The player (lottie-web) and the icon's data load only when an icon is first
 * shown, so pages without one never download them. Until then, and if either
 * fails to load, the `fallback` (a plain icon) stands in, so there is never an
 * empty box.
 *
 * A Lordicon file holds several animations on one timeline, named by markers
 * ("hover-pinch", "hover-unlock", ...). `play(name)` runs one of them; with
 * reduced motion it jumps to the animation's last frame instead.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import type { AnimationItem } from "lottie-web";

import { cn } from "@/lib/utils";

export interface LordIconHandle {
  /** Run one of the icon's animations, by marker name; the default one without a name. */
  play: (state?: string) => void;
}

interface Marker { tm: number; cm: string; dr: number }
type IconData = { markers?: Marker[] } & Record<string, unknown>;

const dataCache = new Map<string, Promise<IconData | null>>();
function loadData(name: string): Promise<IconData | null> {
  let p = dataCache.get(name);
  if (!p) {
    p = fetch(`/icons/lordicon/${name}.json`)
      .then((res) => (res.ok && (res.headers.get("content-type") ?? "").includes("json") ? (res.json() as Promise<IconData>) : null))
      .catch(() => null);
    dataCache.set(name, p);
  }
  return p;
}

/** The frames of a named animation: [first, last]. The default is the marker named "default:...". */
export function segmentOf(markers: Marker[] | undefined, state?: string): [number, number] | null {
  const list = markers ?? [];
  const m = state
    ? list.find((x) => x.cm === state || x.cm === `default:${state}`)
    : list.find((x) => x.cm.startsWith("default:")) ?? list[0];
  return m ? [m.tm, m.tm + m.dr] : null;
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export const LordIcon = forwardRef<LordIconHandle, {
  /** File name in /icons/lordicon, without ".json". */
  name: string;
  size?: number;
  /** Draw the icon white, for a dark surface. Lordicons are dark line art by default. */
  white?: boolean;
  /** Shown until the animation has loaded, and in its place if it can't. */
  fallback?: ReactNode;
  className?: string;
}>(function LordIcon({ name, size = 24, white = false, fallback = null, className }, ref) {
  const box = useRef<HTMLSpanElement>(null);
  const anim = useRef<AnimationItem | null>(null);
  const markers = useRef<Marker[] | undefined>(undefined);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([import("lottie-web"), loadData(name)]).then(([mod, data]) => {
      if (!live || !data || !box.current) return;
      const lottie = (mod as any).default ?? mod;
      markers.current = data.markers;
      const a: AnimationItem = lottie.loadAnimation({
        container: box.current, renderer: "svg", loop: false, autoplay: false,
        // The player marks up the object it is given, so each icon gets its own copy.
        animationData: JSON.parse(JSON.stringify(data)),
      });
      const rest = segmentOf(data.markers);
      if (rest) a.goToAndStop(rest[0], true);
      anim.current = a;
      setReady(true);
    }).catch(() => {});
    return () => { live = false; anim.current?.destroy(); anim.current = null; };
  }, [name]);

  useImperativeHandle(ref, () => ({
    play(state) {
      const a = anim.current;
      const seg = segmentOf(markers.current, state);
      if (!a || !seg) return;
      if (reducedMotion()) a.goToAndStop(seg[1] - 1, true);
      else a.playSegments(seg, true);
    },
  }), []);

  return (
    <span
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span ref={box} className="absolute inset-0" style={{ filter: white ? "brightness(0) invert(1)" : undefined, opacity: ready ? 1 : 0 }} />
      {!ready && fallback}
    </span>
  );
});
