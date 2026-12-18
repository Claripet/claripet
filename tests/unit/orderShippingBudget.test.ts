import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Every Biteship rate check is paid from the store's balance, so the two
 * customer routes that need one (the ongkir button and order creation) have
 * to share one cache and one budget. These run the real route handlers
 * against an in-memory database.
 */

const { state, getRates, rateLimit, adminRpc } = vi.hoisted(() => {
  const state = {
    cache: new Map<string, unknown>(),
    lookups: 0,
    refuse: null as string | null,
    ordersCreated: 0,
    orderError: null as string | null,
    cart: [] as unknown[],
    unpaid: 0,
  };
  return {
    state,
    getRates: vi.fn(),
    rateLimit: vi.fn(),
    adminRpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      if (fn === "biteship_spend") {
        if (state.refuse) return { data: state.refuse, error: null };
        if (state.lookups >= Number(args.p_user_daily_calls)) return { data: "user_daily", error: null };
        state.lookups += 1;
        return { data: "ok", error: null };
      }
      if (fn === "create_order_from_cart") {
        if (state.orderError) return { data: null, error: { message: state.orderError } };
        state.ordersCreated += 1;
        return { data: "order-1", error: null };
      }
      throw new Error(`unexpected rpc ${fn}`);
    }),
  };
});

vi.mock("@/lib/helpers/safeLog", () => ({ safeLog: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/helpers/rateLimit", () => ({ rateLimit }));
vi.mock("@/lib/helpers/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/biteship", async (original) => ({
  ...(await original<typeof import("@/lib/biteship")>()),
  getRates,
  originAreaId: () => "IDNP6IDNC150IDND100IDZ14240",
  originCoordinates: () => null,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: adminRpc,
    from: () => ({
      select: () => ({
        eq: (_column: string, key: string) => ({
          gt: () => ({
            maybeSingle: async () => ({
              data: state.cache.has(key) ? { payload: state.cache.get(key) } : null,
              error: null,
            }),
          }),
        }),
      }),
      upsert: async (row: { key: string; payload: unknown }) => {
        state.cache.set(row.key, row.payload);
        return { error: null };
      },
    }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () =>
          table === "cart_items"
            ? Promise.resolve({ data: state.cart, error: null })
            : {
                single: async () => ({ data: { id: "order-1" } }),
                eq: async () => ({ count: state.unpaid, error: null }),
              },
      }),
    }),
  }),
}));

import { POST as createOrder } from "@/app/api/orders/route";
import { POST as quote } from "@/app/api/shipping/quote/route";

const AREA = "IDNP6IDNC148IDND843IDZ12250";

/** A cart row as Supabase returns it: the product's status and the size's owner come along. */
const line = (over: Record<string, unknown> = {}) => ({
  qty: 1,
  product_id: "p1",
  product: { status: "active" },
  size: { product_id: "p1", price: 59000, weight_grams: 160 },
  ...over,
});

function post(path: string, body: unknown) {
  return new Request(`https://claripetcare.com${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" },
    body: JSON.stringify(body),
  });
}

function order(courierCode = "jne", areaId = AREA, extra: Record<string, unknown> = {}) {
  return createOrder(
    post("/api/orders", {
      shipping_address: {
        full_name: "Budi",
        phone: "081234567890",
        street: "Jl. Melati 12",
        city: "Jakarta Selatan",
        province: "DKI Jakarta",
        postal_code: "12250",
        area_name: "Pesanggrahan",
        area_id: areaId,
      },
      courier_code: courierCode,
      courier_service_code: "reg",
      ...extra,
    }),
  );
}

describe("paid ongkir lookups at order creation", () => {
  beforeEach(() => {
    state.cache.clear();
    state.lookups = 0;
    state.refuse = null;
    state.ordersCreated = 0;
    state.orderError = null;
    state.cart = [line()];
    state.unpaid = 0;
    adminRpc.mockClear();
    rateLimit.mockReset().mockResolvedValue(true);
    getRates.mockReset().mockResolvedValue([
      {
        courier_code: "jne",
        courier_name: "JNE",
        courier_service_code: "reg",
        courier_service_name: "Reguler",
        price: 11000,
        shipment_duration_range: "1 - 2",
        shipment_duration_unit: "days",
      },
    ]);
  });

  it("pays once when the customer checks ongkir and then orders", async () => {
    const quoted = await (await quote(post("/api/shipping/quote", { area_id: AREA }))).json();
    expect(quoted.data.rates[0].fee).toBe(11000);

    const res = await order();
    expect(res.status).toBe(201);
    expect(getRates).toHaveBeenCalledTimes(1);
    expect(state.lookups).toBe(1);
    expect(adminRpc).toHaveBeenCalledWith(
      "create_order_from_cart",
      expect.objectContaining({ p_user_id: "user-1", p_shipping_fee: 11000, p_courier_code: "jne" }),
    );
  });

  it("refuses a sixth unpaid order, before paying for a lookup", async () => {
    state.unpaid = 5;
    const res = await order();
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/5 pesanan yang belum dibayar/);
    expect(getRates).not.toHaveBeenCalled();
    expect(state.ordersCreated).toBe(0);

    state.unpaid = 4;
    expect((await order()).status).toBe(201);
  });

  it("does not pay again for repeated orders with a courier that does not exist", async () => {
    for (let i = 0; i < 30; i++) expect((await order("nope")).status).toBe(409);
    expect(getRates).toHaveBeenCalledTimes(1);
    expect(state.ordersCreated).toBe(0);
  });

  it("stops at the daily allowance when a script changes the address every time", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 30; i++) statuses.push((await order("nope", `IDNP6IDNC148IDND${1000 + i}`)).status);
    expect(getRates).toHaveBeenCalledTimes(20);
    expect(statuses.slice(0, 20).every((s) => s === 409)).toBe(true);
    expect(statuses.slice(20).every((s) => s === 429)).toBe(true);
  });

  it("makes no paid call and no order once the site budget is used up", async () => {
    state.refuse = "site_monthly";
    const res = await order();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain("WhatsApp");
    expect(getRates).not.toHaveBeenCalled();
    expect(state.ordersCreated).toBe(0);
  });

  it("rate limits order attempts before doing any work", async () => {
    rateLimit.mockResolvedValue(false);
    expect((await order()).status).toBe(429);
    expect(getRates).not.toHaveBeenCalled();
    expect(state.ordersCreated).toBe(0);
  });

  it("hides Biteship's own error text from the customer", async () => {
    const { BiteshipError } = await import("@/lib/biteship");
    getRates.mockRejectedValue(new BiteshipError("Insufficient balance, please top up", 400));
    const res = await quote(post("/api/shipping/quote", { area_id: AREA }));
    expect(res.status).toBe(502);
    const { error } = await res.json();
    expect(error).not.toContain("balance");
    expect(error).toContain("WhatsApp");
  });
});

describe("the customer is billed what they saw", () => {
  beforeEach(() => {
    state.cache.clear();
    state.lookups = 0;
    state.refuse = null;
    state.ordersCreated = 0;
    state.orderError = null;
    state.cart = [line()];
    state.unpaid = 0;
    adminRpc.mockClear();
    rateLimit.mockReset().mockResolvedValue(true);
    getRates.mockReset().mockResolvedValue([
      { courier_code: "jne", courier_name: "JNE", courier_service_code: "reg", courier_service_name: "Reguler", price: 11000 },
    ]);
  });

  it("refuses when the total on screen is not today's total, before paying for a lookup", async () => {
    const res = await order("jne", AREA, { subtotal: 50000 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/berubah/);
    expect(getRates).not.toHaveBeenCalled();
    expect(state.ordersCreated).toBe(0);
  });

  it("accepts a matching total and has the database check it again", async () => {
    expect((await order("jne", AREA, { subtotal: 59000 })).status).toBe(201);
    expect(adminRpc).toHaveBeenCalledWith("create_order_from_cart", expect.objectContaining({ p_expected_subtotal: 59000 }));
  });

  it("still serves a checkout page opened before this version", async () => {
    expect((await order()).status).toBe(201);
  });

  it("ignores lines that cannot be sold: archived, hidden, or another product's size", async () => {
    state.cart = [
      line(),
      line({ product: { status: "archived" }, size: { product_id: "p1", price: 900000, weight_grams: 100 } }),
      line({ product: null, size: { product_id: "p1", price: 900000, weight_grams: 100 } }),
      line({ product_id: "expensive", size: { product_id: "p1", price: 900000, weight_grams: 100 } }),
    ];
    await order();
    // 59,000 is below the free shipping threshold; with the other lines it would not be.
    expect(adminRpc).toHaveBeenCalledWith(
      "create_order_from_cart",
      expect.objectContaining({ p_shipping_fee: 11000, p_shipping_weight_grams: 260, p_expected_subtotal: 59000 }),
    );
  });

  it("explains a stock or cart problem in Indonesian, without codes", async () => {
    for (const [raw, expected] of [
      ["INSUFFICIENT_STOCK: ClariPet Breath (1 available, 2 requested)", /Stok ClariPet Breath tinggal 1/],
      ["INSUFFICIENT_STOCK: ClariPet Breath (0 available, 1 requested)", /ClariPet Breath .*habis/],
      ["CART_CHANGED", /berubah/],
      ["CART_EMPTY", /kosong/],
    ] as const) {
      state.orderError = raw;
      const res = await order();
      expect(res.status).toBe(409);
      const { error } = await res.json();
      expect(error).toMatch(expected);
      expect(error).not.toMatch(/[A-Z]+_[A-Z]+/);
    }
  });
});
