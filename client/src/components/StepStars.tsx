/**
 * The upload's step indicator as a strip of night sky (client, 4 Dec 2026:
 * "pipeline of blue dots, can we make these a little like interstellar
 * visually. Pulsing to show each step, with flecks of space dust surround the
 * pulse").
 *
 * Each step is a star on the same dark sky as the scan galaxy. Steps already
 * done shine steadily, steps to come are faint, and the step you are on
 * pulses with specks of dust drifting off it. With reduced motion the current
 * star is simply the brightest, with no pulse and no dust.
 */
import { cn } from "@/lib/utils";

/** Where each fleck of dust drifts to, in px from the star. */
const DUST: Array<[number, number]> = [[-13, -8], [12, -10], [15, 4], [-14, 7], [2, -14], [-4, 13], [10, 12]];

export function StepStars({ steps, current, label, className }: {
  steps: readonly string[];
  current: string;
  /** Shown beside the sky, e.g. the current step's name. */
  label?: string;
  className?: string;
}) {
  const at = steps.indexOf(current);
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <ol className="step-sky" aria-label={`Step ${at + 1} of ${steps.length}`} data-testid="step-stars">
        {steps.map((s, i) => {
          const state = i < at ? "done" : i === at ? "current" : "todo";
          return (
            <li key={s} className="flex items-center" aria-current={state === "current" ? "step" : undefined}>
              <span className="step-star" data-state={state}>
                <span className="sr-only">{s}{state === "done" ? " (done)" : ""}</span>
                {state === "current" && (
                  <span className="step-dust" aria-hidden="true">
                    {DUST.map(([dx, dy], k) => (
                      <i key={k} style={{ ["--dx" as string]: `${dx}px`, ["--dy" as string]: `${dy}px`, animationDelay: `${(k * 0.31).toFixed(2)}s` }} />
                    ))}
                  </span>
                )}
              </span>
              {i < steps.length - 1 && <span className="step-link" data-lit={i < at ? "" : undefined} aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
      {label && <span className="text-xs capitalize text-muted-foreground">{label}</span>}
    </div>
  );
}
