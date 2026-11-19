/**
 * Shipping rates — Biteship (lib/biteship.ts).
 *
 * Regular couriers (JNE, J&T) are quoted per Biteship area (kecamatan + kode
 * pos): the customer picks their area at checkout and the order stores its
 * area ID. One regular service per courier is offered.
 *
 * Instant couriers (Grab) quote by coordinates, so they are offered only when
 * the customer has pinned their location on the map AND it lies within
 * INSTANT_MAX_KM of the store.
 *
 * Free shipping zeroes the customer's fee on regular couriers once the cart
 * subtotal reaches the threshold; instant delivery is always paid in full.
 * The store pays Biteship the courier's real price either way.
 */

import { getRates, originAreaId, originCoordinates, type BiteshipPricing, type LatLng } from "@/lib/biteship";
import { COURIER_NAMES } from "@/lib/orderStatus";

export const SHIPPING_ORIGIN = "Jakarta";
export const FREE_SHIPPING_THRESHOLD = 250000;
export const DEFAULT_PACKAGE_WEIGHT_GRAMS = 1000;

// Regular couriers presented to the customer, in this order.
export const ALLOWED_COURIERS = ["jne", "jnt"] as const;
// Instant couriers, offered for nearby addresses only.
export const INSTANT_COURIERS = ["grab"] as const;
/** Instant delivery is offered up to this straight-line distance from the store. */
export const INSTANT_MAX_KM = 10;

// The service codes we treat as each regular courier's standard tier. JNE
// quotes CTC (city-to-city) instead of REG for same-city parcels.
const REGULAR_SERVICE: Record<string, string[]> = {
  jne: ["reg", "ctc"],
  jnt: ["ez"],
};

// Instant services offered, in display order. instant_car is left out: a car
// for a parcel of pet products costs double for nothing.
const INSTANT_SERVICE: Record<string, string[]> = {
  grab: ["instant", "same_day"],
};

const INSTANT_SERVICE_NAMES: Record<string, string> = {
  instant: "Instant",
  same_day: "Same Day",
};

export function isRegularService(rate: Pick<BiteshipPricing, "courier_code" | "courier_service_code">): boolean {
  const codes = REGULAR_SERVICE[rate.courier_code?.trim().toLowerCase()];
  return Boolean(codes?.includes(rate.courier_service_code?.trim().toLowerCase()));
}

export function isInstantService(rate: Pick<BiteshipPricing, "courier_code" | "courier_service_code">): boolean {
  const codes = INSTANT_SERVICE[rate.courier_code?.trim().toLowerCase()];
  return Boolean(codes?.includes(rate.courier_service_code?.trim().toLowerCase()));
}

/** True for couriers that pick up by coordinates (no area-only booking). */
export function isInstantCourier(courierCode: string | null | undefined): boolean {
  return (INSTANT_COURIERS as readonly string[]).includes(String(courierCode ?? "").toLowerCase());
}

/** Great-circle distance in km. */
export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** "2 - 3" + "days" → "2-3 hari"; falls back to Biteship's own wording. */
export function formatEtd(
  rate: Pick<BiteshipPricing, "shipment_duration_range" | "shipment_duration_unit" | "duration">,
): string {
  // Biteship sends "1 - 1" for next-day services; show that as "1".
  const range = (rate.shipment_duration_range ?? "").replace(/\s+/g, "").replace(/^(\d+)-\1$/, "$1");
  const unit = (rate.shipment_duration_unit ?? "").toLowerCase();
  if (range && /^\d+(-\d+)?$/.test(range)) {
    if (unit.startsWith("day")) return `${range} hari`;
    if (unit.startsWith("hour")) return `${range} jam`;
  }
  return (rate.duration ?? "").trim();
}

export type ShippingRatesInput = {
  /** Biteship area ID of the destination. */
  areaId: string;
  /** The customer's pinned location; enables instant couriers when near. */
  coordinate?: LatLng | null;
  weightGrams?: number;
  subtotal?: number;
};

/** A single courier service option the customer can choose. */
export type ShippingRate = {
  courierCode: string;
  courierName: string;
  /** Biteship courier_service_code (e.g. reg, ez, instant) — sent back as courier_type. */
  courierServiceCode: string;
  courierServiceName: string;
  description: string;
  etd: string;
  /** Final fee after free-shipping is applied (0 when freeShipping). */
  fee: number;
  /** The courier's price before any free-shipping discount. */
  originalFee: number;
  freeShipping: boolean;
  /** Same-day courier booked by coordinates (Grab). */
  instant: boolean;
};

/**
 * Turn raw Biteship pricing into the customer's options: the cheapest
 * regular service per regular courier, then the allowed instant services
 * (only when `allowInstant`), in a fixed order.
 */
export function buildRates(
  pricing: BiteshipPricing[],
  subtotal = 0,
  { allowInstant = false }: { allowInstant?: boolean } = {},
): ShippingRate[] {
  const freeShipping = subtotal >= FREE_SHIPPING_THRESHOLD;
  const cheapest = new Map<string, ShippingRate>();
  const instant = new Map<string, ShippingRate>();

  for (const p of pricing) {
    const courierCode = String(p.courier_code ?? "").trim().toLowerCase();
    const serviceCode = String(p.courier_service_code ?? "").trim().toLowerCase();
    const originalFee = Number(p.price);
    if (!Number.isFinite(originalFee) || originalFee <= 0) continue;

    const base = {
      courierCode,
      courierName: COURIER_NAMES[courierCode] ?? p.courier_name ?? courierCode.toUpperCase(),
      courierServiceCode: serviceCode,
      description: p.description || "",
      etd: formatEtd(p),
      originalFee,
    };

    if ((ALLOWED_COURIERS as readonly string[]).includes(courierCode) && isRegularService(p)) {
      const rate: ShippingRate = {
        ...base,
        courierServiceName: p.courier_service_name || "Reguler",
        fee: freeShipping ? 0 : originalFee,
        freeShipping,
        instant: false,
      };
      const current = cheapest.get(courierCode);
      if (!current || rate.originalFee < current.originalFee) cheapest.set(courierCode, rate);
    } else if (allowInstant && (INSTANT_COURIERS as readonly string[]).includes(courierCode) && isInstantService(p)) {
      instant.set(`${courierCode}:${serviceCode}`, {
        ...base,
        courierServiceName: INSTANT_SERVICE_NAMES[serviceCode] ?? p.courier_service_name ?? serviceCode,
        fee: originalFee,
        freeShipping: false,
        instant: true,
      });
    }
  }

  const regular = (ALLOWED_COURIERS as readonly string[])
    .map((code) => cheapest.get(code))
    .filter((r): r is ShippingRate => Boolean(r));
  const instantRates = (INSTANT_COURIERS as readonly string[]).flatMap((code) =>
    (INSTANT_SERVICE[code] ?? [])
      .map((service) => instant.get(`${code}:${service}`))
      .filter((r): r is ShippingRate => Boolean(r)),
  );
  return [...regular, ...instantRates];
}

/** Fetch the courier services a customer can choose for a destination. */
export async function getShippingRates(input: ShippingRatesInput): Promise<ShippingRate[]> {
  const areaId = input.areaId?.trim();
  if (!areaId) throw new Error("Pilih kecamatan tujuan dulu");
  const weightGrams = Math.max(Math.round(input.weightGrams ?? DEFAULT_PACKAGE_WEIGHT_GRAMS), 1);

  const origin = originCoordinates();
  const destination = input.coordinate ?? null;
  const allowInstant = Boolean(origin && destination && distanceKm(origin, destination) <= INSTANT_MAX_KM);

  const pricing = await getRates({
    originAreaId: originAreaId(),
    destinationAreaId: areaId,
    ...(allowInstant && origin && destination
      ? { originCoordinate: origin, destinationCoordinate: destination }
      : {}),
    couriers: allowInstant ? [...ALLOWED_COURIERS, ...INSTANT_COURIERS] : ALLOWED_COURIERS,
    items: [
      {
        name: "Paket ClariPet",
        value: Math.max(Math.round(input.subtotal ?? 0), 0),
        quantity: 1,
        weight: weightGrams,
      },
    ],
  });

  const rates = buildRates(pricing, input.subtotal ?? 0, { allowInstant });
  if (rates.length === 0) {
    throw new Error("Tidak ada layanan pengiriman untuk alamat ini");
  }
  return rates;
}

/** Thrown when the courier the customer picked is no longer offered. */
export class CourierUnavailableError extends Error {
  constructor() {
    super("Kurir yang dipilih tidak tersedia lagi. Silakan hitung ulang ongkir.");
    this.name = "CourierUnavailableError";
  }
}

/** Pick the customer's courier/service from a rate list, or null if it is gone. */
export function pickRate(
  rates: ShippingRate[],
  courierCode: string,
  courierServiceCode?: string,
): ShippingRate | null {
  return (
    rates.find(
      (r) =>
        r.courierCode === courierCode &&
        // Case-insensitive: orders from the RajaOngkir era stored "REG"/"EZ".
        (!courierServiceCode || r.courierServiceCode.toLowerCase() === courierServiceCode.toLowerCase()),
    ) ?? null
  );
}

/**
 * Resolve a single shipping quote — used server-side at order creation.
 *
 * The courier is required and must still be on offer: falling back to another
 * one would bill (and ship) something the customer did not choose.
 */
export async function calculateShippingQuote(
  input: ShippingRatesInput & { courierCode: string; courierServiceCode?: string },
): Promise<ShippingRate> {
  const rates = await getShippingRates(input);
  const match = pickRate(rates, input.courierCode, input.courierServiceCode);
  if (!match) throw new CourierUnavailableError();
  return match;
}
