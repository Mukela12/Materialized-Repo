/**
 * The Brand Toolkit on the brand homepage (client, 3 Dec 2026): up to four
 * partner tool cards, the same backlit cards the Creator Toolkit uses. A card
 * marked "Coming soon" shows its picture, name and line with nothing to
 * press. Admin edits the content in Admin > Homepage.
 */
import { useQuery } from "@tanstack/react-query";
import { Clock } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { TONES } from "@/components/CreatorDashboard";
import { ToolCardView, glow, type Tone } from "@/components/CreatorToolkit";
import type { BrandTool } from "@shared/brandToolkit";

export interface BrandToolkitView {
  tools: (BrandTool & { slot: number })[];
}

const LABEL = "Brand tool";

/** The mark on a card that isn't open yet. Solid, so it reads on any picture. */
function SoonPill({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.1em]", className)}>
      <Clock className="h-3 w-3" aria-hidden="true" />
      Coming soon
    </span>
  );
}

function ComingSoonCardView({ tool, tone }: { tool: BrandToolkitView["tools"][number]; tone: Tone }) {
  const g = glow(tone);
  return (
    <article {...g} data-testid={`card-brand-tool-${tool.slot}`} data-coming-soon="true">
      <div className="relative aspect-video w-full overflow-hidden bg-[color-mix(in_srgb,var(--tl)_14%,hsl(var(--muted)))] dark:bg-[color-mix(in_srgb,var(--td)_14%,hsl(var(--muted)))]">
        {tool.posterUrl ? (
          <>
            <img src={tool.posterUrl} alt="" className="h-full w-full object-cover brightness-[0.82] transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100" loading="lazy" />
            <SoonPill className="absolute left-3 top-3 bg-black/75 text-white" />
          </>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <SoonPill className="border border-[color:color-mix(in_srgb,var(--tl)_40%,transparent)] bg-background/70 text-[color:var(--tl)] dark:border-[color:color-mix(in_srgb,var(--td)_40%,transparent)] dark:text-[color:var(--td)]" />
          </div>
        )}
        {tool.hoverText && (
          <p
            className={cn(
              "pointer-events-none absolute inset-x-0 bottom-0 bg-black/70 px-3 py-2 text-[13px] font-medium leading-snug text-white",
              "transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none",
              "[@media(hover:hover)]:translate-y-1 [@media(hover:hover)]:opacity-0",
              "[@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-hover:opacity-100",
            )}
          >
            {tool.hoverText}
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[color:var(--tl)] dark:text-[color:var(--td)]">{LABEL}</p>
          <h3 className="mt-1 text-base font-semibold tracking-tight">{tool.name}</h3>
          {tool.tagline && <p className="mt-1 text-sm text-muted-foreground">{tool.tagline}</p>}
        </div>
        {/* Where an open card has its button: the same height, plainly not one. */}
        <p className="mt-auto flex h-9 items-center justify-center rounded-full border border-dashed text-sm font-medium text-muted-foreground" data-testid={`text-brand-tool-soon-${tool.slot}`}>
          Coming soon
        </p>
      </div>
    </article>
  );
}

/** Columns by how many cards there are, so a row is never left with one orphan. */
function columns(n: number) {
  if (n >= 4) return "sm:grid-cols-2 xl:grid-cols-4";
  if (n === 2) return "sm:grid-cols-2";
  return "sm:grid-cols-2 lg:grid-cols-3";
}

export function BrandToolkit() {
  const { data, isLoading, isError } = useQuery<BrandToolkitView>({ queryKey: ["/api/brand-toolkit"] });
  if (isError) return null;
  if (isLoading || !data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-72 rounded-2xl" />)}
      </div>
    );
  }
  if (data.tools.length === 0) return null;
  return (
    <section className="space-y-4" aria-labelledby="brand-toolkit-heading" data-testid="section-brand-toolkit">
      <h2 id="brand-toolkit-heading" className="text-base font-semibold tracking-tight">Brand Toolkit</h2>
      <div className={cn("grid gap-4", columns(data.tools.length))}>
        {data.tools.map((t, i) => {
          const tone = TONES[i % TONES.length];
          return t.comingSoon
            ? <ComingSoonCardView key={t.slot} tool={t} tone={tone} />
            : <ToolCardView key={t.slot} tool={t} tone={tone} label={LABEL} goBase="/api/brand-toolkit/go" />;
        })}
      </div>
    </section>
  );
}
