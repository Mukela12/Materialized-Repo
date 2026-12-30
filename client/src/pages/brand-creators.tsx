import { useEffect, useState, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { EmptyState } from "@/components/EmptyState";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Mail, Users, Send, Clock, CheckCircle, XCircle, Upload, FileText, AlertCircle, Download, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient, serverMessage } from "@/lib/queryClient";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import type { CreatorInvitation } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { parseContactCsv, isCsvFile } from "@/lib/csvImport";
import { CsvFormatHint } from "@/components/CsvFormatHint";
import { CreatorPassesLeft, useInvitePasses } from "@/components/CreatorPassesLeft";
import { ImportProgramButton } from "@/components/ImportProgramButton";

/**
 * The invitation a brand sends a creator, supplied by the client verbatim.
 *
 * A DEFAULT, not a placeholder. It was a placeholder, which meant the field was
 * submitted empty unless the brand wrote something themselves — so the copy the
 * client wanted sent was precisely the copy that never got sent.
 *
 * Falls back to wording that still reads correctly when the brand name is not
 * to hand.
 */
/**
 * The date comes from /api/brands/invite-offer, which follows the inviting
 * brand's own offer (Brooklyn ended 31 October, Liverpool 30 November) and
 * never returns a day that has passed. Until it loads the message names no
 * date: the fallback here used to be a fixed "31 October", which the form
 * still showed in December (UI review, 28 Dec 2026).
 */
export const INVITE_MESSAGE = (brand?: string, offerEnds?: string) =>
  `As part of the digitalization of ${brand?.trim() || "our brand"}, we are working on a new ` +
  `medium of digital entertainment. We're inviting you to join MTRLZD with subscription-free ` +
  `use${offerEnds ? ` until ${offerEnds}` : ""}, where you can upload your videos, tag our brand, and engage better ` +
  `with video commerce!`;


const inviteCreatorSchema = z.object({
  creatorName: z.string().min(1, "Creator name is required"),
  creatorEmail: z.string().email("Valid email is required"),
  contentCategory: z.string().optional(),
  message: z.string().optional(),
});

type InviteCreatorForm = z.infer<typeof inviteCreatorSchema>;

interface ParsedCSVRow {
  creatorName: string;
  email: string;
  category?: string;
  message?: string;
  error?: string;
  isValid: boolean;
}

export default function BrandCreators() {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inviteCardRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState("single");
  const [csvData, setCsvData] = useState<ParsedCSVRow[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const { data: invitations = [], isLoading } = useQuery<CreatorInvitation[]>({
    queryKey: ["/api/brands/creator-invites"],
  });

  const { data: offer } = useQuery<{ endsAt: string; label: string }>({
    queryKey: ["/api/brands/invite-offer"],
    queryFn: () => fetch("/api/brands/invite-offer", { credentials: "include" }).then((r) => r.json()),
    retry: false,
  });

  const form = useForm<InviteCreatorForm>({
    resolver: zodResolver(inviteCreatorSchema),
    defaultValues: {
      creatorName: "",
      creatorEmail: "",
      contentCategory: "",
      message: INVITE_MESSAGE(),
    },
  });

  /**
   * Swap in the brand's real date once it loads — but never over typing. A
   * form that rewrites what someone has already written is worse than a
   * default that is a few hundred milliseconds late.
   */
  useEffect(() => {
    if (!offer?.label) return;
    const current = form.getValues("message");
    if (!current || current === INVITE_MESSAGE()) {
      form.setValue("message", INVITE_MESSAGE(undefined, offer.label));
    }
  }, [offer?.label]);

  const inviteMutation = useMutation({
    mutationFn: async (data: InviteCreatorForm) => {
      return apiRequest("POST", "/api/brands/invite-creator", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/brands/creator-invites"] });
      queryClient.invalidateQueries({ queryKey: ["/api/brands/invite-passes"] });
      toast({
        title: "Invitation Sent",
        description: "The creator has been invited to join your network.",
      });
      form.reset();
    },
    onError: (err: unknown) => {
      toast({
        title: "Invitation not sent",
        description: serverMessage(err) || "Something went wrong. Please try again.",
        variant: "destructive",
      });
    },
  });

  const bulkInviteMutation = useMutation({
    mutationFn: async (data: { invitations: ParsedCSVRow[] }) => {
      // The JSON, not the Response: this returned the raw response, so the
      // success message read "undefined invitations sent successfully."
      const res = await apiRequest("POST", "/api/brands/invite-creators/bulk", {
        invitations: data.invitations.filter(row => row.isValid).map(row => ({
          creatorName: row.creatorName,
          email: row.email,
          category: row.category,
          message: row.message,
        })),
      });
      return (await res.json()) as { created: number; errors?: { index: number; error: string }[] };
    },
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: ["/api/brands/creator-invites"] });
      queryClient.invalidateQueries({ queryKey: ["/api/brands/invite-passes"] });
      const notSent = response.errors ?? [];
      const reasons = Array.from(new Set(notSent.map((e) => e.error))).join(", ");
      toast({
        title: `${response.created} ${response.created === 1 ? "invitation" : "invitations"} sent`,
        description: notSent.length
          ? `${notSent.length} not sent (${reasons}).`
          : "Each creator gets an email with their own free pass.",
        variant: notSent.length && response.created === 0 ? "destructive" : undefined,
      });
      setCsvData([]);
      setActiveTab("single");
    },
    onError: async (err: any) => {
      const detail = serverMessage(err);
      toast({
        title: "Invitations not sent",
        description: detail || "Something went wrong. Please try again.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: InviteCreatorForm) => {
    inviteMutation.mutate(data);
  };

  // One reader for every import (lib/csvImport.ts): a bad row is marked on
  // its own row instead of failing the whole file, and headings are matched
  // loosely ("Full Name", "Email Address", First/Last columns).
  const parseCSV = (content: string): ParsedCSVRow[] => {
    const { rows, problem } = parseContactCsv(content, {
      extras: {
        category: ["category", "contentcategory", "niche"],
        message: ["message", "personalmessage", "note", "notes"],
      },
    });
    if (problem) {
      toast({ title: "Couldn't read that file", description: problem, variant: "destructive" });
      return [];
    }
    return rows.map((r) => ({
      creatorName: r.name,
      email: r.email,
      category: r.extras.category,
      message: r.extras.message,
      error: r.error,
      isValid: !r.error,
    }));
  };

  const handleFileSelect = (file: File) => {
    if (!isCsvFile(file)) {
      toast({
        title: "That isn't a CSV file",
        description: "Save your spreadsheet as CSV first. Tap the (i) for how.",
        variant: "destructive",
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      const parsed = parseCSV(content);
      setCsvData(parsed);
      if (parsed.length > 0) {
        setActiveTab("bulk");
      }
    };
    reader.readAsText(file);
  };

  /**
   * Import Influencer Program: open the CSV tab, bring it into view and, when
   * no file is loaded yet, open the file picker. The picker is opened a frame
   * later because the tab's contents are only on the page once it is chosen.
   */
  const openImport = (pick = true) => {
    setActiveTab("bulk");
    requestAnimationFrame(() => {
      inviteCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (pick) fileInputRef.current?.click();
    });
  };

  // Arriving from the dashboard's button (?import=1): the CSV tab, in view. No
  // picker: a browser only opens one on a click made on this page.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("import") === "1") openImport(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFileSelect(file);
  };

  const downloadTemplate = () => {
    const template = 'Name,Email,Category,Message\nJohn Doe,john@example.com,Fashion,"Hi John, welcome to our brand"\nJane Smith,jane@example.com,Beauty,';
    const blob = new Blob([template], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "creator_invite_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const removeCSVRow = (index: number) => {
    setCsvData(prev => prev.filter((_, i) => i !== index));
  };

  const getStatusBadge = (status: string | null) => {
    switch (status) {
      case "pending":
        return <Badge variant="outline" className="gap-1"><Clock className="h-3 w-3" /> Pending</Badge>;
      case "sent":
        return <Badge variant="outline" className="gap-1 border-blue-500 text-blue-600 dark:text-blue-400"><Send className="h-3 w-3" /> Sent</Badge>;
      case "accepted":
        return <Badge className="gap-1 border-green-600/25 bg-green-500/10 text-green-700 dark:border-green-400/30 dark:text-green-400"><CheckCircle className="h-3 w-3" /> Accepted</Badge>;
      case "declined":
        return <Badge variant="destructive" className="gap-1"><XCircle className="h-3 w-3" /> Declined</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  const validCount = csvData.filter(r => r.isValid).length;
  const { data: passes } = useInvitePasses();
  const invalidCount = csvData.filter(r => !r.isValid).length;

  return (
    <div className="space-y-6 pb-24 md:pb-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Connect Your Creators</h1>
          <p className="text-muted-foreground mt-1">
            Invite content creators to feature your products in their videos
          </p>
        </div>
        <ImportProgramButton className="w-full shrink-0 sm:w-auto" onClick={() => openImport()} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card ref={inviteCardRef} className="scroll-mt-20">
          <CardHeader>
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <Mail className="h-5 w-5" />
              Send Invitations
            </CardTitle>
            <CardDescription>
              Invite creators individually or import from a CSV file. Each one gets a free pass.
            </CardDescription>
            <CreatorPassesLeft className="mt-2 self-start" />
          </CardHeader>
          <CardContent>
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="grid w-full grid-cols-2 mb-4">
                <TabsTrigger value="single" data-testid="tab-single-invite">Single Invite</TabsTrigger>
                <TabsTrigger value="bulk" data-testid="tab-bulk-import">
                  CSV Import {csvData.length > 0 && <Badge variant="secondary" className="ml-2">{csvData.length}</Badge>}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="single">
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                    <FormField
                      control={form.control}
                      name="creatorName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Creator Name</FormLabel>
                          <FormControl>
                            <Input 
                              placeholder="Enter creator's name" 
                              {...field}
                              data-testid="input-invite-creator-name"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="creatorEmail"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Creator Email</FormLabel>
                          <FormControl>
                            <Input 
                              type="email"
                              placeholder="creator@example.com" 
                              {...field}
                              data-testid="input-invite-creator-email"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="contentCategory"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Content Category (Optional)</FormLabel>
                          <FormControl>
                            <Input 
                              placeholder="e.g., Fashion, Tech, Beauty, Lifestyle" 
                              {...field}
                              data-testid="input-invite-category"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="message"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Personal Message (Optional)</FormLabel>
                          <FormControl>
                            <Textarea 
                              placeholder={INVITE_MESSAGE()}
                              className="resize-none min-h-[100px]"
                              {...field}
                              data-testid="input-invite-message"
                            />
                          </FormControl>
                          <p className="text-xs text-muted-foreground">Type {"{first_name}"} and each creator sees their own first name.</p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <Button 
                      type="submit" 
                      className="rounded-full gap-2 w-full"
                      disabled={inviteMutation.isPending}
                      data-testid="button-send-creator-invite"
                    >
                      <Send className="h-4 w-4" />
                      {inviteMutation.isPending ? "Sending..." : "Send Invitation"}
                    </Button>
                  </form>
                </Form>
              </TabsContent>

              <TabsContent value="bulk">
                {csvData.length === 0 ? (
                  <div className="space-y-4">
                    <div
                      className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
                        isDragging ? "border-primary bg-primary/5" : "border-muted-foreground/25"
                      }`}
                      onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDrop}
                      data-testid="csv-drop-zone"
                    >
                      <Upload className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
                      <p className="font-medium">Drag and drop a CSV file here</p>
                      <p className="text-sm text-muted-foreground mt-1">or click to browse</p>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleFileSelect(file);
                          // So choosing the same file again (after fixing it) still loads.
                          e.target.value = "";
                        }}
                        data-testid="input-csv-file"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="mt-4"
                        onClick={() => fileInputRef.current?.click()}
                        data-testid="button-browse-csv"
                      >
                        <FileText className="h-4 w-4 mr-2" />
                        Browse Files
                      </Button>
                    </div>
                    <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                      {/* A plain text link: Button's "link" variant was removed with
                          the button rework, so this had been rendering as a full
                          primary button. */}
                      <button
                        type="button"
                        className="inline-flex items-center font-medium text-primary underline-offset-4 hover:underline"
                        onClick={downloadTemplate}
                        data-testid="button-download-template"
                      >
                        <Download className="h-3 w-3 mr-1" />
                        Download template
                      </button>
                      <span>|</span>
                      <span>Up to 200 people</span>
                      <CsvFormatHint
                        required={["Name", "Email"]}
                        optional={["Category", "Message"]}
                        example={["Name,Email,Category", "Jane Smith,jane@example.com,Fashion", "Leo Park,leo@example.com,Beauty"]}
                        note="Each creator gets their own invitation with a free pass."
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary">{validCount} valid</Badge>
                        {invalidCount > 0 && (
                          <Badge variant="destructive">{invalidCount} invalid</Badge>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCsvData([])}
                        data-testid="button-clear-csv"
                      >
                        Clear All
                      </Button>
                    </div>
                    
                    <ScrollArea className="h-[300px] border rounded-lg">
                      <div className="p-2 space-y-2">
                        {csvData.map((row, index) => (
                          <div
                            key={index}
                            className={`flex items-center gap-3 p-2 rounded-md ${
                              row.isValid ? "bg-muted/50" : "bg-destructive/10 border border-destructive/30"
                            }`}
                            data-testid={`csv-row-${index}`}
                          >
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-sm truncate">{row.creatorName || "(no name)"}</p>
                              <p className="text-xs text-muted-foreground truncate">{row.email || "(no email)"}</p>
                              {row.category && (
                                <Badge variant="outline" className="mt-1 text-xs">{row.category}</Badge>
                              )}
                            </div>
                            {row.error ? (
                              <div className="flex items-center gap-1 text-destructive text-xs">
                                <AlertCircle className="h-3 w-3" />
                                {row.error}
                              </div>
                            ) : (
                              <CheckCircle className="h-4 w-4 text-green-500" />
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6"
                              onClick={() => removeCSVRow(index)}
                              data-testid={`button-remove-row-${index}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>

                    {passes && validCount > passes.remaining && (
                      <p className="rounded-inner border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs" data-testid="text-passes-short">
                        {passes.remaining === 0
                          ? `You've used all ${passes.limit} creator passes, so these can't be sent yet.`
                          : `You have ${passes.remaining} creator ${passes.remaining === 1 ? "pass" : "passes"} left, so only the first ${passes.remaining} will be sent.`}
                      </p>
                    )}
                    <Button
                      type="button"
                      className="w-full rounded-full gap-2"
                      disabled={validCount === 0 || bulkInviteMutation.isPending || passes?.remaining === 0}
                      onClick={() => bulkInviteMutation.mutate({ invitations: csvData })}
                      data-testid="button-send-bulk-invites"
                    >
                      <Send className="h-4 w-4" />
                      {bulkInviteMutation.isPending
                        ? "Sending..."
                        : `Send ${Math.min(validCount, passes?.remaining ?? validCount)} ${Math.min(validCount, passes?.remaining ?? validCount) === 1 ? "Invitation" : "Invitations"}`}
                    </Button>
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <Users className="h-5 w-5" />
              Sent Invitations
            </CardTitle>
            <CardDescription>
              {isLoading ? "Loading..." : `${invitations.length} invitations sent`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center gap-3 p-3 border rounded-lg animate-pulse">
                    <div className="h-10 w-10 bg-muted rounded-full" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 bg-muted rounded w-1/2" />
                      <div className="h-3 bg-muted rounded w-3/4" />
                    </div>
                  </div>
                ))}
              </div>
            ) : invitations.length > 0 ? (
              <ScrollArea className="h-[400px]">
                <div className="space-y-3 pr-2">
                  {invitations.map((invite) => (
                    <div 
                      key={invite.id}
                      className="flex items-center gap-3 p-3 border rounded-inner"
                      data-testid={`invitation-item-${invite.id}`}
                    >
                      <Avatar className="h-10 w-10">
                        <AvatarFallback className="bg-primary/20 text-primary">
                          {invite.creatorName.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">{invite.creatorName}</p>
                        <p className="text-sm text-muted-foreground truncate">{invite.email}</p>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          {invite.category && (
                            <Badge variant="secondary" className="text-xs">{invite.category}</Badge>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {invite.invitedAt ? formatDistanceToNow(new Date(invite.invitedAt), { addSuffix: true }) : "Just now"}
                          </span>
                        </div>
                      </div>
                      {getStatusBadge(invite.status)}
                    </div>
                  ))}
                </div>
              </ScrollArea>
            ) : (
              <EmptyState
                variant="inline"
                icon={Users}
                object="mail"
                title="No invitations sent yet"
                description="Invite creators who already feature your products. Their videos become your storefront."
                action={{
                  label: "Invite your first creator",
                  onClick: () => {
                    const el = document.querySelector<HTMLInputElement>('[data-testid="input-invite-creator-name"]');
                    el?.scrollIntoView({ behavior: "smooth", block: "center" });
                    el?.focus({ preventScroll: true });
                  },
                }}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
