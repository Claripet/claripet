import { CheckoutView } from "@/components/checkout/CheckoutView";

// Rendered per request for the strict-CSP nonce (lib/csp.ts).
export const dynamic = "force-dynamic";

export default function CheckoutPage() {
  // Browser key for the delivery-pin map, read per request so it can be set
  // with `wrangler secret put GOOGLE_MAPS_API_KEY` (no rebuild). It is a
  // public key by design, locked to claripetcare.com in the Cloud console.
  // Without it the map falls back to OpenStreetMap.
  const googleMapsKey = process.env.GOOGLE_MAPS_API_KEY?.trim() || null;
  return <CheckoutView googleMapsKey={googleMapsKey} />;
}
