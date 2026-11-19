import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { requireUser } from "@/lib/helpers/auth";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { searchAreas } from "@/lib/biteship";
import { areaSearchSchema } from "@/lib/validators/shipping";
import { safeLog } from "@/lib/helpers/safeLog";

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

  const { q } = areaSearchSchema.parse({ q: new URL(req.url).searchParams.get("q") ?? "" });

  try {
    const areas = await searchAreas(q);
    return ok(
      areas.slice(0, 15).map((a) => ({
        id: a.id,
        label: a.name,
        postalCode: a.postal_code ? String(a.postal_code) : "",
      })),
    );
  } catch (err) {
    safeLog.error("Area search failed", err);
    return error("Gagal mencari kecamatan. Coba lagi.", 502);
  }
});
