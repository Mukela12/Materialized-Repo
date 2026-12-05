/**
 * Creator Film Awards (client, 5 Dec 2026): the page that replaced Paris
 * Creator Week. "Can we remove the Creator Week Challenge? Keep the format ...
 * Cannes Film Festival (tab on home page), and Creator Film Awards (heading on
 * the popup page). Everything should point to Creator Film Awards in the
 * database for entries and enquiry submissions, and we can update the
 * US$25,000 per category." The rest comes from her OpenHouse page
 * (entertheopenhouse.com/cannes). Shared so the page and the server check the
 * same rules.
 */
import { z } from "zod";

export const FILM_AWARDS = {
  title: "Creator Film Awards",
  place: "Cannes Film Festival",
  dates: "May 11 to 22, 2027",
  prizePerCategoryUsd: 25_000,
  finalists: 200,
  programDays: 10,
  creatives: 2_000,
  /** Her disclaimer, kept wherever the Festival is named. */
  independence:
    "The Creator Film Awards are held at OpenHouse, an independent side event during the Cannes Film Festival. It is not affiliated with, endorsed by or part of the official Festival.",
} as const;

/** Her five categories, in her order. */
export const FILM_AWARD_CATEGORIES = ["travel", "wellness", "fashion", "ai", "culture"] as const;
export type FilmAwardCategory = (typeof FILM_AWARD_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<FilmAwardCategory, string> = {
  travel: "Travel", wellness: "Wellness", fashion: "Fashion", ai: "AI", culture: "Culture",
};

export const totalPrizeUsd = () => FILM_AWARDS.prizePerCategoryUsd * FILM_AWARD_CATEGORIES.length;

const handle = z.string().trim().transform((v) => v.replace(/^@+/, "").toLowerCase())
  .pipe(z.string().min(1, "Enter your handle.").max(30, "Use at most 30 characters.")
    .regex(/^[a-z0-9._]+$/, "Use a handle, not a link (letters, numbers, dots or underscores)."));

/**
 * A creator enters a category; a brand sends an enquiry (her page: "Apply as a
 * brand or creator"). Both are saved as Creator Film Awards records.
 */
export const filmAwardSubmissionSchema = z.discriminatedUnion("joiningAs", [
  z.object({
    joiningAs: z.literal("creator"),
    fullName: z.string().trim().min(1, "Enter your name.").max(100),
    email: z.string().trim().email("Enter a valid email address.").max(254).transform((v) => v.toLowerCase()),
    platform: z.enum(["instagram", "tiktok"]),
    handle,
    category: z.enum(FILM_AWARD_CATEGORIES, { errorMap: () => ({ message: "Choose a category." }) }),
  }),
  z.object({
    joiningAs: z.literal("brand"),
    fullName: z.string().trim().min(1, "Enter your name.").max(100),
    email: z.string().trim().email("Enter a valid email address.").max(254).transform((v) => v.toLowerCase()),
    brandName: z.string().trim().min(1, "Enter the brand's name.").max(120),
    message: z.string().trim().max(1000).optional().default(""),
  }),
]);
export type FilmAwardSubmission = z.infer<typeof filmAwardSubmissionSchema>;
