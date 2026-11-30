/**
 * Exchange rates for paying creators their share of a WINK hotel stay.
 *
 * WINK reports a booking in the hotel's currency (baht, euros...), and MTRLZD
 * pays creators in the platform currency. The rate is the European Central
 * Bank's daily reference rate, from Frankfurter (frankfurter.dev, free, no
 * key). Only currency codes are sent, never anything about a booking or a
 * person. A currency the ECB does not publish throws, and the share waits for
 * an admin instead of being paid at a guessed rate.
 */
const CACHE_MS = 6 * 3600_000;
const cache = new Map<string, { rate: number; at: number }>();

export async function fxRate(from: string, to: string): Promise<number> {
  const f = from.toUpperCase();
  const t = to.toUpperCase();
  if (!/^[A-Z]{3}$/.test(f) || !/^[A-Z]{3}$/.test(t)) throw new Error("Not a currency code");
  if (f === t) return 1;
  const key = `${f}:${t}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.rate;
  const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=${f}&symbols=${t}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`No exchange rate for ${f} to ${t} (${res.status})`);
  const rate = Number(((await res.json()) as { rates?: Record<string, number> }).rates?.[t]);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error(`No exchange rate for ${f} to ${t}`);
  cache.set(key, { rate, at: Date.now() });
  return rate;
}
