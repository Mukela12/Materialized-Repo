/**
 * The Brand Toolkit (client, 3 Dec 2026): the partner tool cards on the brand
 * homepage. Content rules live in shared/brandToolkit.ts; this file stores
 * them (site_content, key 'brand_toolkit') and counts clicks.
 *
 * Clicks go in toolkit_clicks with audience 'brand', so a tool that is in
 * both toolkits is counted separately on each.
 */
import { sql } from "drizzle-orm";
import {
  BRAND_TOOL_SLOTS, DEFAULT_BRAND_TOOLKIT, brandToolkitSchema, brandToolIsLive, comingSoonTool, type BrandToolkit,
} from "@shared/brandToolkit";

const KEY = "brand_toolkit";
type Db = { execute: (q: any) => Promise<{ rows: any[] }> };
async function db(): Promise<Db> {
  return (await import("./db")).db as unknown as Db;
}

/** The saved toolkit, or the defaults when nothing valid is saved. */
export async function getBrandToolkit(): Promise<BrandToolkit> {
  const r = await (await db()).execute(sql`select value from site_content where key = ${KEY}`);
  const parsed = brandToolkitSchema.safeParse(r.rows[0]?.value);
  return parsed.success ? parsed.data : DEFAULT_BRAND_TOOLKIT;
}

export async function saveBrandToolkit(value: BrandToolkit, by: string): Promise<void> {
  await (await db()).execute(sql`
    insert into site_content (key, value, updated_by, updated_at)
    values (${KEY}, ${JSON.stringify(value)}::jsonb, ${by}, localtimestamp)
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = localtimestamp`);
}

/**
 * What the brand homepage gets: only the live cards, each with its position
 * (which the click counter is keyed by). A "Coming soon" card is sent without
 * its link, video or code, whatever admin typed into them.
 */
export function brandToolkitView(t: BrandToolkit) {
  return {
    tools: t.tools
      .map((tool, i) => ({ ...tool, slot: i }))
      .filter(brandToolIsLive)
      .map((tool) => (tool.comingSoon ? comingSoonTool(tool) : tool)),
  };
}

export async function brandToolkitForViewer() {
  return brandToolkitView(await getBrandToolkit());
}

/** Where a click on card `slot` goes, or null when there is nothing live to open there. */
export function brandToolTarget(t: BrandToolkit, slot: number): { name: string; linkUrl: string } | null {
  if (!Number.isInteger(slot) || slot < 0 || slot >= BRAND_TOOL_SLOTS) return null;
  const tool = t.tools[slot];
  if (!tool || !brandToolIsLive(tool) || tool.comingSoon || tool.linkUrl.trim() === "") return null;
  return { name: tool.name, linkUrl: tool.linkUrl };
}

/** Count a click on card `slot` and return where it goes, or null. */
export async function recordBrandToolClick(slot: number, userId: string | null): Promise<string | null> {
  const target = brandToolTarget(await getBrandToolkit(), slot);
  if (!target) return null;
  await (await db()).execute(sql`
    insert into toolkit_clicks (tool_name, link_url, user_id, audience) values (${target.name}, ${target.linkUrl}, ${userId}, 'brand')`);
  return target.linkUrl;
}

/** Admin's report: clicks per card, all time and over the last 30 days. */
export async function brandToolkitClicks(): Promise<{ tool_name: string; total: number; last30: number }[]> {
  const r = await (await db()).execute(sql`
    select tool_name, count(*)::int as total,
      count(*) filter (where created_at >= localtimestamp - interval '30 days')::int as last30
    from toolkit_clicks where audience = 'brand' group by 1 order by 2 desc`);
  return r.rows as { tool_name: string; total: number; last30: number }[];
}
