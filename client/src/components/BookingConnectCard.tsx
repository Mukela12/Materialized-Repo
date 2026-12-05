/**
 * A hotel's booking platform (client, 2 Dec 2026): "the Hotel (Brand)
 * dashboard where they enter their Booking API (connect their booking
 * platform) and hit Save."
 *
 * A preview, shown to admin accounts only (the server refuses everyone else).
 * Saving records the platform, the property and the key so the connection can
 * be set up; it does not book anything by itself, and the saved state says
 * what happens next. The key is never sent back: only its last four characters.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BedDouble, Check, KeyRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient, serverMessage } from "@/lib/queryClient";
import { BOOKING_PLATFORMS, type BookingConnectionView } from "@shared/bookingConnection";

const KEY = ["/api/integrations/booking"];
type Loaded = { connection: BookingConnectionView | null };

export function BookingConnectCard() {
  const { toast } = useToast();
  const { data, isLoading, isError } = useQuery<Loaded>({ queryKey: KEY });
  const saved = data?.connection ?? null;

  const [editing, setEditing] = useState(false);
  const [platform, setPlatform] = useState("");
  const [propertyName, setPropertyName] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [bookingUrl, setBookingUrl] = useState("");
  /** True for a moment after a save, so the tick draws once. */
  const [justSaved, setJustSaved] = useState(false);

  // Editing starts from what is saved. The key is never sent to the browser,
  // so its field starts empty and an empty field keeps the saved key.
  useEffect(() => {
    if (!editing || !saved) return;
    setPlatform(saved.platform);
    setPropertyName(saved.propertyName);
    setPropertyId(saved.propertyId);
    setBookingUrl(saved.bookingUrl ?? "");
    setApiKey("");
  }, [editing, saved]);

  const save = useMutation({
    mutationFn: async () => (await apiRequest("PUT", "/api/integrations/booking", { platform, propertyName, propertyId, apiKey, bookingUrl })).json() as Promise<Loaded>,
    onSuccess: (r) => {
      queryClient.setQueryData(KEY, r);
      setEditing(false);
      setApiKey("");
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1600);
    },
    onError: (err: unknown) => toast({ title: "Not saved", description: serverMessage(err) || "Check the form and try again.", variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: async () => (await apiRequest("DELETE", "/api/integrations/booking")).json() as Promise<Loaded>,
    onSuccess: (r) => {
      queryClient.setQueryData(KEY, r);
      setPlatform(""); setPropertyName(""); setPropertyId(""); setApiKey(""); setBookingUrl("");
      toast({ title: "Booking platform removed" });
    },
    onError: (err: unknown) => toast({ title: "Not removed", description: serverMessage(err) || "Please try again.", variant: "destructive" }),
  });

  const showForm = !saved || editing;
  const ready = !!platform && propertyName.trim().length >= 2 && propertyId.trim().length >= 1 && (apiKey.trim().length >= 8 || (!!saved && apiKey.trim().length === 0));

  return (
    <Card data-testid="card-booking-platform">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg font-semibold">
          <BedDouble className="h-5 w-5" aria-hidden="true" />
          Connect Your Booking Platform
          <Badge variant="secondary" className="px-2 py-0 text-[10px] font-medium" data-testid="badge-booking-preview">Preview</Badge>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          For hotels. Link your booking engine and BOOK NOW on your videos opens your rooms and rates inside the video.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : isError ? (
          <p className="text-sm text-muted-foreground">Your booking platform could not load. Try again in a moment.</p>
        ) : showForm ? (
          <form
            className="space-y-4"
            onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }}
            data-testid="form-booking-platform"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="booking-platform">Booking platform</Label>
                <Select value={platform} onValueChange={setPlatform}>
                  <SelectTrigger id="booking-platform" data-testid="select-booking-platform">
                    <SelectValue placeholder="Choose your platform" />
                  </SelectTrigger>
                  <SelectContent>
                    {BOOKING_PLATFORMS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="booking-property-name">Hotel name</Label>
                <Input id="booking-property-name" value={propertyName} onChange={(e) => setPropertyName(e.target.value)} placeholder="Château de la Rivière" maxLength={120} autoComplete="organization" data-testid="input-booking-property-name" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="booking-property-id">Property ID</Label>
                <Input id="booking-property-id" value={propertyId} onChange={(e) => setPropertyId(e.target.value)} placeholder="The ID your platform gives the hotel" maxLength={80} autoComplete="off" spellCheck={false} data-testid="input-booking-property-id" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="booking-api-key">Booking API key</Label>
                <Input id="booking-api-key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={saved ? `Saved, ending ${saved.keyEnding || "····"}. Leave empty to keep it` : "Paste the key from your platform"} maxLength={400} autoComplete="off" spellCheck={false} data-testid="input-booking-api-key" />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="booking-url">Booking page address <span className="font-normal text-muted-foreground">(optional)</span></Label>
                <Input id="booking-url" type="url" inputMode="url" value={bookingUrl} onChange={(e) => setBookingUrl(e.target.value)} placeholder="https://book.yourhotel.com" maxLength={500} autoComplete="url" spellCheck={false} data-testid="input-booking-url" />
              </div>
            </div>
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Your key is encrypted when it is saved and is never shown again.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="rounded-full" disabled={!ready || save.isPending} data-testid="button-save-booking-platform">
                {save.isPending ? "Saving…" : "Save"}
              </Button>
              {editing && (
                <Button type="button" variant="ghost" className="rounded-full" onClick={() => setEditing(false)} disabled={save.isPending} data-testid="button-cancel-booking-platform">Cancel</Button>
              )}
            </div>
          </form>
        ) : saved ? (
          <div className="space-y-4" data-testid="booking-platform-saved">
            <div className="flex items-center gap-3 rounded-inner border bg-muted/30 p-4">
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white ${justSaved ? "mz-saved-pop" : ""}`}
                aria-hidden="true"
              >
                <Check className="h-5 w-5" strokeWidth={3} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold" data-testid="text-booking-property">{saved.propertyName}</p>
                <p className="truncate text-xs text-muted-foreground" data-testid="text-booking-detail">
                  {saved.platformLabel} · Property {saved.propertyId}{saved.keyEnding ? ` · Key ending ${saved.keyEnding}` : ""}
                </p>
              </div>
              <Badge className="shrink-0 border-0 bg-emerald-600/15 text-emerald-700 dark:text-emerald-300" data-testid="badge-booking-status">
                {saved.status === "connected" ? "Connected" : "Saved"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground" role="status">
              {saved.status === "connected"
                ? "BOOK NOW on your videos opens your rooms and rates inside the video."
                : `Saved. We set up the connection with ${saved.platformLabel} and tell you when BOOK NOW is live on your videos.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="rounded-full" onClick={() => setEditing(true)} data-testid="button-edit-booking-platform">Edit</Button>
              <Button type="button" variant="ghost" className="rounded-full text-muted-foreground" onClick={() => remove.mutate()} disabled={remove.isPending} data-testid="button-remove-booking-platform">
                {remove.isPending ? "Removing…" : "Remove"}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
