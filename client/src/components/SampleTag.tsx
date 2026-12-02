/**
 * Shown beside the figures of a demo account (users.sample_stats): what is on
 * screen is made up for demos, not the account's own numbers.
 */
export function SampleTag({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 align-middle text-[10px] font-medium uppercase tracking-wide text-muted-foreground ${className}`}
      title="Made-up figures for demos. This account's own numbers are not shown."
      data-testid="tag-sample-figures"
    >
      Sample figures
    </span>
  );
}
