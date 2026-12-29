/**
 * The contradictions the UI review found (28 Dec 2026), pinned so they do not
 * come back: one plan, two sets of limits; one payout, three explanations.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PLAN_ALLOWANCES, PLAN_KEYS, PLAN_LABELS, planAllowanceFeatures } from "../../shared/plans";
import { payoutSentence } from "../../client/src/lib/payoutCopy";
import { commissionHoldDays } from "../../server/commissionHold";

const read = (f: string) => readFileSync(join(__dirname, "../../", f), "utf8");

describe("a plan's feature list and its estimator quote the same limits", () => {
  it("builds the list from the allowances the estimator uses", () => {
    for (const plan of PLAN_KEYS) {
      const a = PLAN_ALLOWANCES[plan];
      expect(planAllowanceFeatures(plan)).toEqual([
        `${a.videos} videos a month`,
        `${a.minutes} minutes of uploaded video a month`,
        `${a.views.toLocaleString("en-US")} views a month`,
      ]);
    }
    expect(planAllowanceFeatures("starter")[1]).toBe("60 minutes of uploaded video a month");
  });

  it("neither settings page keeps its own storage figure", () => {
    for (const f of ["client/src/pages/brand-settings-subscription.tsx", "client/src/pages/creator-settings-subscription.tsx"]) {
      expect(read(f)).not.toMatch(/minutes data storage|Unlimited data storage/);
    }
  });

  it("the estimator names the plan as the card does", () => {
    expect(PLAN_LABELS).toEqual({ creator: "Creator", starter: "Brand", pro: "Publisher" });
    expect(read("client/src/components/PricingEstimator.tsx")).not.toContain("PLAN_CONFIG[current].name");
  });
});

describe("one sentence about how commission is paid", () => {
  it("says what the server does: Stripe, after the hold, on the Monday run", () => {
    expect(payoutSentence()).toBe("Commission is paid to your bank through Stripe, 30 days after the sale, on the Monday payout run.");
    expect(payoutSentence(commissionHoldDays())).toBe(payoutSentence());
    expect(payoutSentence(14)).toContain("14 days after the sale");
  });

  it("no screen still says the brand pays creators directly, or that payouts are monthly", () => {
    for (const f of ["client/src/pages/dashboard.tsx", "client/src/pages/analytics.tsx", "client/src/pages/affiliate-settings.tsx", "client/src/pages/help.tsx"]) {
      const src = read(f);
      expect(src).not.toMatch(/directly by the brand/);
      expect(src).not.toMatch(/processed monthly/i);
    }
  });
});
