/**
 * Thin client for the Biteship API (https://biteship.com/en/docs/api).
 *
 * One base URL for both modes: a `biteship_test.` key runs in Testing Mode
 * (real maps/rates/tracking data, simulated orders), a `biteship_live.` key
 * runs live. Server-only — every call spends the store's key and quota.
 */

import { STORE_SENDER } from "@/lib/store";

const BASE_URL = "https://api.biteship.com";

export class BiteshipError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: number,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "BiteshipError";
  }
}

function env(name: string) {
  return process.env[name]?.trim() ?? "";
}

function apiKey() {
  const key = env("BITESHIP_API_KEY");
  if (!key) throw new BiteshipError("BITESHIP_API_KEY is not configured");
  return key;
}

export function isBiteshipConfigured() {
  return Boolean(env("BITESHIP_API_KEY"));
}

export function isBiteshipTestMode() {
  return env("BITESHIP_API_KEY").startsWith("biteship_test.");
}

/** The store's own Biteship area — origin of every quote and shipment. */
export function originAreaId() {
  const id = env("BITESHIP_ORIGIN_AREA_ID");
  if (!id) {
    throw new BiteshipError(
      "BITESHIP_ORIGIN_AREA_ID is not configured. Set it to the store's area ID from Biteship maps.",
    );
  }
  return id;
}

export type LatLng = { latitude: number; longitude: number };

/**
 * The store's map coordinates. Instant couriers (Grab) quote and pick up by
 * coordinates, not by area; without them no instant option is offered.
 */
export function originCoordinates(): LatLng | null {
  const latitude = Number(env("BITESHIP_ORIGIN_LATITUDE"));
  const longitude = Number(env("BITESHIP_ORIGIN_LONGITUDE"));
  if (!env("BITESHIP_ORIGIN_LATITUDE") || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
}

/**
 * Pickup contact and address for created shipments. Env vars win; otherwise
 * the label sender in lib/store.ts is used, so the two cannot drift apart.
 */
export function senderInfo() {
  const info = {
    name: env("BITESHIP_SENDER_NAME") || STORE_SENDER.name,
    phone: env("BITESHIP_SENDER_PHONE") || STORE_SENDER.phone.replace(/[^\d+]/g, ""),
    address:
      env("BITESHIP_SENDER_ADDRESS") ||
      [STORE_SENDER.address, STORE_SENDER.city].filter(Boolean).join(", "),
    /** Landmark for the courier (origin_note), e.g. "Pagar emas". */
    note: env("BITESHIP_SENDER_NOTE") || STORE_SENDER.landmark,
  };
  const missing = (["name", "phone", "address"] as const).filter((k) => !info[k]);
  if (missing.length > 0) {
    throw new BiteshipError(
      `Data pengirim Biteship belum lengkap: ${missing.map((k) => `BITESHIP_SENDER_${k.toUpperCase()}`).join(", ")}`,
    );
  }
  return info;
}

type Envelope = { success?: boolean; error?: string; message?: string; code?: number; [key: string]: unknown };

async function bsRequest<T extends Envelope>(
  path: string,
  { method = "GET", body, query }: { method?: "GET" | "POST"; body?: unknown; query?: Record<string, string> } = {},
): Promise<T> {
  const url = new URL(path, BASE_URL);
  if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);

  const res = await fetch(url.toString(), {
    method,
    headers: {
      authorization: apiKey(),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  const text = await res.text();
  let json: T;
  try {
    json = JSON.parse(text) as T;
  } catch {
    throw new BiteshipError(`Biteship returned a non-JSON response (${res.status})`, res.status);
  }
  if (!res.ok || json.success === false) {
    throw new BiteshipError(
      String(json.error || json.message || `Biteship error ${res.status}`),
      res.status,
      typeof json.code === "number" ? json.code : undefined,
      (json.details as Record<string, unknown>) ?? undefined,
    );
  }
  return json;
}

// ---------------------------------------------------------------------------
// Maps
// ---------------------------------------------------------------------------

export type BiteshipArea = {
  id: string;
  name: string;
  administrative_division_level_1_name?: string;
  administrative_division_level_2_name?: string;
  administrative_division_level_3_name?: string;
  postal_code?: number | string;
};

/** Search areas; `name` reads like "Beji, Depok, Jawa Barat. 16421". */
export async function searchAreas(input: string): Promise<BiteshipArea[]> {
  const json = await bsRequest<Envelope & { areas?: BiteshipArea[] }>("/v1/maps/areas", {
    query: { countries: "ID", input, type: "single" },
  });
  return (json.areas ?? []).filter((a) => a?.id && a?.name);
}

// ---------------------------------------------------------------------------
// Rates
// ---------------------------------------------------------------------------

export type BiteshipItem = {
  name: string;
  value: number;
  quantity: number;
  /** grams */
  weight: number;
  description?: string;
  category?: string;
  sku?: string;
};

export type BiteshipPricing = {
  courier_code: string;
  courier_name?: string;
  courier_service_code: string;
  courier_service_name?: string;
  description?: string;
  duration?: string;
  shipment_duration_range?: string;
  shipment_duration_unit?: string;
  service_type?: string;
  shipping_type?: string;
  price: number;
};

export async function getRates(input: {
  originAreaId: string;
  destinationAreaId: string;
  /** Both ends' coordinates; needed for instant couriers to quote at all. */
  originCoordinate?: LatLng;
  destinationCoordinate?: LatLng;
  couriers: readonly string[];
  items: BiteshipItem[];
}): Promise<BiteshipPricing[]> {
  const coords =
    input.originCoordinate && input.destinationCoordinate
      ? {
          origin_latitude: input.originCoordinate.latitude,
          origin_longitude: input.originCoordinate.longitude,
          destination_latitude: input.destinationCoordinate.latitude,
          destination_longitude: input.destinationCoordinate.longitude,
        }
      : {};
  const json = await bsRequest<Envelope & { pricing?: BiteshipPricing[] }>("/v1/rates/couriers", {
    method: "POST",
    body: {
      origin_area_id: input.originAreaId,
      destination_area_id: input.destinationAreaId,
      ...coords,
      couriers: input.couriers.join(","),
      items: input.items,
    },
  });
  return json.pricing ?? [];
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export type BiteshipOrderPayload = {
  shipper_contact_name?: string;
  shipper_contact_phone?: string;
  shipper_organization?: string;
  origin_contact_name: string;
  origin_contact_phone: string;
  origin_address: string;
  origin_area_id: string;
  origin_collection_method?: "pickup" | "drop_off";
  origin_note?: string;
  origin_coordinate?: LatLng;
  destination_contact_name: string;
  destination_contact_phone: string;
  destination_address: string;
  destination_area_id: string;
  destination_postal_code?: number;
  destination_coordinate?: LatLng;
  destination_note?: string;
  courier_company: string;
  courier_type: string;
  delivery_type: "now" | "scheduled";
  delivery_date?: string;
  delivery_time?: string;
  order_note?: string;
  reference_id: string;
  metadata?: Record<string, unknown>;
  items: BiteshipItem[];
};

export type BiteshipOrder = {
  id: string;
  status: string;
  price?: number;
  reference_id?: string;
  courier?: {
    tracking_id?: string | null;
    waybill_id?: string | null;
    company?: string;
    type?: string;
    link?: string | null;
    history?: { status: string; note?: string; updated_at?: string; service_type?: string }[];
  };
};

export async function createOrder(payload: BiteshipOrderPayload): Promise<BiteshipOrder> {
  return bsRequest<Envelope & BiteshipOrder>("/v1/orders", { method: "POST", body: payload });
}

export async function getOrder(id: string): Promise<BiteshipOrder> {
  return bsRequest<Envelope & BiteshipOrder>(`/v1/orders/${encodeURIComponent(id)}`);
}

export async function cancelOrder(id: string, reason: string) {
  return bsRequest<Envelope>(`/v1/orders/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
    body: { cancellation_reason_code: "others", cancellation_reason: reason },
  });
}

/** Courier label PDF. Needs the Grow plan or higher on live keys. */
export async function getShippingLabelUrl(orderId: string): Promise<string> {
  const json = await bsRequest<Envelope & { file_url?: string }>(
    `/v1/orders/${encodeURIComponent(orderId)}/shipping_labels`,
  );
  if (!json.file_url) throw new BiteshipError("Biteship did not return a label URL");
  return json.file_url;
}

/** Biteship's duplicate reference_id error; `details.order_id` names the existing order. */
export const DUPLICATE_REFERENCE_CODE = 40002060;
/** Feature not included in the account's plan. */
export const PLAN_REQUIRED_CODE = 42200002;
