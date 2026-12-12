/**
 * Reads a delivery point out of what customers paste from Google Maps: a
 * full place link, a short maps.app.goo.gl link (resolved on the server, see
 * app/api/shipping/map-link), a WhatsApp share text that contains one, or
 * bare "lat, lng" coordinates.
 */

import { latitudeSchema, longitudeSchema } from "@/lib/validators/shipping";

export type Coords = { latitude: number; longitude: number };

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`;

/** Hosts whose short links redirect to a full Google Maps URL. */
const SHORT_LINK_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);

function valid(lat: number, lng: number): Coords | null {
  if (!latitudeSchema.safeParse(lat).success || !longitudeSchema.safeParse(lng).success) return null;
  return { latitude: round(lat), longitude: round(lng) };
}

function round(n: number) {
  return Math.round(n * 1e6) / 1e6;
}

function pair(text: string): Coords | null {
  const m = text.match(new RegExp(`^\\s*(?:loc:)?${NUM}\\s*,\\s*${NUM}\\s*$`));
  return m ? valid(Number(m[1]), Number(m[2])) : null;
}

/** The first http(s) URL in a pasted text, or null. */
export function firstUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[),.]+$/, "") : null;
}

/** A maps.app.goo.gl / goo.gl/maps link, which has no coordinates in it. */
export function isShortMapLink(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (!SHORT_LINK_HOSTS.has(u.hostname.toLowerCase())) return false;
    return u.hostname.toLowerCase() === "maps.app.goo.gl" || u.pathname.startsWith("/maps");
  } catch {
    return false;
  }
}

/**
 * Coordinates from a Google Maps URL or from pasted text. Prefers the place's
 * own pin (!3d…!4d…) over the map view centre (@lat,lng), because the view
 * centre drifts when the customer has panned before sharing.
 */
export function coordsFromMapText(input: string): Coords | null {
  const text = input.trim();
  if (!text) return null;

  const bare = pair(text);
  if (bare) return bare;

  const url = firstUrl(text);
  if (!url) return null;
  let decoded = url;
  try {
    decoded = decodeURIComponent(url.replace(/\+/g, " "));
  } catch {
    // keep the raw URL
  }

  // 1. The place's pin inside the data= blob: ...!3d-6.150536!4d106.9077903...
  const pins = [...decoded.matchAll(new RegExp(`!3d${NUM}!4d${NUM}`, "g"))];
  const lastPin = pins.at(-1);
  if (lastPin) {
    const c = valid(Number(lastPin[1]), Number(lastPin[2]));
    if (c) return c;
  }

  // 2. Query parameters that carry "lat,lng".
  try {
    const u = new URL(url);
    for (const key of ["q", "query", "ll", "destination", "daddr", "center", "sll"]) {
      const v = u.searchParams.get(key);
      const c = v ? pair(v) : null;
      if (c) return c;
    }
  } catch {
    // not a parseable URL; fall through to the path patterns
  }

  // 3. Coordinates as a path segment: /place/-6.15,106.90 or /search/-6.15,+106.90
  const seg = decoded.match(new RegExp(`/(?:place|search|dir/[^@]*?)/${NUM}\\s*,\\s*${NUM}`));
  if (seg) {
    const c = valid(Number(seg[1]), Number(seg[2]));
    if (c) return c;
  }

  // 4. The map view centre: /@-6.150536,106.9077903,17z
  const at = decoded.match(new RegExp(`@${NUM},${NUM}`));
  if (at) {
    const c = valid(Number(at[1]), Number(at[2]));
    if (c) return c;
  }

  return null;
}
