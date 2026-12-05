import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FILM_AWARDS, FILM_AWARD_CATEGORIES, filmAwardSubmissionSchema, totalPrizeUsd } from "@shared/film-awards";

const src = (p: string) => readFileSync(p, "utf8");

describe("Creator Film Awards (client, 5 Dec 2026)", () => {
  it("is US$25,000 in each of her five categories", () => {
    expect(FILM_AWARDS.prizePerCategoryUsd).toBe(25_000);
    expect(FILM_AWARD_CATEGORIES).toEqual(["travel", "wellness", "fashion", "ai", "culture"]);
    expect(totalPrizeUsd()).toBe(125_000);
    expect(FILM_AWARDS.independence).toMatch(/not affiliated with, endorsed by or part of the official Festival/);
  });

  it("a creator entry needs a category and a handle, not a link", () => {
    const ok = filmAwardSubmissionSchema.parse({
      joiningAs: "creator", fullName: " Ana ", email: "Ana@Example.COM", platform: "instagram", handle: "@Ana.Films", category: "fashion",
    });
    expect(ok).toMatchObject({ fullName: "Ana", email: "ana@example.com", handle: "ana.films", category: "fashion" });
    const noCat = filmAwardSubmissionSchema.safeParse({ joiningAs: "creator", fullName: "A", email: "a@b.co", platform: "tiktok", handle: "a" });
    expect(noCat.success).toBe(false);
    const link = filmAwardSubmissionSchema.safeParse({
      joiningAs: "creator", fullName: "A", email: "a@b.co", platform: "instagram", handle: "https://instagram.com/a", category: "ai",
    });
    expect(link.success).toBe(false);
  });

  it("a brand sends an enquiry with its name; the message is optional", () => {
    const b = filmAwardSubmissionSchema.parse({ joiningAs: "brand", fullName: "Sam", email: "sam@brand.co", brandName: "Maison" });
    expect(b).toMatchObject({ brandName: "Maison", message: "" });
    expect(filmAwardSubmissionSchema.safeParse({ joiningAs: "brand", fullName: "Sam", email: "sam@brand.co" }).success).toBe(false);
  });

  it("entries and enquiries are saved as Creator Film Awards records, one per email and kind", () => {
    const sql = src("migrations/0067_film_award_entries.sql");
    expect(sql).toMatch(/alter column user_id drop not null/i);
    expect(sql).toMatch(/film_award_registrations_page_uniq[\s\S]*\(email, kind\)[\s\S]*where user_id is null/i);
    const server = src("server/filmAwards.ts");
    expect(server).toMatch(/insert into film_award_registrations/);
    expect(server).toMatch(/on conflict \(email, kind\) where user_id is null do update/);
    expect(src("server/routes.ts")).toMatch(/registerFilmAwardRoutes\(app\)/);
    expect(src("client/src/components/AdminToolkit.tsx")).toMatch(/Creator Film Awards/);
  });

  it("the home tab reads Cannes Film Festival and the old Paris page redirects", () => {
    const landing = src("client/src/pages/landing.tsx");
    expect(landing).toMatch(/href="\/creator-film-awards"/);
    expect(landing).toMatch(/Cannes Film Festival/);
    expect(landing).not.toMatch(/href="\/paris-creator-week"/);
    const app = src("client/src/App.tsx");
    expect(app).toMatch(/path="\/creator-film-awards" component=\{CreatorFilmAwards\}/);
    expect(app).toMatch(/<Redirect to="\/creator-film-awards" replace \/>/);
    const page = src("client/src/pages/creator-film-awards.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(page).not.toMatch(/Creator Week Challenge|€2,000|Most Engaged/);
    expect(page).toMatch(/pcw-prize pcw-prize--long/);
  });
});
