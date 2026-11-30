/**
 * Admin Payouts: hotel stays booked through creators' WINK accounts, and each
 * creator's 5% share of them. A share waits until WINK says its commission is
 * available (within a day of check-in), then joins the Monday payout run. A
 * stay that fell through after the creator was paid is flagged here, because
 * the payout run never takes money back on its own.
 */
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";

interface WinkBookingRow {
  id: string;
  bookingCode: string | null;
  hotelName: string | null;
  checkIn: string | null;
  checkOut: string | null;
  totalMinor: number;
  currency: string;
  status: string;
  amountCents: number | null;
  payoutCurrency: string | null;
  fundsAvailableAt: string | null;
  reversedAfterPaidAt: string | null;
  winkEnv: string;
  creatorName: string | null;
}

const EXPONENT: Record<string, number> = { JPY: 0, KRW: 0, VND: 0, IDR: 0, BHD: 3, KWD: 3, OMR: 3, JOD: 3, TND: 3 };

function stayTotal(minor: number, currency: string) {
  const exp = EXPONENT[currency] ?? 2;
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(minor / 10 ** exp);
  } catch {
    return `${(minor / 10 ** exp).toFixed(exp)} ${currency}`;
  }
}

function share(r: WinkBookingRow) {
  if (r.amountCents == null) return "When WINK pays";
  const cur = (r.payoutCurrency || "USD").toUpperCase();
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: cur }).format(r.amountCents / 100);
  } catch {
    return `${(r.amountCents / 100).toFixed(2)} ${cur}`;
  }
}

function statusBadge(r: WinkBookingRow) {
  if (r.winkEnv !== "production" && r.status === "approved") {
    return <Badge className="bg-gray-500/20 text-gray-600 border-0">Test booking, not paid</Badge>;
  }
  if (r.reversedAfterPaidAt) return <Badge className="bg-red-500/20 text-red-600 border-0">Fell through after payout</Badge>;
  if (r.status === "paid") return <Badge className="bg-green-500/20 text-green-600 border-0">Paid</Badge>;
  if (r.status === "approved") return <Badge className="bg-blue-500/20 text-blue-600 border-0">Next payout run</Badge>;
  if (r.status === "reversed") return <Badge className="bg-gray-500/20 text-gray-600 border-0">Cancelled</Badge>;
  return <Badge className="bg-amber-500/20 text-amber-600 border-0">{r.fundsAvailableAt ? "Ready" : "Waiting for check-in"}</Badge>;
}

const day = (d: string | null) => (d ? format(new Date(`${d}T12:00:00Z`), "d MMM yyyy") : "");

export function AdminWinkBookings() {
  const { data, isLoading, error } = useQuery<{ bookings: WinkBookingRow[] }>({ queryKey: ["/api/admin/wink/bookings"] });
  const rows = data?.bookings ?? [];
  const flagged = rows.filter((r) => r.reversedAfterPaidAt);

  return (
    <div data-testid="admin-wink-bookings">
      <p className="text-sm font-medium">Hotel bookings (WINK)</p>
      <p className="text-xs text-muted-foreground mt-1 mb-3">
        Stays booked from creators' videos. The creator gets 5% of each stay, paid on the Monday run once WINK pays its commission, which is within a day of check-in. Bookings on WINK's test site are shown but never paid.
      </p>
      {flagged.length > 0 && (
        <Card className="shadow-none border border-red-500/30 mb-3">
          <CardContent className="p-3 text-xs">
            <p className="font-medium text-red-600 flex items-center gap-1">
              <AlertCircle className="h-4 w-4" /> {flagged.length} stay{flagged.length === 1 ? "" : "s"} fell through after the creator was paid
            </p>
            <p className="text-muted-foreground mt-1">WINK takes its commission back, so recover the creator's share from their next payout.</p>
          </CardContent>
        </Card>
      )}
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-sm text-destructive">Couldn't load hotel bookings.</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hotel bookings yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="text-left font-medium px-3 py-2">Creator</th>
                <th className="text-left font-medium px-3 py-2">Hotel</th>
                <th className="text-left font-medium px-3 py-2">Stay</th>
                <th className="text-right font-medium px-3 py-2">Total</th>
                <th className="text-right font-medium px-3 py-2">Creator's 5%</th>
                <th className="text-left font-medium px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.id} data-testid={`row-wink-booking-${r.id}`}>
                  <td className="px-3 py-2">{r.creatorName ?? "Unknown"}</td>
                  <td className="px-3 py-2">
                    {r.hotelName ?? "Hotel"}
                    <span className="block text-[11px] text-muted-foreground">
                      {r.bookingCode}{r.winkEnv !== "production" ? " · WINK test site" : ""}
                    </span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{day(r.checkIn)} to {day(r.checkOut)}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{stayTotal(r.totalMinor, r.currency)}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{share(r)}</td>
                  <td className="px-3 py-2">{statusBadge(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
