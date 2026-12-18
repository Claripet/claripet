import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { requireUser } from "@/lib/helpers/auth";
import { getClientIp } from "@/lib/helpers/clientIp";
import { getCustomerRates, LookupRefusedError } from "@/lib/shippingQuote";
import { loadCartTotals } from "@/lib/cartTotals";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { shippingQuoteSchema } from "@/lib/validators/shipping";
import { createClient } from "@/lib/supabase/server";
import { BiteshipError } from "@/lib/biteship";
import { safeLog } from "@/lib/helpers/safeLog";

export const dynamic = "force-dynamic";

/**
 * POST /api/shipping/quote   { area_id }
 *
 * Signed-in only (checkout already is, via middleware). A quote costs Rp5 from
 * the Biteship balance unless it is cached; getCustomerRates() keeps that
 * inside the budget.
 */
export const POST = withErrorHandling(async (req: Request) => {
  const user = await requireUser();

  if (!(await rateLimit(`shipping_user_${user.id}`, 20, 60 * 1000))) {
    return error("Terlalu banyak permintaan. Silakan coba lagi nanti.", 429);
  }
  const ip = getClientIp(req);
  if (ip !== "unknown" && !(await rateLimit(`shipping_${ip}`, 30, 60 * 1000))) {
    return error("Terlalu banyak permintaan. Silakan coba lagi nanti.", 429);
  }

  const body = await req.json();
  const input = shippingQuoteSchema.parse(body);

  const supabase = await createClient();
  const totals = await loadCartTotals(supabase, user.id);
  if (totals.itemCount === 0) return error("Keranjang kosong", 400);

  try {
    const rates = await getCustomerRates(user.id, {
      areaId: input.area_id,
      coordinate:
        input.latitude !== undefined && input.longitude !== undefined
          ? { latitude: input.latitude, longitude: input.longitude }
          : null,
      subtotal: totals.subtotal,
      weightGrams: totals.weightGrams,
    });
    return ok({ rates, weightGrams: totals.weightGrams });
  } catch (err) {
    if (err instanceof LookupRefusedError) return error(err.message, err.status);
    if (err instanceof BiteshipError) {
      // Empty balance, wrong key, courier down: for the shop to read, not the customer.
      safeLog.error("Biteship rates failed", err);
      return error("Ongkir sedang tidak bisa dihitung. Coba lagi sebentar lagi, atau hubungi kami via WhatsApp.", 502);
    }
    return error(err instanceof Error ? err.message : "Gagal menghitung ongkir", 502);
  }
});
