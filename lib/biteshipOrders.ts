/**
 * Order-level Biteship flows: creating the shipment for a paid order and
 * pulling the courier's resi/status back into the order.
 *
 * Status updates always come from Biteship's order API, never from a webhook
 * body: the webhook is unsigned, so it only says "look at this order" and
 * syncOrderFromBiteship fetches the truth.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import {
  BiteshipError,
  DUPLICATE_REFERENCE_CODE,
  cancelOrder,
  createOrder,
  getOrder,
  originAreaId,
  originCoordinates,
  senderInfo,
  type BiteshipOrder,
} from "@/lib/biteship";
import { DEFAULT_PACKAGE_WEIGHT_GRAMS, isInstantCourier } from "@/lib/shipping";
import { queueOrderEmail } from "@/lib/email/orderEmails";
import type { OrderStatus } from "@/lib/validators/order";
import { BITESHIP_STATUS_LABELS, CANCELLABLE_STATUSES, IN_TRANSIT_STATUSES } from "@/lib/biteshipStatus";

export class ShipmentError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "ShipmentError";
  }
}

const FLOW: OrderStatus[] = ["pending", "paid", "processing", "shipped", "delivered"];

/** The order status a Biteship status moves an order to — forward only, or null. */
export function statusFromBiteship(current: OrderStatus, biteshipStatus: string | undefined): OrderStatus | null {
  if (!biteshipStatus || current === "pending" || current === "cancelled") return null;
  const s = biteshipStatus.toLowerCase();
  const target: OrderStatus | null = s === "delivered" ? "delivered" : IN_TRANSIT_STATUSES.has(s) ? "shipped" : null;
  if (!target) return null;
  return FLOW.indexOf(target) > FLOW.indexOf(current) ? target : null;
}

/** When the courier history first shows a given status, as ISO. */
function historyTime(order: BiteshipOrder, statuses: string[]): string | null {
  const hit = order.courier?.history?.find((h) => statuses.includes(h.status?.toLowerCase()));
  if (!hit?.updated_at) return null;
  const d = new Date(hit.updated_at);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Pull Biteship order IDs and waybills out of a webhook body. */
export function extractWebhookRefs(body: unknown): { orderIds: string[]; waybills: string[] } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const clean = (v: unknown) =>
    typeof v === "string" && /^[A-Za-z0-9-]{3,64}$/.test(v.trim()) ? v.trim() : null;
  const orderId = clean(b.order_id);
  const waybill = clean(b.courier_waybill_id);
  return { orderIds: orderId ? [orderId] : [], waybills: waybill ? [waybill] : [] };
}

type OrderRow = {
  id: string;
  status: OrderStatus;
  subtotal: number;
  notes: string | null;
  courier_code: string | null;
  courier_service: string | null;
  shipping_weight_grams: number | null;
  shipping_address: Record<string, unknown> | null;
  tracking_number: string | null;
  shipped_at: string | null;
  biteship_order_id: string | null;
  biteship_status: string | null;
  items?: { product_name: string; size_label: string; qty: number; unit_price: number }[];
};

const ORDER_WITH_ITEMS = "*, items:order_items(*)";

async function loadOrder(orderId: string): Promise<OrderRow> {
  const db = createAdminClient();
  const { data, error } = await db.from("orders").select(ORDER_WITH_ITEMS).eq("id", orderId).maybeSingle();
  if (error) throw new ShipmentError(error.message, 500);
  if (!data) throw new ShipmentError("Order not found", 404);
  return data as OrderRow;
}

export type ShipmentOptions =
  | { mode: "now" }
  | { mode: "scheduled"; date: string; time: string }
  | { mode: "drop_off" };

/**
 * Create the Biteship shipment for a paid order. Biteship issues the waybill
 * on creation; a pickup is booked unless the store drops the parcel off.
 */
export async function createShipmentForOrder(orderId: string, opts: ShipmentOptions) {
  const order = await loadOrder(orderId);

  if (order.status !== "paid" && order.status !== "processing") {
    throw new ShipmentError("Pengiriman hanya bisa dibuat untuk pesanan yang sudah dibayar.", 409);
  }
  if (order.biteship_order_id) {
    throw new ShipmentError("Pengiriman untuk pesanan ini sudah dibuat.", 409);
  }
  const addr = (order.shipping_address ?? {}) as Record<string, string | number | undefined>;
  const areaId = typeof addr.area_id === "string" ? addr.area_id : "";
  if (!areaId) {
    throw new ShipmentError(
      "Alamat pesanan ini tidak punya kecamatan Biteship (pesanan lama). Kirim manual lalu isi nomor resinya.",
      409,
    );
  }
  if (!order.courier_code || !order.courier_service) {
    throw new ShipmentError("Pesanan ini tidak menyimpan kurir pilihan pelanggan.", 409);
  }

  // Instant couriers (Grab) are dispatched to coordinates, right away.
  const instant = isInstantCourier(order.courier_code);
  let coordinates: { origin_coordinate: { latitude: number; longitude: number }; destination_coordinate: { latitude: number; longitude: number } } | null = null;
  if (instant) {
    const origin = originCoordinates();
    const lat = Number(addr.latitude);
    const lng = Number(addr.longitude);
    if (!origin) {
      throw new ShipmentError("Koordinat toko belum diisi (BITESHIP_ORIGIN_LATITUDE/LONGITUDE).", 503);
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || addr.latitude === undefined) {
      throw new ShipmentError("Pesanan instan ini tidak menyimpan titik lokasi penerima.", 409);
    }
    if (opts.mode !== "now") {
      throw new ShipmentError("Kurir instan hanya bisa dijemput sekarang.", 400);
    }
    coordinates = {
      origin_coordinate: origin,
      destination_coordinate: { latitude: lat, longitude: lng },
    };
  }

  // Biteship prices off the items, so the parcel weight is spread over them.
  const items = order.items ?? [];
  const totalQty = items.reduce((n, i) => n + i.qty, 0) || 1;
  const totalWeight = Math.max(order.shipping_weight_grams ?? DEFAULT_PACKAGE_WEIGHT_GRAMS, 1);
  const unitWeight = Math.max(Math.round(totalWeight / totalQty), 1);
  const shipmentItems =
    items.length > 0
      ? items.map((i) => ({
          name: `${i.product_name} ${i.size_label}`.trim().slice(0, 100),
          value: i.unit_price,
          quantity: i.qty,
          weight: unitWeight,
          category: "others",
        }))
      : [{ name: "Produk ClariPet", value: order.subtotal, quantity: 1, weight: totalWeight, category: "others" }];

  const sender = senderInfo();
  const postal = Number(addr.postal_code);

  let shipment: BiteshipOrder;
  try {
    shipment = await createOrder({
      shipper_contact_name: sender.name,
      shipper_contact_phone: sender.phone,
      shipper_organization: "ClariPet",
      origin_contact_name: sender.name,
      origin_contact_phone: sender.phone,
      origin_address: sender.address,
      origin_note: sender.note ? `Patokan: ${sender.note}` : undefined,
      origin_area_id: originAreaId(),
      origin_collection_method: opts.mode === "drop_off" ? "drop_off" : "pickup",
      destination_contact_name: String(addr.full_name ?? ""),
      destination_contact_phone: String(addr.phone ?? ""),
      destination_address: [addr.street, addr.city, addr.province].filter(Boolean).join(", "),
      destination_area_id: areaId,
      destination_postal_code: Number.isFinite(postal) && postal > 0 ? postal : undefined,
      ...(coordinates ?? {}),
      courier_company: order.courier_code,
      courier_type: order.courier_service.toLowerCase(),
      delivery_type: opts.mode === "scheduled" ? "scheduled" : "now",
      ...(opts.mode === "scheduled" ? { delivery_date: opts.date, delivery_time: opts.time } : {}),
      order_note: order.notes ? order.notes.slice(0, 200) : undefined,
      // Our order id: Biteship rejects a second shipment with the same one.
      reference_id: order.id,
      metadata: { claripet_order_id: order.id },
      items: shipmentItems,
    });
  } catch (err) {
    // Created earlier but not recorded (timeout, crash): adopt that shipment
    // instead of failing forever.
    const existing = err instanceof BiteshipError && err.code === DUPLICATE_REFERENCE_CODE
      ? String(err.details?.order_id ?? "")
      : "";
    if (!existing) throw err;
    shipment = await getOrder(existing);
  }

  const waybill = shipment.courier?.waybill_id?.trim().toUpperCase() || null;
  const now = new Date().toISOString();
  const fields: Record<string, unknown> = {
    biteship_order_id: shipment.id,
    biteship_status: shipment.status ?? null,
    biteship_synced_at: now,
    updated_at: now,
  };
  if (waybill) fields.tracking_number = waybill;

  const db = createAdminClient();
  // Booking the courier means the parcel is being packed.
  const { data: updated } = await db
    .from("orders")
    .update(order.status === "paid" ? { ...fields, status: "processing" } : fields)
    .eq("id", order.id)
    .eq("status", order.status)
    .select(ORDER_WITH_ITEMS)
    .maybeSingle();
  if (updated) return updated;

  // The status moved under us (webhook, second admin). The shipment exists at
  // Biteship regardless, so record it without touching the status.
  const { data: recorded, error } = await db
    .from("orders")
    .update(fields)
    .eq("id", order.id)
    .select(ORDER_WITH_ITEMS)
    .maybeSingle();
  if (error || !recorded) {
    throw new ShipmentError(
      `Pengiriman sudah dibuat di Biteship (${shipment.id}) tetapi gagal disimpan. Coba lagi untuk menautkannya.`,
      500,
    );
  }
  return recorded;
}

/** Fetch the shipment from Biteship and apply it to the order. */
export async function syncOrderFromBiteship(orderId: string) {
  const order = await loadOrder(orderId);
  if (!order.biteship_order_id) {
    throw new ShipmentError("Pesanan ini belum dikirim lewat Biteship.", 409);
  }

  const shipment = await getOrder(order.biteship_order_id);
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    biteship_status: shipment.status ?? order.biteship_status,
    biteship_synced_at: now,
    updated_at: now,
  };

  const waybill = shipment.courier?.waybill_id?.trim().toUpperCase();
  if (waybill && waybill !== order.tracking_number) patch.tracking_number = waybill;

  const next = statusFromBiteship(order.status, shipment.status);
  if (next) {
    patch.status = next;
    if (!order.shipped_at) {
      patch.shipped_at = historyTime(shipment, ["picked", "in_transit", "dropping_off"]) ?? now;
    }
    if (next === "delivered") patch.delivered_at = historyTime(shipment, ["delivered"]) ?? now;
  }

  const db = createAdminClient();
  const { data: updated } = await db
    .from("orders")
    .update(patch)
    .eq("id", order.id)
    .eq("status", order.status)
    .select(ORDER_WITH_ITEMS)
    .maybeSingle();

  if (!updated) return loadOrder(orderId); // changed concurrently; the next sync catches up
  if (next === "shipped") await queueOrderEmail(order.id, "shipped");
  return updated;
}

/**
 * Called before an order is cancelled: calls off the courier booking.
 * Throws a ShipmentError when the parcel is already with the courier.
 */
export async function cancelBiteshipShipment(order: {
  biteship_order_id: string | null;
  biteship_status: string | null;
}) {
  if (!order.biteship_order_id) return;
  const live = await getOrder(order.biteship_order_id);
  const status = live.status?.toLowerCase() ?? "";
  if (status === "cancelled") return;
  if (!CANCELLABLE_STATUSES.has(status)) {
    throw new ShipmentError(
      `Paket sudah ${BITESHIP_STATUS_LABELS[status]?.toLowerCase() ?? status}, jadi pengirimannya tidak bisa dibatalkan lagi.`,
      409,
    );
  }
  await cancelOrder(order.biteship_order_id, "Pesanan dibatalkan oleh penjual");
}
