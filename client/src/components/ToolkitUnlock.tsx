/**
 * The Creator Toolkit's lock (client, 1 Dec 2026): "an Unlockable feature that
 * Tokens can be used for access ... A lock-barrel icon that jingles on-hover
 * and a message prompt for $15 for one-month access, or to use tokens (rounded
 * corners, not too much text, make this look playful and app-y)."
 *
 * A locked tool card shows what the tool is under a padlock that swings when
 * the card is hovered, focused or scrolled into view. Pressing it opens one
 * small prompt with the two ways in: a month by card, or a wallet token. The
 * prices shown are the server's own (shared/creatorToolkit.ts), and the server
 * never sends a locked viewer a tool's video, code or link.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { Coins, CreditCard, Lock, Ticket } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { tokenLabel, useInvalidateWallet, useTokenBalance, walletPost } from "@/hooks/useWallet";
import { apiRequest, queryClient, serverMessage } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { LordIcon, type LordIconHandle } from "@/components/LordIcon";
import type { ToolkitAccess } from "@shared/creatorToolkit";

export interface UnlockOffer { priceUsd: number; days: number; tokens: number; tokenDays: number }

const LOCK_ICON = "system-solid-90-lock-closed-hover-pinch";

/** "3 months" for 90 days, "one month" for 30, otherwise the days. */
export function periodLabel(days: number): string {
  if (days === 30) return "one month";
  if (days % 30 === 0) return `${days / 30} months`;
  return `${days} days`;
}

export const untilLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long" });

export interface JingleLockHandle {
  /** Swing the lock and squeeze it shut. */
  jingle: () => void;
  /** Play the shackle opening. */
  open: () => void;
}

/**
 * The padlock in its round chip. `jingle()` restarts the swing each time it
 * is called, so a second hover while the first is still settling swings again.
 */
export const JingleLock = forwardRef<JingleLockHandle, { size?: number; className?: string }>(function JingleLock({ size = 56, className }, ref) {
  const swing = useRef<HTMLSpanElement>(null);
  const icon = useRef<LordIconHandle>(null);
  useImperativeHandle(ref, () => ({
    jingle() {
      const el = swing.current;
      if (el) {
        el.classList.remove("mz-jingle");
        void el.offsetWidth; // restart the animation
        el.classList.add("mz-jingle");
      }
      icon.current?.play("hover-pinch");
    },
    open() { icon.current?.play("hover-unlock"); },
  }), []);
  const glyph = Math.round(size * 0.54);
  return (
    <span
      className={cn(
        "flex items-center justify-center rounded-full bg-zinc-950/70 text-white ring-1 ring-white/20 backdrop-blur-md",
        "shadow-[0_10px_24px_-10px_color-mix(in_srgb,var(--tl,#7c3aed)_80%,transparent)]",
        className,
      )}
      style={{ width: size, height: size }}
      data-testid="icon-toolkit-lock"
    >
      <span ref={swing} className="mz-lock flex">
        <LordIcon ref={icon} name={LOCK_ICON} size={glyph} white fallback={<Lock style={{ width: glyph * 0.8, height: glyph * 0.8 }} aria-hidden="true" />} />
      </span>
    </span>
  );
});

/** Swing a lock once when its card is first mostly on screen: phones have no hover. */
export function useJingleOnView(target: React.RefObject<Element>, lock: React.RefObject<JingleLockHandle>) {
  useEffect(() => {
    const el = target.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        // A beat after it arrives, and after the icon has had time to load.
        t = setTimeout(() => lock.current?.jingle(), 700);
        io.disconnect();
      }
    }, { threshold: 0.6 });
    io.observe(el);
    return () => { io.disconnect(); if (t) clearTimeout(t); };
  }, [target, lock]);
}

/**
 * The prompt: a month by card, or a token. Opening it swings the lock; a
 * token that goes through opens it before the prompt closes.
 */
export function UnlockDialog({ open, onOpenChange, offer, access }: {
  open: boolean; onOpenChange: (open: boolean) => void; offer: UnlockOffer; access: ToolkitAccess;
}) {
  const { toast } = useToast();
  const lock = useRef<JingleLockHandle>(null);
  const { balance, isLoading: balanceLoading } = useTokenBalance();
  const invalidateWallet = useInvalidateWallet();
  const enough = balance >= offer.tokens;

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => lock.current?.jingle(), 260);
    return () => clearTimeout(t);
  }, [open]);

  const card = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/toolkit/unlock/checkout", {})).json() as Promise<{ checkoutUrl?: string }>,
    onSuccess: (r) => {
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else toast({ title: "Couldn't start the payment", description: "Please try again.", variant: "destructive" });
    },
    onError: (err: unknown) => toast({ title: "Couldn't start the payment", description: serverMessage(err) || "Please try again.", variant: "destructive" }),
  });

  const token = useMutation({
    mutationFn: async () => walletPost<{ until?: string | null }>("/api/toolkit/unlock/tokens", { seenUntil: access.until }),
    onSuccess: (r) => {
      invalidateWallet();
      if (!r.ok) {
        queryClient.invalidateQueries({ queryKey: ["/api/toolkit"] });
        toast({ title: "Not unlocked", description: r.data.error || "Please try again.", variant: "destructive" });
        return;
      }
      lock.current?.open();
      // Let the shackle open before the prompt goes and the cards change.
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ["/api/toolkit"] });
        onOpenChange(false);
        toast({ title: "Toolkit unlocked", description: r.data.until ? `Yours until ${untilLabel(r.data.until)}.` : undefined });
      }, 900);
    },
    onError: () => toast({ title: "Not unlocked", description: "Please try again.", variant: "destructive" }),
  });

  const busy = card.isPending || token.isPending;
  const option = "group/opt flex w-full items-center gap-3 rounded-inner px-4 py-3 text-left transition-[transform,background-color,border-color,box-shadow] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="max-w-sm gap-5 sm:rounded-[28px] sm:p-7" style={{ ["--tl" as string]: "#7c3aed" }} data-testid="dialog-toolkit-unlock">
        <div className="flex flex-col items-center gap-3 text-center">
          <JingleLock ref={lock} size={72} className="bg-zinc-950" />
          <div className="space-y-1">
            <DialogTitle className="text-xl font-semibold tracking-tight">{access.unlocked ? "Add more time" : "Unlock the Creator Toolkit"}</DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {access.unlocked && access.until ? `Yours until ${untilLabel(access.until)}. More time is added after that.` : "Partner tools, how-to videos and voucher codes."}
            </DialogDescription>
          </div>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => card.mutate()}
            disabled={busy}
            className={cn(option, "bg-primary text-primary-foreground shadow-[0_12px_26px_-14px_hsl(var(--primary))] hover:bg-primary/90 disabled:opacity-60")}
            data-testid="button-unlock-card"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15"><CreditCard className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold leading-tight">${offer.priceUsd} for {periodLabel(offer.days)}</span>
              <span className="block text-xs opacity-80">{card.isPending ? "Opening the payment page…" : "Pay by card"}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => token.mutate()}
            disabled={busy || balanceLoading || !enough}
            className={cn(option, "border bg-card hover:border-foreground/25 hover:bg-muted/50", (!enough && !balanceLoading) && "opacity-70")}
            data-testid="button-unlock-token"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted"><Coins className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold leading-tight">{tokenLabel(offer.tokens)} for {periodLabel(offer.tokenDays)}</span>
              <span className="block text-xs text-muted-foreground" data-testid="text-unlock-balance">
                {token.isPending ? "Unlocking…" : balanceLoading ? "Checking your wallet…" : enough ? `You have ${tokenLabel(balance)}` : "You have no tokens yet"}
              </span>
            </span>
          </button>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          {!enough && !balanceLoading ? (
            <>Tag a brand in a video. When they subscribe, you earn a token. <Link href="/creator/wallet" className="font-medium text-foreground underline-offset-2 hover:underline">Your wallet</Link></>
          ) : "One payment. It doesn't renew by itself."}
        </p>
      </DialogContent>
    </Dialog>
  );
}

/** The line where a tool's voucher code would be, for a locked viewer. */
export function LockedVoucher() {
  return (
    <span className="flex w-full items-center gap-2 rounded-inner border border-dashed px-3 py-2 text-left">
      <Ticket className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block text-[11px] text-muted-foreground">Voucher code</span>
        <span className="block font-mono text-base font-semibold leading-5 tracking-[0.18em] text-muted-foreground" aria-label="Hidden until unlocked">●●●●●●</span>
      </span>
    </span>
  );
}

/**
 * Back from Stripe's payment page: confirm the session with the server, say
 * what happened, and take the session out of the address bar so a refresh
 * doesn't ask again. The webhook grants the same payment if this never runs.
 */
export function useToolkitCheckoutReturn() {
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const run = useCallback(async (sessionId: string) => {
    setConfirming(true);
    try {
      const r = await (await apiRequest("POST", "/api/toolkit/unlock/confirm", { sessionId })).json() as { until?: string | null };
      queryClient.invalidateQueries({ queryKey: ["/api/toolkit"] });
      toast({ title: "Toolkit unlocked", description: r.until ? `Yours until ${untilLabel(r.until)}.` : undefined });
    } catch (err) {
      toast({ title: "We couldn't confirm the payment", description: serverMessage(err) || "If you paid, the Toolkit unlocks within a minute. Refresh to check.", variant: "destructive" });
    } finally {
      setConfirming(false);
    }
  }, [toast]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("toolkit_session");
    const cancelled = params.has("toolkit_cancelled");
    if (!sessionId && !cancelled) return;
    params.delete("toolkit_session");
    params.delete("toolkit_cancelled");
    const rest = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
    if (sessionId) void run(sessionId);
  }, [run]);

  return confirming;
}
