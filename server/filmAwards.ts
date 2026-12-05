/**
 * Creator Film Awards entries and brand enquiries from the public page
 * (client, 5 Dec 2026; it replaced Paris Creator Week). Saved in
 * film_award_registrations beside the signed-in registrations from the
 * Creator Toolkit banner, so admin has one Creator Film Awards list.
 */
import type { Express, Request } from "express";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { filmAwardSubmissionSchema, type FilmAwardSubmission } from "@shared/film-awards";

/** One record per email and kind: sending again updates it rather than adding a row. */
export async function saveFilmAwardSubmission(input: unknown): Promise<{ data: FilmAwardSubmission; created: boolean }> {
  const data = filmAwardSubmissionSchema.parse(input);
  const kind = data.joiningAs === "creator" ? "entry" : "enquiry";
  const handle = data.joiningAs === "creator" ? `@${data.handle}` : "";
  const r = await db.execute(sql`
    insert into film_award_registrations
      (user_id, email, handle, kind, source, full_name, joining_as, platform, category, brand_name, message)
    values (null, ${data.email}, ${handle}, ${kind}, 'awards-page', ${data.fullName}, ${data.joiningAs},
      ${data.joiningAs === "creator" ? data.platform : null}, ${data.joiningAs === "creator" ? data.category : null},
      ${data.joiningAs === "brand" ? data.brandName : null}, ${data.joiningAs === "brand" ? data.message || null : null})
    on conflict (email, kind) where user_id is null do update set
      handle = excluded.handle, full_name = excluded.full_name, platform = excluded.platform,
      category = excluded.category, brand_name = excluded.brand_name, message = excluded.message,
      updated_at = localtimestamp
    returning (xmax = 0) as created`);
  return { data, created: Boolean((r.rows[0] as { created?: boolean } | undefined)?.created) };
}

const attempts = new Map<string, { count: number; until: number }>();
function tooManyAttempts(req: Request): number | null {
  const now = Date.now();
  attempts.forEach((e, k) => { if (e.until < now) attempts.delete(k); });
  if (attempts.size > 10_000) attempts.clear();
  const key = `${req.ip}:${createHash("sha256").update(String(req.body?.email ?? "").trim().toLowerCase()).digest("hex")}`;
  const e = attempts.get(key) ?? { count: 0, until: now + 3_600_000 };
  e.count++;
  attempts.set(key, e);
  return e.count > 20 ? Math.ceil((e.until - now) / 1000) : null;
}

export function registerFilmAwardRoutes(app: Express) {
  app.post("/api/creator-film-awards/submit", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const wait = tooManyAttempts(req);
    if (wait) {
      res.set("Retry-After", String(wait));
      return res.status(429).json({ error: "Too many attempts. Please try again in an hour." });
    }
    try {
      const { data, created } = await saveFilmAwardSubmission(req.body);
      return res.status(created ? 201 : 200).json({ success: true, joiningAs: data.joiningAs, updated: !created });
    } catch (err: any) {
      if (err?.name === "ZodError") {
        return res.status(400).json({ error: "Please check the highlighted fields.", fieldErrors: err.flatten().fieldErrors });
      }
      console.error("[Film Awards] submission failed:", err?.message);
      return res.status(503).json({ error: "We couldn't save that. Nothing was sent. Please try again." });
    }
  });
}
