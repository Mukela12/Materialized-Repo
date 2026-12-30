import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ReferralsTable } from "@/components/ReferralsTable";
import { Send, CheckCircle, Clock, XCircle, Plus, TrendingUp } from "lucide-react";
import { useLocation } from "wouter";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { BrandReferral } from "@shared/schema";

export default function Referrals() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { data: referrals = [], isLoading } = useQuery<BrandReferral[]>({
    queryKey: ["/api/referrals"],
  });

  const resendMutation = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `/api/referrals/${id}/resend`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/referrals"] });
      toast({ title: "Referral resent" });
    },
    onError: (err: any) => {
      toast({ title: "Couldn't resend referral", description: err?.message ?? "Please try again.", variant: "destructive" });
    },
  });

  const statusCounts = {
    pending: referrals.filter((r) => r.status === "pending").length,
    sent: referrals.filter((r) => r.status === "sent").length,
    accepted: referrals.filter((r) => r.status === "accepted").length,
    declined: referrals.filter((r) => r.status === "declined").length,
  };

  return (
    <div className="space-y-6 pb-24 md:pb-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">My Brand Partners</h1>
          <p className="text-muted-foreground mt-1">
            The brands you have tagged or referred, and where each invitation stands.
          </p>
        </div>
        {/* ?refer=1 lands with the form already open — see the note in crm.tsx. */}
        <Button
          className="rounded-full gap-2"
          onClick={() => navigate("/creator/crm?refer=1")}
          data-testid="button-tag-brand"
        >
          <Plus className="h-4 w-4" />
          Tag a Brand
        </Button>
      </div>

      <Card className="bg-primary/[0.06]">
        <CardContent className="p-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <div className="h-14 w-14 rounded-2xl bg-primary/20 flex items-center justify-center flex-shrink-0">
              <TrendingUp className="h-7 w-7 text-primary" />
            </div>
            <div className="flex-1">
              <h3 className="font-semibold text-lg">Earn when your brands subscribe</h3>
              <p className="text-muted-foreground mt-1">
                5% of the brand's subscription, paid by MTRLZD, and 1 token on its first payment.
              </p>
            </div>
            <Badge variant="outline" className="shrink-0 px-3 py-1 text-sm font-semibold">
              5% bonus
            </Badge>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-4 gap-2 sm:gap-4">
        <Card>
          <CardContent className="px-1 py-3 text-center sm:p-4">
            <div className="hidden h-10 w-10 mx-auto rounded-lg bg-yellow-500/10 items-center justify-center mb-2 sm:flex">
              <Clock className="h-5 w-5 text-yellow-600" />
            </div>
            <p className="mz-figure text-xl sm:text-2xl">{statusCounts.pending}</p>
            <p className="text-xs text-muted-foreground">Pending</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-1 py-3 text-center sm:p-4">
            <div className="hidden h-10 w-10 mx-auto rounded-lg bg-blue-500/10 items-center justify-center mb-2 sm:flex">
              <Send className="h-5 w-5 text-blue-600" />
            </div>
            <p className="mz-figure text-xl sm:text-2xl">{statusCounts.sent}</p>
            <p className="text-xs text-muted-foreground">Sent</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-1 py-3 text-center sm:p-4">
            <div className="hidden h-10 w-10 mx-auto rounded-lg bg-green-500/10 items-center justify-center mb-2 sm:flex">
              <CheckCircle className="h-5 w-5 text-green-600" />
            </div>
            <p className="mz-figure text-xl sm:text-2xl">{statusCounts.accepted}</p>
            <p className="text-xs text-muted-foreground">Accepted</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-1 py-3 text-center sm:p-4">
            <div className="hidden h-10 w-10 mx-auto rounded-lg bg-red-500/10 items-center justify-center mb-2 sm:flex">
              <XCircle className="h-5 w-5 text-red-600" />
            </div>
            <p className="mz-figure text-xl sm:text-2xl">{statusCounts.declined}</p>
            <p className="text-xs text-muted-foreground">Declined</p>
          </CardContent>
        </Card>
      </div>

      <ReferralsTable
        referrals={referrals}
        isLoading={isLoading}
        onResend={(r) => resendMutation.mutate(r.id)}
        resendingId={resendMutation.isPending ? (resendMutation.variables as string) : undefined}
      />
    </div>
  );
}
