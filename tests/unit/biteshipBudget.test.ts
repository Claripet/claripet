import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/helpers/safeLog", () => ({ safeLog: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

import { areasCacheKey, ratesCacheKey, siteBudget, spendLookup } from "@/lib/biteshipBudget";

describe("spendLookup", () => {
  beforeEach(() => rpc.mockReset());
  afterEach(() => vi.unstubAllEnvs());

  it("passes the cost, allowance and budgets to the database", async () => {
    rpc.mockResolvedValue({ data: "ok", error: null });
    expect(await spendLookup("u1", "rates")).toBe("ok");
    expect(rpc).toHaveBeenCalledWith("biteship_spend", {
      p_user: "u1",
      p_kind: "rates",
      p_cost: 5,
      p_user_daily_calls: 20,
      p_site_daily_rupiah: 1000,
      p_site_monthly_rupiah: 10000,
    });
  });

  it("reports each refusal", async () => {
    for (const r of ["user_daily", "site_daily", "site_monthly"]) {
      rpc.mockResolvedValue({ data: r, error: null });
      expect(await spendLookup("u1", "areas")).toBe(r);
    }
  });

  it("fails closed when the budget cannot be checked", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "function does not exist" } });
    expect(await spendLookup("u1", "rates")).toBe("site_daily");
    rpc.mockRejectedValue(new Error("network"));
    expect(await spendLookup("u1", "rates")).toBe("site_daily");
    rpc.mockResolvedValue({ data: "weird", error: null });
    expect(await spendLookup("u1", "rates")).toBe("site_daily");
  });

  it("reads budgets from the environment, ignoring bad values", () => {
    vi.stubEnv("BITESHIP_BUDGET_DAILY", "1500");
    vi.stubEnv("BITESHIP_BUDGET_MONTHLY", "abc");
    expect(siteBudget()).toEqual({ daily: 1500, monthly: 10000 });
  });
});

describe("cache keys", () => {
  it("treats the same quote as the same question", () => {
    const a = ratesCacheKey({
      areaId: "IDNP6",
      coordinate: { latitude: -6.1505361, longitude: 106.9077903 },
      weightGrams: 500,
      subtotal: 120000,
    });
    const b = ratesCacheKey({
      areaId: "IDNP6",
      coordinate: { latitude: -6.1505359, longitude: 106.9077901 },
      weightGrams: 500.2,
      subtotal: 120000,
    });
    expect(a).toBe(b);
    expect(ratesCacheKey({ areaId: "IDNP6", coordinate: null, weightGrams: 500, subtotal: 120000 })).not.toBe(a);
    expect(ratesCacheKey({ areaId: "IDNP6", coordinate: null, weightGrams: 900, subtotal: 120000 })).not.toBe(
      ratesCacheKey({ areaId: "IDNP6", coordinate: null, weightGrams: 500, subtotal: 120000 }),
    );
  });

  it("ignores case and spacing in area searches", () => {
    expect(areasCacheKey("  Kelapa   GADING ")).toBe(areasCacheKey("kelapa gading"));
  });
});
