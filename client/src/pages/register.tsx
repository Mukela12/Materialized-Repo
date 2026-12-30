import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { getAttribution } from "@/lib/activity";
import { apiRequest } from "@/lib/queryClient";
import materializedLogo from "@/assets/mtrlzd-logo-white.webp";
import { Eye, EyeOff } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { FeeTermsSummary, useFeeTerms } from "@/components/FeeTerms";
import type { CurrentUser } from "@/hooks/useCurrentUser";

const schema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  displayName: z.string().min(1, "Display name is required"),
  role: z.enum(["creator", "brand", "affiliate"]),
  accessCode: z.string().optional(),
  acceptFeeTerms: z.boolean().optional(),
}).refine((d) => d.role !== "brand" || d.acceptFeeTerms === true, {
  message: "Please agree to the marketplace fee to create a brand account",
  path: ["acceptFeeTerms"],
});
type FormData = z.infer<typeof schema>;

const ROLE_ROUTES: Record<string, string> = {
  creator: "/creator",
  brand: "/brand",
  affiliate: "/affiliate",
};

export default function Register() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showPassword, setShowPassword] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState("");

  /**
   * A code arriving in the link fills the form in.
   *
   * Brand invitations carry their voucher as ?code=, and a creator who has to
   * find it in the email body and retype it is a creator who half the time
   * does not — the invitation promised free access and the signup would have
   * quietly charged them instead. `role` is honoured too so an invited creator
   * does not land on the wrong account type and burn the code's role check.
   */
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const invitedCode = (params.get("code") ?? "").trim();
  const invitedRole = params.get("role") ?? "";

  // Tell the server a pass link was opened, once per visit, so an invite
  // campaign can show how many people clicked through. Nothing rides on it.
  useEffect(() => {
    if (!invitedCode) return;
    try {
      const key = `mtz-invite-opened:${invitedCode}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch { /* private window: count it anyway */ }
    fetch("/api/invites/opened", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: invitedCode }), keepalive: true,
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const form = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: "",
      password: "",
      displayName: "",
      role: ["creator", "brand", "affiliate"].includes(invitedRole) ? (invitedRole as FormData["role"]) : "creator",
      accessCode: invitedCode,
    },
  });
  const { data: feeTerms } = useFeeTerms();

  const registerMutation = useMutation({
    // With the campaign link that first brought them here, for the admin's Source column.
    mutationFn: (data: FormData) => apiRequest("POST", "/api/auth/register", { ...data, attribution: getAttribution() }),
    onSuccess: async (res: any) => {
      const data = await res.json();
      if (data.needsVerification) {
        setVerificationSent(true);
        setRegisteredEmail(data.email);
        return;
      }
      queryClient.setQueryData(["/api/auth/me"], data);
      const destination = ROLE_ROUTES[data.role] ?? "/creator";
      navigate(destination);
    },
    onError: async (err: any) => {
      let message = err?.message || "Registration failed. Please try again.";
      // Extract error message from "STATUS: {json}" format
      try {
        const jsonPart = message.substring(message.indexOf("{"));
        if (jsonPart) {
          const parsed = JSON.parse(jsonPart);
          if (parsed.error) message = parsed.error;
        }
      } catch {}
      toast({ title: "Registration failed", description: message, variant: "destructive" });
    },
  });

  const resendVerification = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/resend-verification", { email: registeredEmail }),
    onSuccess: () => {
      toast({ title: "Verification email sent", description: "Check your inbox for the verification link." });
    },
  });

  if (verificationSent) {
    return (
      <div className="mz-touch min-h-screen flex flex-col items-center justify-center bg-[#202120] px-4">
        <div className="w-full max-w-sm">
          <div className="flex justify-center mb-8">
            <img src={materializedLogo} alt="Materialized" style={{ height: 40, width: "auto" }} />
          </div>
          <div className="bg-card border border-border rounded-panel p-8 shadow-xl text-center">
            <div className="w-16 h-16 rounded-full bg-[#1351aa]/20 flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-[#1351aa]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
            </div>
            <h1 className="text-xl font-semibold text-foreground mb-2">Check your email</h1>
            <p className="text-sm text-muted-foreground mb-6">
              We sent a verification link to <strong className="text-foreground">{registeredEmail}</strong>.
              Click the link to verify your account.
            </p>
            <Button
              variant="outline"
              className="w-full mb-3"
              onClick={() => resendVerification.mutate()}
              disabled={resendVerification.isPending}
            >
              {resendVerification.isPending ? "Sending..." : "Resend verification email"}
            </Button>
            <Link href="/login" className="text-sm text-[#1351aa] hover:underline">
              Back to login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mz-touch min-h-screen flex flex-col items-center justify-center bg-[#202120] px-4">
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-8">
          <img src={materializedLogo} alt="Materialized" style={{ height: 40, width: "auto" }} />
        </div>

        <div className="bg-card border border-border rounded-panel p-8 shadow-xl">
          <h1 className="text-xl font-semibold text-foreground mb-1">Create your account</h1>
          <p className="text-sm text-muted-foreground mb-6">Join Materialized as a creator, brand, or publisher</p>

          <Form {...form}>
            <form onSubmit={form.handleSubmit((d) => registerMutation.mutate(d))} className="space-y-4">
              <FormField
                control={form.control}
                name="accessCode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Voucher Code <span className="text-muted-foreground font-normal text-xs">If you have a voucher code, enter it here</span></FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        placeholder="Enter your voucher code"
                        data-testid="input-register-accessCode"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="displayName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Display Name</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        placeholder="Your name or brand name"
                        data-testid="input-register-displayName"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type="email"
                        placeholder="you@example.com"
                        autoComplete="email"
                        data-testid="input-register-email"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Input
                          {...field}
                          type={showPassword ? "text" : "password"}
                          placeholder="At least 6 characters"
                          autoComplete="new-password"
                          data-testid="input-register-password"
                          className="pr-10"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          className="absolute right-1 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                          tabIndex={-1}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="role"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>I am a…</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-register-role">
                          <SelectValue placeholder="Select your role" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="creator">Content Creator</SelectItem>
                        <SelectItem value="brand">Brand</SelectItem>
                        <SelectItem value="affiliate">Publisher / Affiliate</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Brands agree to the marketplace fee up front (client, 29 Sep 2026). */}
              {form.watch("role") === "brand" && feeTerms && (
                <FormField
                  control={form.control}
                  name="acceptFeeTerms"
                  render={({ field }) => (
                    <FormItem className="rounded-inner border bg-muted/40 p-4">
                      <FeeTermsSummary pct={feeTerms.marketplaceFeePct} />
                      <div className="mt-3 flex items-start gap-2">
                        <FormControl>
                          <Checkbox
                            id="accept-fee-terms"
                            checked={field.value === true}
                            onCheckedChange={(v) => field.onChange(v === true)}
                            className="h-5 w-5"
                            data-testid="checkbox-accept-fee-terms"
                          />
                        </FormControl>
                        <label htmlFor="accept-fee-terms" className="text-sm font-medium leading-tight py-0.5 cursor-pointer">
                          I agree to the {feeTerms.marketplaceFeePct}% marketplace fee
                        </label>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={registerMutation.isPending}
                data-testid="button-register-submit"
              >
                {registerMutation.isPending ? "Creating account…" : "Create Account"}
              </Button>
            </form>
          </Form>

          <div className="mt-6 text-center">
            <p className="text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link href="/login" className="tap-link text-primary hover:underline font-medium">
                Sign in
              </Link>
            </p>
          </div>
        </div>

        <div className="mt-6 text-center">
          <Link href="/" className="tap-link text-sm text-muted-foreground hover:text-foreground">
            ← Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
