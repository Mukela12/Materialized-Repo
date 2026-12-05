import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * Buttons as material, not flat fills (recipe from Levy's BUTTONS-V13 and
 * DegreeDesk's canvas.css): a faint top-down sheen, an inner top highlight,
 * and a shadow tinted by the button's own colour. Pressing SINKS the button
 * 1px rather than scaling it. Hover effects exist only on devices that can
 * hover, so a tap never leaves a phone button stuck in its hover state.
 * The brand's pill shape stays; heights came down from ~60px to 40/44px.
 */
const buttonVariants = cva(
  "relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium tracking-[-0.005em]" +
  " transition-[background-color,border-color,box-shadow,transform,color] duration-150 ease-[cubic-bezier(.22,.7,.26,1)]" +
  " focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background" +
  " active:translate-y-px disabled:pointer-events-none disabled:opacity-50" +
  " [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "border border-black/15 bg-cta text-cta-foreground" +
          " bg-[linear-gradient(180deg,rgb(255_255_255/0.14),rgb(255_255_255/0)_65%)]" +
          " shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_1px_2px_rgb(0_0_0/0.2),0_8px_18px_-10px_hsl(var(--cta)/0.75)]" +
          " [@media(hover:hover)]:hover:bg-cta-hover active:shadow-[inset_0_1px_3px_rgb(0_0_0/0.28)]",
        destructive:
          // Red text on a light red surface: distinct from primary, not alarming.
          "border border-destructive/25 bg-destructive/10 text-destructive" +
          " [@media(hover:hover)]:hover:bg-destructive/15 [@media(hover:hover)]:hover:border-destructive/40",
        outline:
          "border border-foreground/10 text-foreground" +
          " bg-[linear-gradient(180deg,hsl(var(--card)),hsl(var(--muted)/0.55))]" +
          " shadow-[inset_0_1px_0_rgb(255_255_255/0.06),0_1px_2px_rgb(0_0_0/0.12)]" +
          " [@media(hover:hover)]:hover:border-foreground/20 [@media(hover:hover)]:hover:bg-muted",
        secondary:
          "border border-foreground/[0.06] bg-secondary text-secondary-foreground" +
          " shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] [@media(hover:hover)]:hover:bg-secondary/75",
        // A transparent border keeps size stable if a border is toggled on later.
        ghost: "border border-transparent [@media(hover:hover)]:hover:bg-foreground/[0.06]",
      },
      // Heights are MINIMUMS so a button with more content grows instead of clipping.
      size: {
        default: "min-h-10 px-5 py-2",
        sm: "min-h-9 px-4 py-1.5 text-xs",
        lg: "min-h-11 px-6 py-2.5 text-[15px]",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

/**
 * Buttons with words are text only (client, 5 Dec 2026: "on the button
 * sitewide, such as Continue, Upload Video etc. remove arrow and icons from
 * buttons, just text-only"), so their icons are hidden; a button that is only
 * an icon keeps it. A label kept for screen readers (sr-only) is not words on
 * screen, and a label shown only from a breakpoint up ("hidden sm:inline")
 * hides the icon only from that breakpoint, so the button is never empty.
 *
 * textFrom says where words show: "always", "sm", "md", "lg", "xl", or null
 * for no words. Icons (components without children) have none; anything
 * else is looked into.
 */
export type TextFrom = "always" | "sm" | "md" | "lg" | "xl" | null
const ORDER: Exclude<TextFrom, null>[] = ["always", "sm", "md", "lg", "xl"]
const earliest = (a: TextFrom, b: TextFrom): TextFrom =>
  a == null ? b : b == null ? a : ORDER[Math.min(ORDER.indexOf(a), ORDER.indexOf(b))]
const latest = (a: Exclude<TextFrom, null>, b: Exclude<TextFrom, null>): TextFrom =>
  ORDER[Math.max(ORDER.indexOf(a), ORDER.indexOf(b))]

export function textFrom(node: React.ReactNode): TextFrom {
  if (node == null || typeof node === "boolean") return null
  if (typeof node === "string") return node.trim() ? "always" : null
  if (typeof node === "number" || typeof node === "bigint") return "always"
  if (Array.isArray(node)) return node.reduce<TextFrom>((at, n) => earliest(at, textFrom(n)), null)
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode; className?: string }
    const cls = props.className ?? ""
    if (node.type === "svg" || /(^|\s)sr-only(\s|$)/.test(cls)) return null
    const inner = textFrom(props.children)
    if (inner == null || !/(^|\s)hidden(\s|$)/.test(cls)) return inner
    // Hidden, then shown from a breakpoint up: words show from the later of the two.
    const shown = cls.match(/(?:^|\s)(sm|md|lg|xl):(?:inline|block|flex|inline-flex|inline-block)(?=\s|$)/)?.[1] as TextFrom | undefined
    return shown ? latest(shown, inner) : null
  }
  return null
}

/** Hides every icon in a text button except a loading spinner or one marked data-keep-icon. Literal per breakpoint so Tailwind sees each. */
export const TEXT_ONLY: Record<Exclude<TextFrom, null>, string> = {
  always: "[&_svg:not(.animate-spin):not([data-keep-icon])]:hidden",
  sm: "sm:[&_svg:not(.animate-spin):not([data-keep-icon])]:hidden",
  md: "md:[&_svg:not(.animate-spin):not([data-keep-icon])]:hidden",
  lg: "lg:[&_svg:not(.animate-spin):not([data-keep-icon])]:hidden",
  xl: "xl:[&_svg:not(.animate-spin):not([data-keep-icon])]:hidden",
}

export function textOnlyClass(children: React.ReactNode): string | false {
  const at = textFrom(children)
  return at != null && TEXT_ONLY[at]
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size }), textOnlyClass(props.children), className)}
        ref={ref}
        {...props}
      />
    )
  },
)
Button.displayName = "Button"

export { Button, buttonVariants }
