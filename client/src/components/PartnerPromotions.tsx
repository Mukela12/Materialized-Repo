/**
 * Campaign stats for a partner promotion (client, 28 Dec 2026: "Campaign stats
 * will be visible in Clipur dashboard", and "for any Partners who roll out
 * this campaign, their dashboard should show the campaign stats, just the
 * same"). PromotionCard is shared with Admin > Vouchers (AdminPromotions).
 *
 * Numbers come from GET /api/program/promotions (server/partnerPromotions.ts).
 */
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { DotPill } from "@/components/RolePill";
import { useProgram } from "@/hooks/useProgram";
import { PHASE_LABEL, dayLabel, type PromotionPhase, type PromotionReport } from "@shared/partnerPromotions";

const PHASE_DOT: Record<PromotionPhase, string> = {
  upcoming: "text-sky-500",
  open: "text-emerald-500",
  between: "text-amber-500",
  counting: "text-emerald-500",
  judging: "text-amber-500",
  announced: "text-muted-foreground",
};

function Tile({ label, value, sub, testId }: { label: string; value: string; sub: string; testId: string }) {
  return (
    <div className="min-w-0 rounded-inner border bg-background p-2.5 sm:p-4" data-testid={testId}>
      <p className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground sm:text-xs">{label}</p>
      <p className="mt-0.5 truncate text-base font-semibold leading-tight tabular-nums sm:text-2xl">{value}</p>
      <p className="mt-0.5 truncate text-[11px] text-muted-foreground sm:text-xs">{sub}</p>
    </div>
  );
}

const n = (v: number) => v.toLocaleString("en-US");

export function PromotionCard({ report: p, showPartner = false, top = 10 }: { report: PromotionReport; showPartner?: boolean; top?: number }) {
  const share = Math.min(1, p.minCreators > 0 ? p.activeCreators / p.minCreators : 1);
  const short = Math.max(0, p.minCreators - p.activeCreators);
  const rows = p.entries.slice(0, top);
  const sameMonth = p.entriesOpen.slice(0, 7) === p.entriesClose.slice(0, 7);
  const entriesRange = sameMonth
    ? `${Number(p.entriesOpen.slice(8))} to ${dayLabel(p.entriesClose)}`
    : `${dayLabel(p.entriesOpen)} to ${dayLabel(p.entriesClose)}`;

  return (
    <div className="space-y-3" data-testid={`promotion-${p.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold tracking-tight">{p.title} promotion</h3>
          <DotPill label={p.enabled ? PHASE_LABEL[p.phase] : "Switched off"} dot={p.enabled ? PHASE_DOT[p.phase] : "text-muted-foreground"} testId="badge-promotion-phase" />
        </div>
        <span className="text-sm font-semibold tabular-nums">{p.prize} prize</span>
      </div>
      <p className="text-sm text-muted-foreground">
        {showPartner && <>For {p.partnerName ?? p.partnerLabel}'s creators. </>}
        Entries {entriesRange}, counted {dayLabel(p.measureFrom)} to {dayLabel(p.measureUntil)}, winner announced {dayLabel(p.announceOn, true)}. MTRLZD pays the prize.
      </p>

      {/* Display-only numbers: side by side at every width, compact on a phone. */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Tile label="Joined" value={n(p.creatorsJoined)} sub="Creators" testId="promotion-tile-joined" />
        <Tile label="Active" value={`${n(p.activeCreators)}/${n(p.minCreators)}`} sub={p.valid ? "Minimum met" : `${n(short)} to go`} testId="promotion-tile-active" />
        <Tile label="Entries" value={n(p.entries.length)} sub={p.entries.length === 1 ? "video" : "videos"} testId="promotion-tile-entries" />
      </div>

      <div>
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Active creators toward the minimum"
          aria-valuemin={0}
          aria-valuemax={p.minCreators}
          aria-valuenow={Math.min(p.activeCreators, p.minCreators)}
        >
          <div
            className={`h-full w-full origin-left rounded-full ${p.valid ? "bg-emerald-500" : "bg-primary"}`}
            style={{ transform: `scaleX(${share})` }}
          />
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground" data-testid="text-promotion-validity">
          {p.valid
            ? `${n(p.activeCreators)} creators are active, so the promotion is valid.`
            : `The promotion is valid once ${n(p.minCreators)} creators are active. Active means a video published or a brand tagged since ${dayLabel(p.entriesOpen)}.`}
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-inner border border-dashed px-3 py-4 text-center text-sm text-muted-foreground" data-testid="text-promotion-empty">
          No entries yet. Creators enter by ticking Enter the {p.prize} Promotion when they publish.
        </p>
      ) : (
        <div className="rounded-inner border">
          {/* Phones: one row per entry, its numbers on a second line. */}
          <ol className="divide-y sm:hidden" data-testid="list-promotion-entries">
            {rows.map((e, i) => (
              <li key={e.videoId} className="flex items-center gap-2.5 px-3 py-2.5">
                {p.counting && <span className="w-4 shrink-0 text-xs tabular-nums text-muted-foreground">{i + 1}</span>}
                {e.thumbnailUrl
                  ? <img src={e.thumbnailUrl} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" loading="lazy" />
                  : <span className="h-10 w-10 shrink-0 rounded-md bg-muted" aria-hidden="true" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{e.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{e.creator}</p>
                  {p.counting && (
                    <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                      <span className="font-medium text-foreground">{n(e.sales)}</span> {e.sales === 1 ? "sale" : "sales"}, {n(e.clicks)} {e.clicks === 1 ? "click" : "clicks"}, {n(e.views)} {e.views === 1 ? "view" : "views"}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <table className="hidden w-full text-sm sm:table" data-testid="table-promotion-entries">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th scope="col" className="w-8 px-3 py-2 font-medium">#</th>
                <th scope="col" className="px-3 py-2 font-medium">Video</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Views</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Clicks</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Sales</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e, i) => (
                <tr key={e.videoId} className="border-b last:border-0" data-testid={`row-promotion-entry-${e.videoId}`}>
                  <td className="px-3 py-2 tabular-nums text-muted-foreground">{p.counting ? i + 1 : ""}</td>
                  <td className="px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {e.thumbnailUrl
                        ? <img src={e.thumbnailUrl} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" loading="lazy" />
                        : <span className="h-9 w-9 shrink-0 rounded-md bg-muted" aria-hidden="true" />}
                      <div className="min-w-0">
                        <p className="truncate font-medium">{e.title}</p>
                        <p className="truncate text-xs text-muted-foreground">{e.creator}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.counting ? n(e.views) : "-"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.counting ? n(e.clicks) : "-"}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">{p.counting ? n(e.sales) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!p.counting && (
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">Views, clicks and sales count from {dayLabel(p.measureFrom)}. The most sales wins.</p>
          )}
          {p.counting && p.entries.length > rows.length && (
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">Top {rows.length} of {p.entries.length} entries.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** On a partner's homepage, under Partner payouts. Renders nothing without a promotion. */
export function PartnerPromotions() {
  const { data: program } = useProgram();
  const isSender = !!program?.enabled;
  const { data } = useQuery<PromotionReport[]>({ queryKey: ["/api/program/promotions"], enabled: isSender });
  if (!isSender || !data || data.length === 0) return null;
  return (
    <section aria-label="Your promotions" data-testid="section-partner-promotions">
      <Card>
        <CardContent className="space-y-6 p-4 md:p-5">
          {data.map((p) => <PromotionCard key={p.id} report={p} />)}
        </CardContent>
      </Card>
    </section>
  );
}
