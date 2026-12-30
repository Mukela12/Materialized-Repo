/**
 * Asset3D: puts a rendered object on a card so it looks placed, not pasted.
 *
 * A 3D render dropped into a layout as a bare <img> looks like a sticker.
 * What a designer adds, and this adds for you:
 * - a ground shadow under the object, tinted by `--asset-shadow`, so it sits
 *   on the card;
 * - `float`: a slow bob, with the shadow tightening as the object rises;
 * - `tilt`: the object leans a few degrees toward the pointer anywhere over
 *   its zone (the nearest `data-asset-zone` ancestor, else itself);
 * - `off`: drained of colour and still, for a device that is switched off;
 * - a small swell when `off` flips to on.
 *
 * Give it an `icon` from the studio set (src/lib/assets-3d.ts), your own
 * `src`, or children (an SVG you drew). It is decoration by default (empty
 * alt). Its styles are in index.css (.ui-asset), because this app is on
 * React 18, which cannot hoist a style tag from a component.
 *
 * Placement: one object per card, tied to the card's subject, anchored to a
 * corner or an edge and allowed to overhang it (`className="-mr-3 -mb-2"`).
 * Never centred with text wrapped around it.
 */

import * as React from "react"
import { iconSrc, type Icon3DName } from "@/lib/assets-3d"
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion"
import { cn } from "@/lib/utils"

export interface Asset3DProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  /** An object from the studio set (clay finish). */
  icon?: Icon3DName
  src?: string
  alt?: string
  /** Box size in px. The object fills it. */
  size?: number
  float?: boolean
  /** Seconds to offset the float, so neighbours do not bob in step. */
  delay?: number
  tilt?: boolean
  shadow?: boolean
  off?: boolean
  children?: React.ReactNode
}


export function Asset3D({ icon, src, alt = "", size = 96, float = false, delay = 0, tilt = true, shadow = true, off = false, className, style, children, ...props }: Asset3DProps) {
  const reduce = usePrefersReducedMotion()
  const rootRef = React.useRef<HTMLSpanElement>(null)
  const tiltRef = React.useRef<HTMLSpanElement>(null)
  const [swell, setSwell] = React.useState(false)
  const wasOff = React.useRef(off)

  React.useEffect(() => {
    if (wasOff.current && !off) {
      setSwell(true)
      const timer = window.setTimeout(() => setSwell(false), 440)
      wasOff.current = off
      return () => window.clearTimeout(timer)
    }
    wasOff.current = off
  }, [off])

  // Lean toward the pointer. Written straight to the element: no re-renders.
  React.useEffect(() => {
    const root = rootRef.current
    const el = tiltRef.current
    if (!root || !el || !tilt || reduce || off) return
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return
    const zone = (root.closest("[data-asset-zone]") as HTMLElement | null) ?? root
    let tx = 0
    let ty = 0
    let x = 0
    let y = 0
    let frame = 0
    const step = () => {
      x += (tx - x) * 0.12
      y += (ty - y) * 0.12
      el.style.transform = `perspective(640px) rotateY(${(x * 10).toFixed(2)}deg) rotateX(${(-y * 10).toFixed(2)}deg) translate3d(${(x * 3).toFixed(2)}px, ${(y * 3).toFixed(2)}px, 0)`
      frame = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(step) : 0
      // The layer hint lasts only as long as the lean does.
      if (!frame) el.style.willChange = ""
    }
    const kick = () => {
      if (frame) return
      el.style.willChange = "transform"
      frame = requestAnimationFrame(step)
    }
    const move = (event: PointerEvent) => {
      const box = root.getBoundingClientRect()
      tx = Math.max(-1, Math.min(1, (event.clientX - (box.left + box.width / 2)) / 160))
      ty = Math.max(-1, Math.min(1, (event.clientY - (box.top + box.height / 2)) / 160))
      kick()
    }
    const leave = () => {
      tx = 0
      ty = 0
      kick()
    }
    zone.addEventListener("pointermove", move)
    zone.addEventListener("pointerleave", leave)
    return () => {
      zone.removeEventListener("pointermove", move)
      zone.removeEventListener("pointerleave", leave)
      cancelAnimationFrame(frame)
      el.style.transform = ""
      el.style.willChange = ""
    }
  }, [tilt, reduce, off])

  // A floating object out of sight stops floating: no compositor work for nothing.
  React.useEffect(() => {
    const root = rootRef.current
    if (!root || !float || reduce) return
    const sight = new IntersectionObserver(([entry]) => {
      root.dataset.away = String(!entry.isIntersecting)
    })
    sight.observe(root)
    return () => {
      sight.disconnect()
      delete root.dataset.away
    }
  }, [float, reduce])

  const source = src ?? (icon ? iconSrc(icon) : undefined)

  return (
    <span
      ref={rootRef}
      data-off={off}
      data-float={float}
      data-swell={swell}
      className={cn("ui-asset", className)}
      style={{ width: size, height: size, "--asset-delay": `${-delay}s`, ...style } as React.CSSProperties}
      {...props}
    >
      {shadow && <span aria-hidden className="ui-asset-ground" />}
      <span className="ui-asset-floater">
        <span ref={tiltRef} className="ui-asset-tilt">
          <span className="ui-asset-body">
            {source ? (
              <img src={source} alt={alt} width={size} height={size} loading="lazy" decoding="async" draggable={false} />
            ) : (
              children
            )}
          </span>
        </span>
      </span>
    </span>
  )
}
