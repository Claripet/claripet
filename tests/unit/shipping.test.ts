import { describe, it, expect } from "vitest";
import {
  FREE_SHIPPING_THRESHOLD,
  DEFAULT_PACKAGE_WEIGHT_GRAMS,
  ALLOWED_COURIERS,
  SHIPPING_ORIGIN,
  INSTANT_COURIERS,
  INSTANT_MAX_KM,
  buildRates,
  distanceKm,
  formatEtd,
  isInstantCourier,
  isRegularService,
  pickRate,
} from "@/lib/shipping";
import type { BiteshipPricing } from "@/lib/biteship";
import { statusFromBiteship, extractWebhookRefs } from "@/lib/biteshipOrders";
import { shippingQuoteSchema } from "@/lib/validators/shipping";

const price = (p: Partial<BiteshipPricing>): BiteshipPricing => ({
  courier_code: "jne",
  courier_service_code: "reg",
  courier_service_name: "Reguler",
  shipment_duration_range: "2 - 3",
  shipment_duration_unit: "days",
  price: 15000,
  ...p,
});

describe("shipping constants", () => {
  it("exposes the free-shipping threshold", () => {
    expect(FREE_SHIPPING_THRESHOLD).toBe(250000);
  });

  it("defaults package weight to 1000g", () => {
    expect(DEFAULT_PACKAGE_WEIGHT_GRAMS).toBe(1000);
  });

  it("ships from Jakarta", () => {
    expect(SHIPPING_ORIGIN).toBe("Jakarta");
  });

  it("offers JNE and J&T as regular couriers", () => {
    expect(ALLOWED_COURIERS).toEqual(["jne", "jnt"]);
  });

  it("offers Grab as the instant courier, within 10 km", () => {
    expect(INSTANT_COURIERS).toEqual(["grab"]);
    expect(INSTANT_MAX_KM).toBe(10);
    expect(isInstantCourier("grab")).toBe(true);
    expect(isInstantCourier("jne")).toBe(false);
  });
});

describe("isRegularService", () => {
  it.each([
    ["jne", "reg", true],
    ["jne", "ctc", true],
    ["jne", "yes", false],
    ["jnt", "ez", true],
    ["jnt", "jnd", false],
    ["sicepat", "reg", false],
    ["anteraja", "reg", false],
  ])("%s %s -> %s", (courier_code, courier_service_code, expected) => {
    expect(isRegularService({ courier_code, courier_service_code })).toBe(expected);
  });
});

describe("formatEtd", () => {
  it("formats day ranges in Indonesian", () => {
    expect(formatEtd({ shipment_duration_range: "2 - 3", shipment_duration_unit: "days" })).toBe("2-3 hari");
  });

  it("collapses a same-day range like Biteship's 1 - 1", () => {
    expect(formatEtd({ shipment_duration_range: "1 - 1", shipment_duration_unit: "days" })).toBe("1 hari");
  });

  it("formats hours", () => {
    expect(formatEtd({ shipment_duration_range: "6 - 8", shipment_duration_unit: "hours" })).toBe("6-8 jam");
  });

  it("falls back to Biteship's duration text", () => {
    expect(formatEtd({ duration: "1 - 2 days" })).toBe("1 - 2 days");
  });
});

describe("buildRates", () => {
  it("keeps the cheapest regular service per allowed courier, in a fixed order", () => {
    const rates = buildRates([
      price({ courier_code: "sicepat", courier_service_code: "reg", price: 12000 }),
      price({ courier_code: "jne", courier_service_code: "reg", price: 18000 }),
      price({ courier_code: "jne", courier_service_code: "ctc", price: 11000 }),
      price({ courier_code: "jne", courier_service_code: "yes", price: 9000 }),
      price({ courier_code: "jnt", courier_service_code: "ez", price: 14000 }),
      price({ courier_code: "anteraja", courier_service_code: "reg", price: 5000 }),
    ]);
    expect(rates.map((r) => [r.courierCode, r.courierServiceCode, r.fee])).toEqual([
      ["jne", "ctc", 11000],
      ["jnt", "ez", 14000],
    ]);
    expect(rates.every((r) => !r.instant)).toBe(true);
    expect(rates[0].courierName).toBe("JNE");
    expect(rates[0].etd).toBe("2-3 hari");
  });

  it("zeroes the fee but keeps the courier price at the free-shipping threshold", () => {
    const [rate] = buildRates([price({ price: 20000 })], FREE_SHIPPING_THRESHOLD);
    expect(rate.freeShipping).toBe(true);
    expect(rate.fee).toBe(0);
    expect(rate.originalFee).toBe(20000);
  });

  it("adds Grab Instant and Same Day after the regular couriers only when allowed", () => {
    const pricing = [
      price({ courier_code: "grab", courier_service_code: "same_day", price: 19000, shipment_duration_range: "4 - 8", shipment_duration_unit: "hours" }),
      price({ courier_code: "grab", courier_service_code: "instant", price: 21000, shipment_duration_range: "1 - 3", shipment_duration_unit: "hours" }),
      price({ courier_code: "grab", courier_service_code: "instant_car", price: 37000 }),
      price({ courier_code: "jne", courier_service_code: "reg", price: 10000 }),
    ];
    expect(buildRates(pricing).map((r) => r.courierCode)).toEqual(["jne"]);

    const rates = buildRates(pricing, 0, { allowInstant: true });
    expect(rates.map((r) => [r.courierCode, r.courierServiceCode, r.courierServiceName, r.etd])).toEqual([
      ["jne", "reg", "Reguler", "2-3 hari"],
      ["grab", "instant", "Instant", "1-3 jam"],
      ["grab", "same_day", "Same Day", "4-8 jam"],
    ]);
    expect(rates[1].instant).toBe(true);
  });

  it("never makes instant delivery free", () => {
    const rates = buildRates(
      [price({ price: 10000 }), price({ courier_code: "grab", courier_service_code: "instant", price: 19000 })],
      FREE_SHIPPING_THRESHOLD,
      { allowInstant: true },
    );
    expect(rates.map((r) => [r.courierCode, r.fee, r.freeShipping])).toEqual([
      ["jne", 0, true],
      ["grab", 19000, false],
    ]);
  });

  it("drops zero and non-numeric prices", () => {
    expect(buildRates([price({ price: 0 }), price({ price: Number.NaN })])).toEqual([]);
  });

  it("finds the customer's pick case-insensitively", () => {
    const rates = buildRates([price({ courier_service_code: "REG" })]);
    expect(pickRate(rates, "jne", "REG")?.courierServiceCode).toBe("reg");
    expect(pickRate(rates, "jnt", "ez")).toBeNull();
  });
});

describe("distanceKm", () => {
  it("measures Tebet to Kuningan at about 3 km and Tebet to Beji at about 17 km", () => {
    const tebet = { latitude: -6.2262, longitude: 106.858 };
    expect(distanceKm(tebet, { latitude: -6.2297, longitude: 106.8295 })).toBeCloseTo(3.2, 0);
    const beji = distanceKm(tebet, { latitude: -6.3769, longitude: 106.8215 });
    expect(beji).toBeGreaterThan(INSTANT_MAX_KM);
    expect(beji).toBeLessThan(20);
  });
});

describe("statusFromBiteship", () => {
  it("moves a packed order to shipped once the courier has it", () => {
    expect(statusFromBiteship("processing", "picked")).toBe("shipped");
    expect(statusFromBiteship("processing", "in_transit")).toBe("shipped");
  });

  it("moves to delivered, even skipping shipped", () => {
    expect(statusFromBiteship("processing", "delivered")).toBe("delivered");
    expect(statusFromBiteship("shipped", "delivered")).toBe("delivered");
  });

  it("never moves backwards or touches unpaid/cancelled orders", () => {
    expect(statusFromBiteship("delivered", "in_transit")).toBeNull();
    expect(statusFromBiteship("shipped", "picked")).toBeNull();
    expect(statusFromBiteship("pending", "delivered")).toBeNull();
    expect(statusFromBiteship("cancelled", "delivered")).toBeNull();
  });

  it("ignores pre-pickup and problem statuses", () => {
    expect(statusFromBiteship("processing", "confirmed")).toBeNull();
    expect(statusFromBiteship("processing", "courier_not_found")).toBeNull();
    expect(statusFromBiteship("processing", undefined)).toBeNull();
  });
});

describe("extractWebhookRefs", () => {
  it("reads order_id and courier_waybill_id from an order.status event", () => {
    expect(
      extractWebhookRefs({
        event: "order.status",
        order_id: "5dd599ebdefcd4158eb8470b",
        courier_waybill_id: "WYB-1112223333443",
        status: "picked",
      }),
    ).toEqual({ orderIds: ["5dd599ebdefcd4158eb8470b"], waybills: ["WYB-1112223333443"] });
  });

  it("rejects values that could inject into the PostgREST filter", () => {
    expect(extractWebhookRefs({ order_id: "abc),status.eq.paid", courier_waybill_id: "x y" })).toEqual({
      orderIds: [],
      waybills: [],
    });
  });

  it("tolerates an empty or non-object body (dashboard URL check)", () => {
    expect(extractWebhookRefs(null)).toEqual({ orderIds: [], waybills: [] });
    expect(extractWebhookRefs("ping")).toEqual({ orderIds: [], waybills: [] });
  });
});

describe("shippingQuoteSchema", () => {
  it("accepts a Biteship area ID", () => {
    expect(shippingQuoteSchema.parse({ area_id: "IDNP6IDNC148IDND843IDZ12250" }).area_id).toBe(
      "IDNP6IDNC148IDND843IDZ12250",
    );
  });

  it("rejects free text", () => {
    expect(shippingQuoteSchema.safeParse({ area_id: "Jakarta Selatan" }).success).toBe(false);
  });

  it("accepts an optional pin inside Indonesia and rejects swapped coordinates", () => {
    const area_id = "IDNP6IDNC148IDND845IDZ12810";
    expect(shippingQuoteSchema.safeParse({ area_id, latitude: -6.2262, longitude: 106.858 }).success).toBe(true);
    expect(shippingQuoteSchema.safeParse({ area_id, latitude: 106.858, longitude: -6.2262 }).success).toBe(false);
  });
});
