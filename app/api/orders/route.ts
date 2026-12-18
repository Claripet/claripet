export const dynamic = "force-dynamic";

import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/helpers/auth";
import { createOrderSchema, orderQuerySchema } from "@/lib/validators/order";
import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { createAdminClient } from "@/lib/supabase/admin";
import { pickRate, type ShippingRate } from "@/lib/shipping";
import { getCustomerRates, LookupRefusedError } from "@/lib/shippingQuote";
import { loadCartTotals } from "@/lib/cartTotals";
import { getClientIp } from "@/lib/helpers/clientIp";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { stripDangerousMarkup } from "@/lib/helpers/sanitize";
import { safeLog } from "@/lib/helpers/safeLog";
import type { NextRequest } from "next/server";

// GET /api/orders — list user's orders
export const GET = withErrorHandling(async (req: NextRequest) => {
  const user = await requireUser();
  const { searchParams } = new URL(req.url);

  const query = orderQuerySchema.parse({
    status: searchParams.get("status") ?? undefined,
    page: searchParams.get("page") ?? 1,
    limit: searchParams.get("limit") ?? 20,
  });

  const supabase = await createClient();

  let qb = supabase
    .from("orders")
    .select("*, items:order_items(*)", { count: "exact" })
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (query.status) {
    qb = qb.eq("status", query.status);
  }

  const from = (query.page - 1) * query.limit;
  const to = from + query.limit - 1;
  qb = qb.range(from, to);

  const { data, count, error: dbError } = await qb;

  if (dbError) return error(dbError.message, 500);

  return ok({
    orders: data ?? [],
    total: count ?? 0,
    page: query.page,
    limit: query.limit,
  });
});

const CART_CHANGED = "Harga, stok, atau isi keranjang berubah. Cek lagi totalnya sebelum membayar.";

// An unpaid order holds its stock until it expires (up to 3 hours, 022).
const MAX_UNPAID_ORDERS = 5;

/** What the customer should read when create_order_from_cart refuses, or null if it simply failed. */
function refusalMessage(raw: string | undefined): string | null {
  if (raw?.includes("CART_EMPTY")) return "Keranjang kosong";
  if (raw?.includes("CART_CHANGED")) return CART_CHANGED;
  const stock = raw?.match(/INSUFFICIENT_STOCK: (.+) \((\d+) available/);
  if (!stock) return null;
  const [, name, left] = stock;
  return left === "0"
    ? `${name} baru saja habis. Hapus dari keranjang untuk lanjut.`
    : `Stok ${name} tinggal ${left}. Kurangi jumlahnya di keranjang untuk lanjut.`;
}

// POST /api/orders — create order from cart. 409 means the cart, a price, the
// stock or the courier is no longer what the customer was looking at.
export const POST = withErrorHandling(async (req: Request) => {
  const user = await requireUser();

  // An attempt can cost a paid ongkir lookup and reserves stock.
  if (!(await rateLimit(`order_user_${user.id}`, 10, 60 * 1000))) {
    return error("Terlalu banyak percobaan. Coba lagi sebentar lagi.", 429);
  }
  const ip = getClientIp(req);
  if (ip !== "unknown" && !(await rateLimit(`order_${ip}`, 30, 60 * 1000))) {
    return error("Terlalu banyak percobaan. Coba lagi sebentar lagi.", 429);
  }

  const body = await req.json();
  const input = createOrderSchema.parse(body);

  const supabase = await createClient();

  const { count: unpaid } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("status", "pending");
  if ((unpaid ?? 0) >= MAX_UNPAID_ORDERS) {
    return error(
      `Anda punya ${unpaid} pesanan yang belum dibayar. Bayar dulu lewat menu My Orders, atau tunggu sampai kedaluwarsa (paling lama 3 jam).`,
      429,
    );
  }

  // Resolve shipping address
  let shippingAddress: Record<string, string | number>;

  if (input.shipping_address) {
    shippingAddress = input.shipping_address;
  } else if (input.shipping_address_id) {
    const { data: addr } = await supabase
      .from("addresses")
      .select("full_name, phone, street, city, province, postal_code, area_name, area_id")
      .eq("id", input.shipping_address_id)
      .eq("user_id", user.id)
      .single();

    if (!addr) return error("Alamat tidak ditemukan", 404);
    if (!addr.area_name || !addr.area_id) {
      return error("Lengkapi kecamatan untuk alamat ini dulu.", 400);
    }
    shippingAddress = addr;
  } else {
    return error("Isi alamat pengiriman dulu", 400);
  }

  // Subtotal and parcel weight come from the server-side cart, priced and
  // weighed off product_sizes. The subtotal decides free shipping ONLY; the
  // order's own subtotal is recomputed inside create_order_from_cart from the
  // same rows, so the two cannot disagree about item prices.
  const totals = await loadCartTotals(supabase, user.id);
  if (totals.itemCount === 0) {
    return error("Keranjang kosong", 409);
  }
  // The customer must be billed the total they saw.
  if (input.subtotal !== undefined && input.subtotal !== totals.subtotal) {
    return error(CART_CHANGED, 409);
  }

  let shippingQuote: ShippingRate | null;
  try {
    const rates = await getCustomerRates(user.id, {
      areaId: String(shippingAddress.area_id),
      coordinate:
        typeof shippingAddress.latitude === "number" && typeof shippingAddress.longitude === "number"
          ? { latitude: shippingAddress.latitude, longitude: shippingAddress.longitude }
          : null,
      subtotal: totals.subtotal,
      weightGrams: totals.weightGrams,
    });
    shippingQuote = pickRate(rates, input.courier_code, input.courier_service_code);
  } catch (err) {
    if (err instanceof LookupRefusedError) return error(err.message, err.status);
    safeLog.error("Order shipping quote failed", err);
    return error("Gagal menghitung ongkir. Silakan coba lagi.", 502);
  }
  // Falling back to another courier would bill (and ship) something the
  // customer did not choose.
  if (!shippingQuote) {
    return error("Kurir yang dipilih tidak tersedia lagi. Silakan hitung ulang ongkir.", 409);
  }

  // create_order_from_cart is service-role only since 023: when customers
  // could call it themselves they could also pass p_shipping_fee = 0. The user
  // id is taken from the verified session above, never from the request body.
  const admin = createAdminClient();
  const { data: orderId, error: rpcError } = await admin.rpc(
    "create_order_from_cart",
    {
      p_user_id: user.id,
      p_shipping_address: shippingAddress,
      p_shipping_fee: shippingQuote.fee,
      p_courier_code: shippingQuote.courierCode,
      p_courier_service: shippingQuote.courierServiceCode || shippingQuote.courierServiceName,
      p_shipping_etd: shippingQuote.etd || null,
      p_shipping_weight_grams: totals.weightGrams,
      p_payment_method: input.payment_method ?? null,
      p_notes: input.notes ? stripDangerousMarkup(input.notes) : null,
      // Free shipping was decided on this subtotal; the database refuses if
      // the cart was edited since.
      p_expected_subtotal: totals.subtotal,
    },
  );

  if (rpcError) {
    const refusal = refusalMessage(rpcError.message);
    if (refusal) return error(refusal, 409);
    safeLog.error("Order Creation RPC Error", rpcError);
    return error("Gagal membuat pesanan", 500);
  }

  // Fetch the new order
  const { data: order } = await supabase
    .from("orders")
    .select("*, items:order_items(*)")
    .eq("id", orderId)
    .single();

  return ok(order, 201);
});
