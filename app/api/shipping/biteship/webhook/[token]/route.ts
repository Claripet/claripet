import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClientIp } from "@/lib/helpers/clientIp";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { logSecurityEvent } from "@/lib/helpers/securityLog";
import { extractWebhookRefs, syncOrderFromBiteship } from "@/lib/biteshipOrders";

export const dynamic = "force-dynamic";

/** Constant-time string comparison (Workers have no crypto.timingSafeEqual). */
function safeEqual(a: string, b: string) {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * POST /api/shipping/biteship/webhook/<BITESHIP_WEBHOOK_TOKEN>
 *
 * Registered in the Biteship dashboard (Integrasi → Webhook) for the
 * order.status, order.waybill_id and order.price events.
 *
 * Biteship does not sign webhooks, so this endpoint trusts nothing in the
 * body. The secret path proves the caller knows the URL we registered; the
 * body only names which shipment changed, and that shipment is re-read from
 * Biteship's order API before the order is touched. A forged call can
 * therefore at most trigger a harmless re-sync.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const expected = process.env.BITESHIP_WEBHOOK_TOKEN?.trim() ?? "";
  const ip = getClientIp(req);

  if (!expected) {
    console.error("[Biteship webhook] BITESHIP_WEBHOOK_TOKEN is not set");
    return NextResponse.json({ error: "Server misconfiguration" }, { status: 500 });
  }
  if (!safeEqual(token, expected)) {
    await logSecurityEvent("webhook_signature_invalid", { source: "biteship", ip });
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!(await rateLimit("biteship_webhook", 300, 60 * 1000))) {
    return NextResponse.json({ error: "Too Many Requests" }, { status: 429 });
  }

  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    // The dashboard's "test URL" check may post an empty body. Answer 200.
  }

  const { orderIds, waybills } = extractWebhookRefs(body);
  if (orderIds.length === 0 && waybills.length === 0) {
    return NextResponse.json({ ok: true, synced: 0 });
  }

  const filters = [
    ...orderIds.map((id) => `biteship_order_id.eq.${id}`),
    ...waybills.map((w) => `tracking_number.eq.${w.toUpperCase()}`),
  ];
  const { data: orders } = await createAdminClient()
    .from("orders")
    .select("id")
    .or(filters.join(","))
    .limit(5);

  let synced = 0;
  for (const order of orders ?? []) {
    try {
      await syncOrderFromBiteship(order.id);
      synced++;
    } catch (err) {
      console.error(`[Biteship webhook] sync failed for ${order.id}`, err);
    }
  }
  // Always 2xx once authenticated: a failed sync is recovered by the admin's
  // "Sinkronkan" button, and a 5xx would only make Biteship retry.
  return NextResponse.json({ ok: true, synced });
}
