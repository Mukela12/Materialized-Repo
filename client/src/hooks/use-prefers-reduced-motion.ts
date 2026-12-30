"use client"

import * as React from "react"

const QUERY = "(prefers-reduced-motion: reduce)"

function subscribe(onChange: () => void) {
  const media = window.matchMedia(QUERY)
  media.addEventListener("change", onChange)
  return () => media.removeEventListener("change", onChange)
}

/**
 * True when the user asked the system for less motion.
 *
 * Use this instead of framer-motion's `useReducedMotion` whenever the answer
 * changes what gets rendered (different elements, different inline styles).
 * The server cannot know the setting, so it renders the full-motion markup;
 * this hook gives the browser that same answer while hydrating and switches
 * straight after, which avoids a hydration mismatch.
 */
export function usePrefersReducedMotion(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  )
}
