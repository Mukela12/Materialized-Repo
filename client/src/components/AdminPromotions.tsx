/**
 * Admin: partner promotions ("MTRLZD x Clipur", $2,000, client 20-28 Dec
 * 2026). One per partner that rolls the campaign out. The partner is named as
 * it is on their codes (vouchers.partner), so their creators count before the
 * partner has an account; link the account once they sign in and their
 * dashboard shows the same stats as here.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { apiRequest, serverMessage } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PromotionCard } from "@/components/PartnerPromotions";
import { defaultDates, type PromotionReport } from "@shared/partnerPromotions";

interface Choices { labels: string[]; partners: { userId: string; name: string; program: string }[] }

function nextMonth(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
}

function blank() {
  return {
    id: "" as string, partnerLabel: "", partnerUserId: "", title: "", prize: "$2,000", minCreators: "50", enabled: true,
    ...defaultDates(nextMonth())!,
  };
}
type Form = ReturnType<typeof blank>;

export function AdminPromotions() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data } = useQuery<{ promotions: PromotionReport[]; choices: Choices }>({ queryKey: ["/api/admin/promotions"] });
  const [form, setForm] = useState<Form>(blank);
  const [month, setMonth] = useState(nextMonth());
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        partnerLabel: form.partnerLabel, partnerUserId: form.partnerUserId || null,
        title: form.title.trim() || `MTRLZD x ${form.partnerLabel.trim()}`, prize: form.prize, minCreators: Number(form.minCreators) || 50,
        enabled: form.enabled, entriesOpen: form.entriesOpen, entriesClose: form.entriesClose, measureFrom: form.measureFrom,
        measureUntil: form.measureUntil, announceOn: form.announceOn,
      };
      return (await apiRequest(form.id ? "PATCH" : "POST", form.id ? `/api/admin/promotions/${form.id}` : "/api/admin/promotions", body)).json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/promotions"] });
      toast({ title: "Promotion saved", description: `${form.title.trim() || `MTRLZD x ${form.partnerLabel.trim()}`} is set.` });
      setForm(blank());
    },
    onError: (err) => toast({ title: "Couldn't save", description: serverMessage(err) || "Please try again.", variant: "destructive" }),
  });

  const useMonth = (m: string) => {
    setMonth(m);
    const d = defaultDates(m);
    if (d) setForm((f) => ({ ...f, ...d }));
  };

  const promotions = data?.promotions ?? [];
  const choices = data?.choices ?? { labels: [], partners: [] };

  return (
    <Card className="mt-6" data-testid="admin-promotions">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><Trophy className="h-4 w-4" /> Partner promotions</CardTitle>
        <CardDescription>
          A cash prize for the most engaged shoppable video, open only to one partner's creators. Creators see an Enter the
          promotion box when they publish while entries are open. It is valid once the minimum number of the partner's creators
          are active. MTRLZD pays the prize.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {promotions.map((p) => (
          <div key={p.id} className="space-y-3 rounded-panel border p-4">
            <PromotionCard report={p} showPartner top={50} />
            <Button size="sm" variant="outline" onClick={() => setForm({
              id: p.id, partnerLabel: p.partnerLabel, partnerUserId: p.partnerUserId ?? "", title: p.title, prize: p.prize,
              minCreators: String(p.minCreators), enabled: p.enabled, entriesOpen: p.entriesOpen, entriesClose: p.entriesClose,
              measureFrom: p.measureFrom, measureUntil: p.measureUntil, announceOn: p.announceOn,
            })} data-testid={`button-edit-promotion-${p.id}`}>Edit</Button>
          </div>
        ))}

        <div className="space-y-3 rounded-panel border bg-muted/30 p-4" data-testid="promotion-form">
          <p className="text-sm font-medium">{form.id ? "Edit promotion" : "New promotion"}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pp-label">Partner name, as on their codes</Label>
              <Input id="pp-label" list="pp-labels" value={form.partnerLabel} onChange={set("partnerLabel")} placeholder="Clipur" data-testid="input-pp-label" />
              <datalist id="pp-labels">{choices.labels.map((l) => <option key={l} value={l} />)}</datalist>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pp-user">Partner account (shows them the stats)</Label>
              <select id="pp-user" value={form.partnerUserId} onChange={set("partnerUserId")} className="h-10 w-full rounded-full border bg-background px-4 text-base" data-testid="select-pp-user">
                <option value="">Not signed up yet</option>
                {choices.partners.map((p) => <option key={p.userId} value={p.userId}>{p.program} ({p.name})</option>)}
              </select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="pp-title">Title</Label><Input id="pp-title" value={form.title} onChange={set("title")} placeholder={`MTRLZD x ${form.partnerLabel.trim() || "Clipur"}`} data-testid="input-pp-title" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label htmlFor="pp-prize">Prize</Label><Input id="pp-prize" value={form.prize} onChange={set("prize")} data-testid="input-pp-prize" /></div>
              <div className="space-y-1.5"><Label htmlFor="pp-min">Creators needed</Label><Input id="pp-min" type="number" min={1} value={form.minCreators} onChange={set("minCreators")} data-testid="input-pp-min" /></div>
            </div>
          </div>
          <div className="space-y-1.5 sm:max-w-xs">
            <Label htmlFor="pp-month">Month (fills the dates below)</Label>
            <Input id="pp-month" type="month" value={month} onChange={(e) => useMonth(e.target.value)} data-testid="input-pp-month" />
          </div>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="space-y-1.5"><Label htmlFor="pp-eo">Entries open</Label><Input id="pp-eo" type="date" value={form.entriesOpen} onChange={set("entriesOpen")} data-testid="input-pp-entries-open" /></div>
            <div className="space-y-1.5"><Label htmlFor="pp-ec">Entries close</Label><Input id="pp-ec" type="date" value={form.entriesClose} onChange={set("entriesClose")} data-testid="input-pp-entries-close" /></div>
            <div className="space-y-1.5"><Label htmlFor="pp-mf">Counting from</Label><Input id="pp-mf" type="date" value={form.measureFrom} onChange={set("measureFrom")} data-testid="input-pp-measure-from" /></div>
            <div className="space-y-1.5"><Label htmlFor="pp-mu">Counting until</Label><Input id="pp-mu" type="date" value={form.measureUntil} onChange={set("measureUntil")} data-testid="input-pp-measure-until" /></div>
            <div className="space-y-1.5"><Label htmlFor="pp-an">Winner announced</Label><Input id="pp-an" type="date" value={form.announceOn} onChange={set("announceOn")} data-testid="input-pp-announce" /></div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} data-testid="checkbox-pp-enabled" />
            Switched on
          </label>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => save.mutate()} disabled={save.isPending || !form.partnerLabel.trim()} data-testid="button-pp-save">
              {save.isPending ? "Saving…" : form.id ? "Save changes" : "Create promotion"}
            </Button>
            {form.id && <Button variant="ghost" onClick={() => setForm(blank())}>Cancel</Button>}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
