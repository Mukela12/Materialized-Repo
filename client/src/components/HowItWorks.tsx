import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * A rule the screen does not show (how a figure is counted, when a status
 * flips), one tap away instead of a paragraph standing above the data. The
 * 29 Dec 2026 wording pass found intros of 40 to 74 words on Admin tabs that
 * were read once and scrolled past every day after.
 */
export function HowItWorks({ label = "How this is counted", children, testId }: { label?: string; children: ReactNode; testId?: string }) {
  return (
    <details className="group text-sm text-muted-foreground" data-testid={testId}>
      <summary className="tap-link inline-flex cursor-pointer list-none items-center gap-1 font-medium text-foreground/80 [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown className="h-3.5 w-3.5 transition-transform duration-150 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-2 max-w-2xl space-y-1.5 leading-relaxed">{children}</div>
    </details>
  );
}
