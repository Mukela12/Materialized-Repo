/**
 * Minting and managing vouchers.
 *
 * The offer this exists for: 20 free creator accounts, given to a brand who
 * subscribes, for a promotional period. Before this there was one shared string
 * in an environment variable — same code for everyone, uncapped, no expiry, and
 * revocable only by rotating it for everybody at once.
 *
 * The seats-remaining column is the point of the screen. "How many of my twenty
 * are left" is the question a brand asks, and it needs answering without anyone
 * running a query.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { readCsvCells, normalizeHeader, findColumn, isCsvFile } from "@/lib/csvImport";
import { apiRequest, serverMessage } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { copyText } from "@/lib/clipboard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { voucherInstantToDay } from "@shared/voucherDates";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Ticket, Copy, Ban, Check, Download, Upload, CalendarClock } from "lucide-react";
import { exportToCsv } from "@/lib/exportCsv";
import { Checkbox } from "@/components/ui/checkbox";
import { VoucherBulkBar } from "@/components/VoucherBulkBar";

interface VoucherRow {
  id: string;
  code: string;
  label: string | null;
  grantType: "free_access" | "waive_setup_fee";
  roleRestriction: string | null;
  maxRedemptions: number | null;
  redemptionCount: number;
  seatsRemaining: number | null;
  /** Null means usable immediately — how every code behaved before 0027. */
  activeFrom: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  /** Groups one mint — "the 80 I gave Vogue". */
  batchId: string | null;
  /** Who it was handed to. Free text: most recipients have no account yet. */
  assignedTo: string | null;
  /** Which partner within that batch. Filled in by the organizer, not by us. */
  partner: string | null;
  /** Brand codes: creator passes the brand gets. Null means the usual limit. */
  creatorPasses?: number | null;
  /** Creator codes: extra commission % for the creator, for creatorBonusMonths. */
  creatorBonusPct?: string | null;
  creatorBonusMonths?: number | null;
  /** The partner credited with this code's sign-ups. */
  referrerUserId?: string | null;
  /** That partner's account email, for showing and editing in the table. */
  referrerEmail?: string | null;
  /** Who actually redeemed it, once someone has. */
  redeemedBy: string | null;
}

/** The GTM offer, prefilled — it is the reason this screen exists. */
const GTM_DEFAULTS = {
  label: "GTM: creator seats",
  grantType: "free_access" as const,
  roleRestriction: "creator",
  maxRedemptions: "1",
  /**
   * One code unless asked for more (client, 16 Nov 2026): at 20, making one
   * pass for one person minted twenty, and the count field sits off-screen on
   * a laptop. The button still says the count whenever it is above one.
   */
  quantity: "1",
  assignedTo: "",
};

/**
 * "affiliate" is the database word; "Publisher" is the word the client and her
 * partners use, and the word on the signup form. Showing the internal one on a
 * screen used to hand out codes invites handing a publisher a brand code.
 */
function roleLabel(role: string | null): string {
  if (role === "affiliate") return "Publisher";
  if (role === "brand") return "Brand";
  if (role === "creator") return "Creator";
  return "Any";
}

export function VoucherManager() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState({ ...GTM_DEFAULTS, code: "", activeFrom: "", expiresAt: "", creatorPasses: "", referrerEmail: "", creatorBonusPct: "", creatorBonusMonths: "" });
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [editingPartner, setEditingPartner] = useState<Record<string, string>>({});
  /**
   * Which recipient's codes to show.
   *
   * One partner's allocation is 80 codes, and there is more than one partner.
   * An unfiltered list is several hundred rows in which "have Liverpool's
   * brands started signing up" is unanswerable by eye, and the CSV handed to a
   * partner would contain every other partner's codes.
   */
  const [recipient, setRecipient] = useState<string>("all");
  // Narrows the table (and so what "select all" picks) to one kind of code,
  // e.g. every publisher code given to Brooklyn. The batch "Set dates" button
  // still acts on everything given to the recipient, as its dialog says.
  const [typeFilter, setTypeFilter] = useState<"all" | "creator" | "brand" | "affiliate">("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  useEffect(() => { setSelected(new Set()); }, [recipient, typeFilter]);
  const [copied, setCopied] = useState<string | null>(null);
  const [datesOpen, setDatesOpen] = useState(false);
  const [dates, setDates] = useState({ activeFrom: "", expiresAt: "" });
  const partnerFileRef = useRef<HTMLInputElement>(null);

  const { data: vouchers = [], isLoading } = useQuery<VoucherRow[]>({
    queryKey: ["/api/admin/vouchers"],
  });

  const create = useMutation({
    mutationFn: (body: any) => apiRequest("POST", "/api/admin/vouchers", body),
    onSuccess: async (res: any) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/vouchers"] });
      const body = typeof res?.json === "function" ? await res.json() : res;
      setForm({ ...GTM_DEFAULTS, code: "", activeFrom: "", expiresAt: "", creatorPasses: "", referrerEmail: "", creatorBonusPct: "", creatorBonusMonths: "" });
      toast({
        title: body?.count > 1 ? `${body.count} vouchers created` : "Voucher created",
        description: body?.count > 1 ? "Export them as CSV to hand to a partner." : undefined,
      });
    },
    onError: (e: any) => toast({ title: e?.message ?? "Could not create voucher", variant: "destructive" }),
  });

  const assign = useMutation({
    mutationFn: ({ id, assignedTo }: { id: string; assignedTo: string }) =>
      apiRequest("PATCH", `/api/admin/vouchers/${id}/assignee`, { assignedTo }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/vouchers"] }),
  });

  const setPartner = useMutation({
    mutationFn: ({ id, partner }: { id: string; partner: string }) =>
      apiRequest("PATCH", `/api/admin/vouchers/${id}/partner`, { partner }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/vouchers"] }),
    onError: () => toast({ title: "Could not save partner", variant: "destructive" }),
  });

  /** Who is credited with the code's sign-ups: the partner's account email. */
  const [referrerReset, setReferrerReset] = useState(0);
  const setReferrer = useMutation({
    mutationFn: ({ id, email }: { id: string; email: string }) =>
      apiRequest("PATCH", `/api/admin/vouchers/${id}/referrer`, { email }),
    onSuccess: (_b, vars) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/vouchers"] });
      toast({ title: vars.email ? "Partner credited" : "Partner credit removed" });
    },
    onError: (e: Error) => {
      // Put the saved value back in the box, so it never shows an email that was refused.
      setReferrerReset((n) => n + 1);
      toast({ title: "Could not credit that partner", description: serverMessage(e), variant: "destructive" });
    },
  });

  const revoke = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `/api/admin/vouchers/${id}/revoke`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/vouchers"] });
      toast({ title: "Voucher revoked", description: "Accounts already created with it keep their access." });
    },
  });

  /**
   * Read the PARTNER column back out of the organizer's spreadsheet.
   *
   * Parsed in the browser and posted as rows, matching the creator-invite
   * importer — the server never sees a file, and only code+partner crosses.
   */
  const importPartners = useMutation({
    mutationFn: (entries: Array<{ code: string; partner: string }>) =>
      apiRequest("POST", "/api/admin/vouchers/partners", { entries }),
    onSuccess: async (res) => {
      const body = await res.json();
      qc.invalidateQueries({ queryKey: ["/api/admin/vouchers"] });
      // Naming the unmatched codes matters: a spreadsheet edited by a third
      // party is exactly where a code gets mangled, and a bare count of what
      // failed gives nobody anything to act on.
      const missed: string[] = body.unmatched ?? [];
      toast({
        title: `${body.updated} code${body.updated === 1 ? "" : "s"} updated`,
        description: missed.length
          ? `${missed.length} not recognised: ${missed.slice(0, 3).join(", ")}${missed.length > 3 ? "…" : ""}`
          : undefined,
        variant: missed.length ? "destructive" : undefined,
      });
    },
    onError: () => toast({ title: "Import failed", variant: "destructive" }),
  });

  const onPartnerFile = (file: File) => {
    if (!isCsvFile(file)) {
      toast({ title: "That isn't a CSV file", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      // lib/csvImport.ts: a stray row with a field too many used to fail the
      // whole file ("Could not read that CSV"), which is what an organizer's
      // edited spreadsheet tends to have.
      const cells = readCsvCells(String(reader.result ?? ""));
      const headers = (cells[0] ?? []).map(normalizeHeader);
      const codeCol = findColumn(headers, ["code", "vouchercode", "voucher"]);
      const partnerCol = findColumn(headers, ["partner", "partnername", "brand", "brandname"]);
      const entries = codeCol === -1 || partnerCol === -1 ? [] : cells.slice(1)
        .map(r => ({ code: (r[codeCol] ?? "").trim(), partner: (r[partnerCol] ?? "").trim() }))
        .filter(r => r.code && r.partner);

      if (entries.length === 0) {
        toast({
          title: "Nothing to import",
          description: "The file needs a 'Code' column and a filled-in 'PARTNER' column.",
          variant: "destructive",
        });
        return;
      }
      importPartners.mutate(entries);
    };
    reader.readAsText(file);
  };

  /** Dates for a whole batch — nobody sets 81 codes one at a time. */
  const setWindow = useMutation({
    mutationFn: (vars: { assignedTo: string; activeFrom: string | null; expiresAt: string | null }) =>
      apiRequest("PATCH", "/api/admin/vouchers/window", vars),
    onSuccess: async (res) => {
      const body = await res.json();
      qc.invalidateQueries({ queryKey: ["/api/admin/vouchers"] });
      setDatesOpen(false);
      toast({ title: `Dates set on ${body.updated} code${body.updated === 1 ? "" : "s"}` });
    },
    onError: async (err: any) => {
      const detail = serverMessage(err);
      toast({ title: "Could not set dates", description: detail || undefined, variant: "destructive" });
    },
  });

  const copy = async (code: string) => {
    if (!(await copyText(code))) {
      toast({ title: "Couldn't copy", description: code, variant: "destructive" });
      return;
    }
    setCopied(code);
    setTimeout(() => setCopied(null), 1500);
  };

  /** Recipients that actually have codes, for the filter. */
  const recipients = Array.from(
    new Set(vouchers.map(v => v.assignedTo?.trim()).filter((x): x is string => !!x)),
  ).sort((a, b) => a.localeCompare(b));

  const shown = recipient === "all"
    ? vouchers
    : vouchers.filter(v => (v.assignedTo?.trim() ?? "") === recipient);

  /** What this allocation is made of — she orders them 50 brand / 30 publisher. */
  const tally = shown.reduce((acc, v) => {
    const k = roleLabel(v.roleRestriction);
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);
  const redeemed = shown.filter(v => v.redemptionCount > 0).length;

  const visible = typeFilter === "all" ? shown : shown.filter(v => v.roleRestriction === typeFilter);
  const allVisibleSelected = visible.length > 0 && visible.every(v => selected.has(v.id));
  const someVisibleSelected = visible.some(v => selected.has(v.id));
  const toggle = (id: string, on: boolean) => setSelected(prev => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const selectedIds = visible.filter(v => selected.has(v.id)).map(v => v.id);
  const selectedUsed = visible.filter(v => selected.has(v.id) && v.redemptionCount > 0).length;

  const status = (v: VoucherRow) => {
    if (v.revokedAt) return <Badge variant="destructive">Revoked</Badge>;
    if (v.expiresAt && new Date(v.expiresAt) <= new Date()) return <Badge variant="secondary">Expired</Badge>;
    if (v.seatsRemaining === 0) return <Badge variant="secondary">Fully used</Badge>;
    return <Badge>Active</Badge>;
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Ticket className="h-4 w-4" />
            Create a voucher
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Leave the code blank to generate one. Codes avoid characters that get misread
            when read aloud, so they are safe to give out over the phone.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label>What it is for</Label>
              <Input
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder="GTM: Nike, 20 creator seats"
                data-testid="input-voucher-label"
              />
            </div>
            <div>
              <Label>Who you are giving them to</Label>
              <Input
                value={form.assignedTo}
                onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}
                placeholder="Vogue, Selfridges, a partner's name…"
                data-testid="input-voucher-assignee"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Applies to every code in this batch. You can change it per code later.
              </p>
            </div>
            <div>
              <Label>Code (optional)</Label>
              <Input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="leave blank to generate"
                data-testid="input-voucher-code"
              />
            </div>
            <div>
              <Label>Grants</Label>
              <Select value={form.grantType} onValueChange={(v) => setForm({ ...form, grantType: v as any })}>
                <SelectTrigger data-testid="select-voucher-grant"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="free_access">Free access (no subscription)</SelectItem>
                  <SelectItem value="waive_setup_fee">Waive the $29 setup fee</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Who can use it</Label>
              <Select
                value={form.roleRestriction || "any"}
                onValueChange={(v) => setForm({ ...form, roleRestriction: v === "any" ? "" : v })}
              >
                <SelectTrigger data-testid="select-voucher-role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any account type</SelectItem>
                  <SelectItem value="creator">Creators only</SelectItem>
                  <SelectItem value="brand">Brands only</SelectItem>
                  <SelectItem value="affiliate">Publishers only</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>How many codes to create</Label>
              <Input
                type="number" min={1} max={200}
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                data-testid="input-voucher-quantity"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Separate codes, one per recipient, so you can see who used which and
                revoke just one.
              </p>
            </div>
            <div>
              <Label>How many times EACH can be used</Label>
              <Input
                type="number" min={1}
                value={form.maxRedemptions}
                onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value })}
                placeholder="blank = unlimited"
                data-testid="input-voucher-max"
              />
            </div>
            <div>
              <Label>Active from (optional)</Label>
              <Input
                type="date"
                value={form.activeFrom}
                onChange={(e) => setForm({ ...form, activeFrom: e.target.value })}
                data-testid="input-voucher-active-from-new"
              />
            </div>
            <div>
              <Label title="Last day the code works, through midnight New York time">Expires (optional)</Label>
              <Input
                type="date"
                value={form.expiresAt}
                onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
                data-testid="input-voucher-expiry"
              />
            </div>
            {form.roleRestriction === "brand" && (
              <div>
                <Label>Creator passes for each brand (optional)</Label>
                <Input
                  type="number"
                  min={0}
                  max={1000}
                  placeholder="leave blank for the usual limit"
                  value={form.creatorPasses}
                  onChange={(e) => setForm({ ...form, creatorPasses: e.target.value })}
                  data-testid="input-voucher-creator-passes"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  How many creators each brand can invite with a free pass, e.g. 10 for Brooklyn.
                </p>
              </div>
            )}
            <div>
              <Label>Credit to partner (optional)</Label>
              <Input
                type="email"
                placeholder="the partner's account email"
                value={form.referrerEmail}
                onChange={(e) => setForm({ ...form, referrerEmail: e.target.value })}
                data-testid="input-voucher-referrer"
              />
              <p className="text-xs text-muted-foreground mt-1">
                They earn their commission on the sales of whoever joins with these codes. Set their % under Partners.
              </p>
            </div>
            {(form.roleRestriction === "creator" || !form.roleRestriction) && (
              <div>
                <Label>Creator bonus (optional)</Label>
                <div className="flex gap-2">
                  <Input
                    type="number" min={0.5} max={8} step={0.5}
                    placeholder="% e.g. 5"
                    value={form.creatorBonusPct}
                    onChange={(e) => setForm({ ...form, creatorBonusPct: e.target.value })}
                    data-testid="input-voucher-creator-bonus"
                  />
                  <Input
                    type="number" min={1} max={60}
                    placeholder="months (3)"
                    value={form.creatorBonusMonths}
                    onChange={(e) => setForm({ ...form, creatorBonusMonths: e.target.value })}
                    data-testid="input-voucher-creator-bonus-months"
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  The creator earns this % of their own sales for that many months.
                </p>
              </div>
            )}
          </div>

          <Button
            onClick={() => create.mutate({
              ...form,
              quantity: Number(form.quantity) || 1,
              code: form.code || undefined,
              roleRestriction: form.roleRestriction || undefined,
              maxRedemptions: form.maxRedemptions || null,
              activeFrom: form.activeFrom || null,
              expiresAt: form.expiresAt || null,
              creatorPasses: form.roleRestriction === "brand" && form.creatorPasses !== "" ? Number(form.creatorPasses) : null,
              referrerEmail: form.referrerEmail.trim() || null,
              creatorBonusPct: (form.roleRestriction === "creator" || !form.roleRestriction) && form.creatorBonusPct !== "" ? Number(form.creatorBonusPct) : null,
              creatorBonusMonths: form.creatorBonusMonths !== "" ? Number(form.creatorBonusMonths) : null,
            })}
            disabled={create.isPending}
            data-testid="button-create-voucher"
          >
            {/* Says the count, because minting eighty codes should not look
                identical to minting one right up until it happens. */}
            {create.isPending
              ? "Creating…"
              : Number(form.quantity) > 1
                ? `Create ${Number(form.quantity)} vouchers`
                : "Create voucher"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <CardTitle className="text-base">Vouchers</CardTitle>
              {shown.length > 0 && (
                <p className="text-xs text-muted-foreground mt-1" data-testid="text-voucher-tally">
                  {shown.length} code{shown.length === 1 ? "" : "s"}
                  {": "}
                  {Object.entries(tally).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(", ")}
                  {redeemed > 0 && ` · ${redeemed} redeemed`}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as typeof typeFilter)}>
                <SelectTrigger className="h-9 w-[150px]" data-testid="select-voucher-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  <SelectItem value="creator">Creator codes</SelectItem>
                  <SelectItem value="brand">Brand codes</SelectItem>
                  <SelectItem value="affiliate">Publisher codes</SelectItem>
                </SelectContent>
              </Select>
              {recipients.length > 0 && (
                <Select value={recipient} onValueChange={setRecipient}>
                  <SelectTrigger className="h-9 w-[200px]" data-testid="select-voucher-recipient">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Everyone ({vouchers.length})</SelectItem>
                    {recipients.map(r => (
                      <SelectItem key={r} value={r}>
                        {r} ({vouchers.filter(v => (v.assignedTo?.trim() ?? "") === r).length})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            <Button
              variant="outline" size="sm" className="gap-1.5"
              disabled={shown.length === 0}
              onClick={() => exportToCsv(
                // Name the file after whose codes are in it, so two partners'
                // spreadsheets cannot be confused for one another on a desktop.
                recipient === "all"
                  ? "mtrlzd-vouchers"
                  : `mtrlzd-vouchers-${recipient.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
                shown, [
                { header: "Code", value: (v) => v.code },
                // PARTNER sits second, right beside the code, because it is the
                // column the organizer is being asked to fill in — at the far
                // right of eleven columns it is missed.
                { header: "PARTNER", value: (v) => v.partner ?? "" },
                { header: "Given to", value: (v) => v.assignedTo ?? "" },
                { header: "For", value: (v) => v.label ?? "" },
                { header: "Grants", value: (v) => v.grantType === "free_access" ? "Free access" : "Setup fee waived" },
                { header: "Who can use", value: (v) => v.roleRestriction ?? "any" },
                { header: "Uses left", value: (v) => v.seatsRemaining == null ? "unlimited" : String(v.seatsRemaining) },
                { header: "Redeemed by", value: (v) => v.redeemedBy ?? "" },
                { header: "Activation", value: (v) => v.activeFrom ? voucherInstantToDay(v.activeFrom, "start") : "" },
                { header: "Expires", value: (v) => v.expiresAt ? voucherInstantToDay(v.expiresAt, "end") : "" },
                { header: "Status", value: (v) => v.revokedAt ? "Revoked" : v.seatsRemaining === 0 ? "Used" : "Active" },
              ])}
              data-testid="button-export-vouchers"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>

            {/* The other half of the round-trip. Hidden input, because a bare
                file picker beside two buttons reads as a broken layout. */}
            <input
              ref={partnerFileRef}
              type="file"
              accept=".csv"
              className="hidden"
              data-testid="input-partner-csv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onPartnerFile(f);
                // Reset so re-picking the same filename fires change again.
                e.target.value = "";
              }}
            />
            <Button
              variant="outline" size="sm" className="gap-1.5"
              disabled={importPartners.isPending}
              onClick={() => partnerFileRef.current?.click()}
              data-testid="button-import-partners"
            >
              <Upload className="h-3.5 w-3.5" />
              {importPartners.isPending ? "Importing…" : "Import PARTNER"}
            </Button>

            {/* Dating a batch needs a batch selected — "all" is not one. */}
            <Button
              variant="outline" size="sm" className="gap-1.5"
              disabled={recipient === "all" || shown.length === 0}
              title={recipient === "all" ? "Pick a recipient first" : undefined}
              onClick={() => {
                const first = shown[0];
                setDates({
                  activeFrom: first?.activeFrom ? voucherInstantToDay(first.activeFrom, "start") : "",
                  expiresAt: first?.expiresAt ? voucherInstantToDay(first.expiresAt, "end") : "",
                });
                setDatesOpen(true);
              }}
              data-testid="button-set-voucher-dates"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              Set dates
            </Button>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Revoking stops new redemptions. Accounts already created with a voucher keep
            what they were given.
          </p>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : visible.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {vouchers.length === 0
                ? "No vouchers yet."
                : typeFilter !== "all"
                  ? "No codes of that type here."
                  : `No codes for ${recipient}.`}
            </p>
          ) : (
            <>
            {selectedIds.length > 0 && (
              <VoucherBulkBar
                ids={selectedIds}
                brandIds={visible.filter(v => selected.has(v.id) && v.roleRestriction === "brand").map(v => v.id)}
                usedCount={selectedUsed}
                onDone={() => setSelected(new Set())}
              />
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm mz-stack-lg" data-testid="table-vouchers">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground border-b">
                    <th className="py-2 pr-3 w-8">
                      <Checkbox
                        checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                        onCheckedChange={(on) => setSelected(on ? new Set(visible.map(v => v.id)) : new Set())}
                        aria-label={`Select all ${visible.length} codes`}
                        data-testid="checkbox-select-all-vouchers"
                      />
                    </th>
                    <th className="py-2 pr-4">Code</th>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Given to</th>
                    <th className="py-2 pr-4">Partner</th>
                    <th className="py-2 pr-4">Seats left</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((v) => (
                    <tr key={v.id} className={`border-b last:border-0 ${selected.has(v.id) ? "bg-primary/[0.05]" : ""}`} data-testid={`voucher-${v.id}`}>
                      <td className="py-2 pr-3 mz-stack-lead">
                        <Checkbox
                          checked={selected.has(v.id)}
                          onCheckedChange={(on) => toggle(v.id, on === true)}
                          aria-label={`Select ${v.code}`}
                          data-testid={`checkbox-voucher-${v.id}`}
                        />
                      </td>
                      <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap mz-stack-title">
                        <button
                          onClick={() => copy(v.code)}
                          className="inline-flex items-center gap-1.5 hover:underline"
                          title="Copy"
                        >
                          {v.code}
                          {copied === v.code
                            ? <Check className="h-3 w-3 text-primary" />
                            : <Copy className="h-3 w-3 opacity-50" />}
                        </button>
                      </td>
                      {/* WHAT THE CODE IS FOR. An allocation is mixed — 50 brand
                          codes and 30 publisher codes go to the same partner —
                          so without this on screen the only way to tell a brand
                          code from a publisher one is to export the CSV. Handing
                          a publisher a brand code fails at signup, in front of
                          them, days after the code was given out. */}
                      <td className="py-2 pr-4 whitespace-nowrap mz-stack-full">
                        <Badge variant={v.roleRestriction ? "outline" : "secondary"}>
                          {roleLabel(v.roleRestriction)}
                        </Badge>
                        <div className="text-xs text-muted-foreground mt-1">
                          {v.grantType === "free_access" ? "Free access" : "Setup fee waived"}
                        </div>
                        {v.roleRestriction === "brand" && v.creatorPasses != null && (
                          <div className="text-xs text-muted-foreground" data-testid={`text-creator-passes-${v.id}`}>
                            {v.creatorPasses} creator {v.creatorPasses === 1 ? "pass" : "passes"}
                          </div>
                        )}
                        {v.creatorBonusPct != null && Number(v.creatorBonusPct) > 0 && (
                          <div className="text-xs text-muted-foreground" data-testid={`text-creator-bonus-${v.id}`}>
                            {Number(v.creatorBonusPct)}% creator bonus, {v.creatorBonusMonths ?? 12} mo
                          </div>
                        )}
                      </td>
                      <td className="py-2 pr-4 mz-stack-full" data-label="Given to">
                        {/* Free text: most recipients have no account yet, which
                            is the point of a voucher. */}
                        <Input
                          className="h-7 text-xs"
                          placeholder="brand or partner name"
                          defaultValue={v.assignedTo ?? ""}
                          onChange={(e) => setEditing({ ...editing, [v.id]: e.target.value })}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val !== (v.assignedTo ?? "")) assign.mutate({ id: v.id, assignedTo: val });
                          }}
                          data-testid={`input-assignee-${v.id}`}
                        />
                        <div className="text-xs text-muted-foreground mt-1">
                          {v.label ?? "—"}
                          {v.redeemedBy ? ` · used by ${v.redeemedBy}` : ""}
                        </div>
                      </td>
                      {/* PARTNER — which brand within the batch, editable here.
                          The CSV round trip still exists for a file coming back
                          from an organizer, but the festivals are "an ever
                          changing arrangement of brands", so the common case is
                          correcting one row rather than exchanging spreadsheets. */}
                      <td className="py-2 pr-4 mz-stack-full" data-label="Partner">
                        <Input
                          className="h-7 text-xs"
                          placeholder="partner"
                          defaultValue={v.partner ?? ""}
                          onChange={(e) => setEditingPartner({ ...editingPartner, [v.id]: e.target.value })}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val !== (v.partner ?? "")) setPartner.mutate({ id: v.id, partner: val });
                          }}
                          data-testid={`input-partner-${v.id}`}
                        />
                        {/* Who earns the partner share on these sign-ups. Set here
                            once the partner has an account, since their code
                            usually goes out before they sign up. */}
                        <Input
                          key={`${v.id}-${v.referrerEmail ?? ""}-${referrerReset}`}
                          type="email"
                          className="mt-1 h-7 text-xs"
                          placeholder="credit to: email"
                          aria-label={`Partner account credited for ${v.code}`}
                          defaultValue={v.referrerEmail ?? ""}
                          onBlur={(e) => {
                            const val = e.target.value.trim().toLowerCase();
                            if (val !== (v.referrerEmail ?? "")) setReferrer.mutate({ id: v.id, email: val });
                          }}
                          data-testid={`input-referrer-${v.id}`}
                        />
                      </td>
                      <td className="py-2 pr-4 tabular-nums" data-label="Seats left">
                        {v.seatsRemaining == null
                          ? <span className="text-muted-foreground">unlimited</span>
                          : <span>{v.seatsRemaining} of {v.maxRedemptions}</span>}
                      </td>
                      <td className="py-2 pr-4 mz-stack-status">{status(v)}</td>
                      <td className="py-2 text-right mz-stack-full">
                        {!v.revokedAt && (
                          <Button
                            variant="ghost" size="sm" className="gap-1.5"
                            onClick={() => revoke.mutate(v.id)}
                            data-testid={`button-revoke-${v.id}`}
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Revoke
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Setting a window on a live batch can lock people out mid-festival, so
          the dialog states the count and what each empty field means. */}
      <Dialog open={datesOpen} onOpenChange={setDatesOpen}>
        <DialogContent data-testid="dialog-voucher-dates">
          <DialogHeader>
            <DialogTitle>Dates for {recipient}'s codes</DialogTitle>
            <DialogDescription>
              Applies to all {shown.length} code{shown.length === 1 ? "" : "s"} given to {recipient}.
              Codes work from the start of the activation day through the end of the
              expiry day, New York time. Leave either blank to remove that limit.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 pt-2">
            <div className="space-y-2">
              <Label htmlFor="voucher-active-from">Active from</Label>
              <Input
                id="voucher-active-from"
                type="date"
                value={dates.activeFrom}
                onChange={(e) => setDates(d => ({ ...d, activeFrom: e.target.value }))}
                data-testid="input-voucher-active-from"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="voucher-expires-at">Expires</Label>
              <Input
                id="voucher-expires-at"
                type="date"
                value={dates.expiresAt}
                onChange={(e) => setDates(d => ({ ...d, expiresAt: e.target.value }))}
                data-testid="input-voucher-expires-at"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-4">
            <Button variant="outline" onClick={() => setDatesOpen(false)} data-testid="button-cancel-dates">
              Cancel
            </Button>
            <Button
              disabled={setWindow.isPending}
              onClick={() => setWindow.mutate({
                assignedTo: recipient,
                activeFrom: dates.activeFrom || null,
                expiresAt: dates.expiresAt || null,
              })}
              data-testid="button-save-voucher-dates"
            >
              {setWindow.isPending ? "Saving…" : `Apply to ${shown.length} code${shown.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
