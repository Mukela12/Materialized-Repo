/**
 * Admin > Homepage, Brand homepage (client, 3 Dec 2026): edit the Brand
 * Toolkit's four tool cards and see the clicks on each. A card can be marked
 * "Coming soon", and a card can be copied over from the Creator Toolkit so a
 * tool that is in both doesn't have to be typed in twice.
 */
import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient, serverMessage } from "@/lib/queryClient";
import { Field, HoverField, ImageField, UploadsBusy } from "@/components/AdminToolkit";
import { brandToolIsLive, fromCreatorTool, type BrandTool, type BrandToolkit } from "@shared/brandToolkit";
import { toolIsLive, type CreatorToolkit } from "@shared/creatorToolkit";

interface Loaded {
  content: BrandToolkit;
  clicks: { tool_name: string; total: number; last30: number }[];
}

function BrandToolEditor({ i, tool, set, copyFrom }: { i: number; tool: BrandTool; set: (t: BrandTool) => void; copyFrom: CreatorToolkit["tools"] }) {
  const f = (k: keyof BrandTool) => (e: React.ChangeEvent<HTMLInputElement>) => set({ ...tool, [k]: e.target.value });
  const soon = tool.comingSoon;
  return (
    <Card data-testid={`editor-brand-tool-${i}`}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 space-y-0">
        <CardTitle className="text-base">Brand tool card {i + 1}</CardTitle>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            Coming soon
            <Switch checked={soon} onCheckedChange={(v) => set({ ...tool, comingSoon: v })} data-testid={`switch-brand-tool-soon-${i}`} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            Show
            <Switch checked={tool.enabled} onCheckedChange={(v) => set({ ...tool, enabled: v })} data-testid={`switch-brand-tool-${i}`} />
          </label>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {copyFrom.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <span className="text-[11px] text-muted-foreground">Copy from the Creator Toolkit</span>
            {copyFrom.map((c) => (
              <Button key={c.name} type="button" variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => set({ ...fromCreatorTool(c), enabled: tool.enabled })} data-testid={`button-copy-creator-tool-${i}`}>
                <Copy className="h-3 w-3" aria-hidden="true" />{c.name}
              </Button>
            ))}
          </div>
        )}
        <Field label="Tool name"><Input value={tool.name} onChange={f("name")} placeholder="CHIRP" data-testid={`input-brand-tool-name-${i}`} /></Field>
        {!soon && <Field label="Button label"><Input value={tool.ctaLabel} onChange={f("ctaLabel")} placeholder="Sign up free" /></Field>}
        <div className="sm:col-span-2"><Field label="One line about it"><Input value={tool.tagline} onChange={f("tagline")} placeholder="Find new customers for your products" data-testid={`input-brand-tool-tagline-${i}`} /></Field></div>
        {soon ? (
          <p className="text-[11px] text-muted-foreground sm:col-span-2">A coming soon card shows its image, name and line with no button. Switch Coming soon off to add the link, the code and the video.</p>
        ) : (
          <>
            <div className="sm:col-span-2">
              <Field label="Referral or sign-up link" hint="Clicks go through MTRLZD first, so each one is counted below.">
                <Input value={tool.linkUrl} onChange={f("linkUrl")} placeholder="https://partner.com/?ref=mtrlzd" data-testid={`input-brand-tool-link-${i}`} />
              </Field>
            </div>
            <Field label="Voucher code (optional)"><Input value={tool.voucherCode} onChange={f("voucherCode")} placeholder="MTRLZD20" /></Field>
            <Field label="Explainer video link (optional)" hint="An .mp4 link, for example from your Bunny or Cloudinary library.">
              <Input value={tool.videoUrl} onChange={f("videoUrl")} placeholder="https://…/tool.mp4" />
            </Field>
          </>
        )}
        <div className="sm:col-span-2">
          <ImageField label="Card image (optional)" value={tool.posterUrl} onChange={(url) => set({ ...tool, posterUrl: url })} testId={`brand-tool-${i}`}
            hint="Shows at the top of the card. JPG, PNG, WebP or GIF up to 10 MB; 16:9 fits best." />
        </div>
        <div className="sm:col-span-2"><HoverField value={tool.hoverText} onChange={(v) => set({ ...tool, hoverText: v })} testId={`brand-tool-${i}`} /></div>
      </CardContent>
    </Card>
  );
}

export function AdminBrandToolkit() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<Loaded>({ queryKey: ["/api/admin/brand-toolkit"] });
  // The creator cards that can be copied: the live ones, as last saved.
  const { data: creator } = useQuery<{ content: CreatorToolkit }>({ queryKey: ["/api/admin/toolkit"] });
  const [draft, setDraft] = useState<BrandToolkit | null>(null);
  const [uploading, setUploading] = useState(0);
  const onBusy = useCallback((delta: number) => setUploading((n) => Math.max(0, n + delta)), []);
  useEffect(() => { if (data && !draft) setDraft(data.content); }, [data, draft]);

  const save = useMutation({
    mutationFn: async (v: BrandToolkit) => (await apiRequest("PUT", "/api/admin/brand-toolkit", v)).json(),
    onSuccess: (v: BrandToolkit) => {
      setDraft(v);
      queryClient.invalidateQueries({ queryKey: ["/api/brand-toolkit"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/brand-toolkit"] });
      toast({ title: "Brand homepage saved", description: "Brands see the changes on their next visit." });
    },
    onError: (err: unknown) => toast({ title: "Not saved", description: serverMessage(err) || "Check the fields and try again.", variant: "destructive" }),
  });

  if (isLoading || !draft) return <Skeleton className="h-96 rounded-xl" />;
  const setTool = (i: number) => (t: BrandTool) => setDraft({ ...draft, tools: draft.tools.map((x, j) => (j === i ? t : x)) });
  const copyFrom = (creator?.content.tools ?? []).filter(toolIsLive);
  const shown = draft.tools.filter(brandToolIsLive).length;
  const clicks = data?.clicks ?? [];

  return (
    <UploadsBusy.Provider value={onBusy}>
      <div className="space-y-6" data-testid="admin-brand-toolkit">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Brand homepage</h2>
            <p className="text-sm text-muted-foreground">The Brand Toolkit every brand sees under their numbers: up to four partner tools. {shown === 0 ? "No card is showing, so the section is hidden." : `${shown} ${shown === 1 ? "card is" : "cards are"} showing.`}</p>
          </div>
          <Button className="gap-2 rounded-full" onClick={() => save.mutate(draft)} disabled={save.isPending || uploading > 0} data-testid="button-save-brand-toolkit">
            <Save className="h-4 w-4" />{save.isPending ? "Saving…" : uploading > 0 ? "Uploading…" : "Save brand homepage"}
          </Button>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {draft.tools.map((t, i) => <BrandToolEditor key={i} i={i} tool={t} set={setTool(i)} copyFrom={copyFrom} />)}
        </div>
        <p className="-mt-2 text-[11px] text-muted-foreground">A card shows once it is switched on and has a name, and either a link or Coming soon.</p>

        <Card>
          <CardHeader><CardTitle className="text-base">Brand tool clicks</CardTitle></CardHeader>
          <CardContent>
            {clicks.length === 0 ? <p className="text-sm text-muted-foreground">No clicks yet.</p> : (
              <table className="w-full text-sm" data-testid="table-brand-tool-clicks">
                <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground"><th className="py-1 font-medium">Tool</th><th className="py-1 text-right font-medium">Last 30 days</th><th className="py-1 text-right font-medium">All time</th></tr></thead>
                <tbody className="divide-y">{clicks.map((c) => <tr key={c.tool_name}><td className="py-2">{c.tool_name}</td><td className="py-2 text-right tabular-nums">{c.last30}</td><td className="py-2 text-right tabular-nums">{c.total}</td></tr>)}</tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </div>
    </UploadsBusy.Provider>
  );
}
