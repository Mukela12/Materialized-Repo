/**
 * A hotel's booking platform (client, 2 Dec 2026). Shared so the form and the
 * server check the same things. See server/bookingConnection.ts.
 */
import { z } from "zod";

/** The booking engines and channel managers a hotel can say it uses. */
export const BOOKING_PLATFORMS = [
  { id: "synxis", label: "SynXis" },
  { id: "mews", label: "Mews" },
  { id: "cloudbeds", label: "Cloudbeds" },
  { id: "siteminder", label: "SiteMinder" },
  { id: "d-edge", label: "D-EDGE" },
  { id: "wink", label: "WINK" },
  { id: "other", label: "Another platform" },
] as const;
export type BookingPlatformId = (typeof BOOKING_PLATFORMS)[number]["id"];
const IDS = BOOKING_PLATFORMS.map((p) => p.id) as [BookingPlatformId, ...BookingPlatformId[]];

export const bookingPlatformLabel = (id: string) => BOOKING_PLATFORMS.find((p) => p.id === id)?.label ?? "Booking platform";

/** An https address, or nothing. A booking page on plain http is refused. */
const httpsUrl = z.string().trim().max(500).refine((v) => {
  try { return new URL(v).protocol === "https:"; } catch { return false; }
}, "Enter the full address, starting with https://");

export const bookingConnectionInput = z.object({
  platform: z.enum(IDS, { errorMap: () => ({ message: "Choose your booking platform" }) }),
  propertyName: z.string().trim().min(2, "Enter the hotel's name").max(120),
  propertyId: z.string().trim().min(1, "Enter your property ID").max(80).regex(/^[A-Za-z0-9._:\-]+$/, "Letters, numbers, dots, dashes and colons only"),
  /** Required the first time; left empty on an edit, the saved key is kept. */
  apiKey: z.string().trim().max(400).optional(),
  bookingUrl: z.union([httpsUrl, z.literal("")]).optional(),
});
export type BookingConnectionInput = z.infer<typeof bookingConnectionInput>;

/** What the browser is told about a saved connection. Never the key. */
export interface BookingConnectionView {
  platform: BookingPlatformId | string;
  platformLabel: string;
  propertyName: string;
  propertyId: string;
  bookingUrl: string | null;
  /** The last four characters of the key, so the owner can tell which one is saved. */
  keyEnding: string;
  status: "saved" | "connected";
  updatedAt: string;
}
