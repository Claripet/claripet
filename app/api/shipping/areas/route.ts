import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { requireUser } from "@/lib/helpers/auth";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { searchAreas } from "@/lib/biteship";
import { areaSearchSchema } from "@/lib/validators/shipping";
import { safeLog } from "@/lib/helpers/safeLog";
import { getClientIp } from "@/lib/helpers/clientIp";
import { AREAS_CACHE_SECONDS, areasCacheKey, budgetMessage, cacheGet, cachePut, spendLookup } from "@/lib/biteshipBudget";

type AreaOption = { id: string; label: string; postalCode: string };

export const dynamic = "force-dynamic";

/**
 * GET /api/shipping/areas?q=beji
 *
 * Kecamatan search for the address forms. Signed-in only for the same reason
 * as the quote route: every call spends a request on the store's API key.
 */
export const GET = withErrorHandling(async (req: Request) => {
  const user = await requireUser();
  if (!(await rateLimit(`areas_user_${user.id}`, 40, 60 * 1000))) {
    return error("Terlalu banyak pencarian. Coba lagi sebentar lagi.", 429);
  }
  const ip = getClientIp(req);
  if (ip !== "unknown" && !(await rateLimit(`areas_${ip}`, 60, 60 * 1000))) {
    return error("Terlalu banyak pencarian. Coba lagi sebentar lagi.", 429);
  }

  const { q } = areaSearchSchema.parse({ q: new URL(req.url).searchParams.get("q") ?? "" });

  // Kecamatan names barely change, so a search anyone made this week is free.
  const cacheKey = areasCacheKey(q);
  const cached = await cacheGet<AreaOption[]>(cacheKey);
  if (cached) return ok(cached);

  // Each real search costs Rp2 from the Biteship balance.
  const spend = await spendLookup(user.id, "areas");
  if (spend !== "ok") return error(budgetMessage(spend, "areas"), spend === "user_daily" ? 429 : 503);

  try {
    const areas = await searchAreas(q);
    const options: AreaOption[] = areas.slice(0, 15).map((a) => ({
      id: a.id,
      label: a.name,
      postalCode: a.postal_code ? String(a.postal_code) : "",
    }));
    await cachePut(cacheKey, options, AREAS_CACHE_SECONDS);
    return ok(options);
  } catch (err) {
    safeLog.error("Area search failed", err);
    return error("Gagal mencari kecamatan. Coba lagi.", 502);
  }
});
