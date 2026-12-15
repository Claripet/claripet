import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { requireUser } from "@/lib/helpers/auth";
import { getClientIp } from "@/lib/helpers/clientIp";
import { getShippingRates } from "@/lib/shipping";
import { loadCartTotals } from "@/lib/cartTotals";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { shippingQuoteSchema } from "@/lib/validators/shipping";
import { createClient } from "@/lib/supabase/server";
import {
  budgetMessage,
  cacheGet,
  cachePut,
  RATES_CACHE_SECONDS,
  ratesCacheKey,
  spendLookup,
} from "@/lib/biteshipBudget";
import type { ShippingRate } from "@/lib/shipping";

export const dynamic = "force-dynamic";

/**
 * POST /api/shipping/quote   { area_id }
 *
 * Signed-in only (checkout already is, via middleware). Every call spends a
 * Biteship API request on the store's key, so an open endpoint was free
 * quota for anyone, and the per-IP limit alone could be dodged with a forged
 * header.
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

  const query = {
    areaId: input.area_id,
    coordinate:
      input.latitude !== undefined && input.longitude !== undefined
        ? { latitude: input.latitude, longitude: input.longitude }
        : null,
    subtotal: totals.subtotal,
    weightGrams: totals.weightGrams,
  };

  // The same question again (button pressed twice, page reloaded) is free.
  const cacheKey = ratesCacheKey(query);
  const cached = await cacheGet<ShippingRate[]>(cacheKey);
  if (cached) return ok({ rates: cached, weightGrams: totals.weightGrams });

  // Each real lookup costs Rp5 from the Biteship balance: daily per-customer
  // allowance plus a site-wide budget, so a script can't drain it.
  const spend = await spendLookup(user.id, "rates");
  if (spend !== "ok") return error(budgetMessage(spend, "rates"), spend === "user_daily" ? 429 : 503);

  let rates;
  try {
    rates = await getShippingRates(query);
  } catch (err) {
    return error(err instanceof Error ? err.message : "Gagal menghitung ongkir", 502);
  }

  await cachePut(cacheKey, rates, RATES_CACHE_SECONDS);
  return ok({ rates, weightGrams: totals.weightGrams });
});
