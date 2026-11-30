/**
 * Each creator's own WINK account, made by MTRLZD through WINK's REST API.
 *
 * Why (Bjorn at WINK, 28 Nov 2026; Beth chose this 29 Nov): WINK's booking
 * report says which account a booking was credited to, not which link sent
 * it, so a shared MTRLZD account cannot tell one creator's bookings from
 * another's. An account per creator can. MTRLZD creates and owns these
 * accounts, so creators do nothing and WINK pays MTRLZD, which pays creators
 * their 5%. A creator could later claim their account from WINK if they want
 * WINK to pay them directly.
 *
 * The account is made the first time a hotel goes on one of the creator's
 * videos. Until it exists, their Book Now links fall back to MTRLZD's main
 * account, so a failed or slow call to WINK never blocks adding a hotel.
 */
import { storage } from "../../storage";
import { winkConfig, isWinkId, talentRegistration, type WinkConfig } from "./winkHotels";
import { accessToken } from "./winkClient";

const ACCOUNT_SCOPE = "account.read account.write";
const CALL_TIMEOUT_MS = 10_000;

async function rest<T>(cfg: WinkConfig, method: "GET" | "POST", path: string, body?: object): Promise<T> {
  const res = await fetch(`${cfg.apiHost}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${await accessToken(cfg, ACCOUNT_SCOPE)}`,
      "wink-version": "2.0",
      accept: "application/json",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (!res.ok) {
    // WINK's error text says which field it refused; ids and secrets are never in it.
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`WINK ${method} ${path.split("/").slice(0, 4).join("/")} failed (${res.status}) ${detail}`);
  }
  return (await res.json()) as T;
}

/** One creation at a time per creator, so two hotels added at once make one account. */
const inFlight = new Map<string, Promise<string | null>>();

/**
 * The creator's WINK customization id, creating their WINK account first if
 * they have none. Null when WINK is not set up or the creator is unknown.
 * Throws when WINK refuses, for the caller to log; nothing is half-saved in a
 * way that blocks a retry: the account id is kept as soon as WINK returns it,
 * so a retry only fetches the customization.
 */
export function ensureWinkTalent(userId: string): Promise<string | null> {
  const running = inFlight.get(userId);
  if (running) return running;
  const p = create(userId).finally(() => inFlight.delete(userId));
  inFlight.set(userId, p);
  return p;
}

async function create(userId: string): Promise<string | null> {
  const cfg = winkConfig();
  if (!cfg) return null;
  const user = await storage.getUser(userId);
  if (!user) return null;
  // Ids from the other WINK site (test vs live) mean nothing here: start again.
  const sameSite = user.winkEnv === cfg.env;
  if (sameSite && isWinkId(user.winkCustomizationId)) return user.winkCustomizationId;

  let entityId = sameSite && isWinkId(user.winkEntityId) ? user.winkEntityId : null;
  if (!entityId) {
    const made = await rest<{ id?: string }>(cfg, "POST", "/api/managing-entity/winklinks", talentRegistration(user));
    if (!isWinkId(made.id)) throw new Error("WINK made the account but returned no id");
    entityId = made.id;
    await storage.updateUser(user.id, { winkEntityId: entityId, winkCustomizationId: null, winkEnv: cfg.env });
  }
  const cust = await rest<{ id?: string }>(cfg, "GET", `/api/managing-entity/${entityId}/customization`);
  if (!isWinkId(cust.id)) throw new Error("WINK account has no customization");
  await storage.updateUser(user.id, { winkCustomizationId: cust.id });
  return cust.id;
}

/** The customization id for a creator's Book Now links, if their WINK account is on this WINK site. */
export function creatorCustomizationId(
  cfg: Pick<WinkConfig, "env">,
  user: { winkCustomizationId?: string | null; winkEnv?: string | null } | undefined | null,
): string | null {
  if (!user || user.winkEnv !== cfg.env) return null;
  return isWinkId(user.winkCustomizationId) ? user.winkCustomizationId : null;
}
