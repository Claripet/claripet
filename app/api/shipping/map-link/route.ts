import { z } from "zod";
import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { requireUser } from "@/lib/helpers/auth";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { safeLog } from "@/lib/helpers/safeLog";
import { coordsFromMapText, firstUrl, isShortMapLink } from "@/lib/mapLinks";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ text: z.string().trim().min(1).max(2000) });

/** Only Google's own hosts are followed, so this cannot be pointed elsewhere. */
const FOLLOW_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "google.com",
  "www.google.com",
  "maps.google.com",
  "google.co.id",
  "www.google.co.id",
  "maps.google.co.id",
]);
const MAX_HOPS = 4;

/**
 * POST /api/shipping/map-link   { text }
 *
 * Turns a pasted Google Maps share into a delivery point. Full links and bare
 * coordinates are read in the browser already; this route exists for short
 * maps.app.goo.gl links, which only reveal the place by redirecting to the
 * full URL. Each hop's Location is read without fetching anything outside
 * Google's hosts.
 */
export const POST = withErrorHandling(async (req: Request) => {
  const user = await requireUser();
  if (!(await rateLimit(`maplink_user_${user.id}`, 20, 60 * 1000))) {
    return error("Terlalu banyak percobaan. Coba lagi sebentar lagi.", 429);
  }

  const { text } = bodySchema.parse(await req.json());
  const direct = coordsFromMapText(text);
  if (direct) return ok(direct);

  const url = firstUrl(text);
  if (!url || !isShortMapLink(url)) {
    return error("Link ini tidak berisi titik lokasi. Salin link dari tombol Bagikan di Google Maps.", 422);
  }

  let current = url;
  try {
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const host = new URL(current).hostname.toLowerCase();
      if (!FOLLOW_HOSTS.has(host)) break;
      const res = await fetch(current, {
        redirect: "manual",
        headers: { "user-agent": "Mozilla/5.0 (compatible; ClariPet)" },
      });
      const location = res.headers.get("location");
      if (res.status < 300 || res.status >= 400 || !location) break;
      current = new URL(location, current).toString();
      const coords = coordsFromMapText(current);
      if (coords) return ok(coords);
    }
  } catch (err) {
    safeLog.error("Map link resolve failed", err);
    return error("Link Google Maps tidak bisa dibuka. Coba lagi, atau klik titik di peta.", 502);
  }

  return error("Titik lokasi tidak ditemukan di link ini. Klik titik di peta saja.", 422);
});
