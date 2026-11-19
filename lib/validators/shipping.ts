import { z } from "zod";

// Biteship area IDs look like "IDNP6IDNC148IDND843IDZ12250".
export const areaIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Z0-9]{6,64}$/, "Pilih kecamatan dari daftar");

// Only the destination comes from the browser. Subtotal (free-shipping
// threshold) and parcel weight are computed server-side from the signed-in
// user's cart in app/api/shipping/quote, so the quote shown at checkout is the
// same one the order is billed at. Extra keys are stripped by zod.
// Indonesia's bounding box, loosely. Rejects swapped or garbage coordinates.
export const latitudeSchema = z.number().min(-11.5).max(6.5);
export const longitudeSchema = z.number().min(94).max(141.5);

export const shippingQuoteSchema = z.object({
  area_id: areaIdSchema,
  // The customer's pinned location. Optional: without it only regular
  // couriers are quoted; with it, instant couriers are added when near.
  latitude: latitudeSchema.optional(),
  longitude: longitudeSchema.optional(),
});

export const areaSearchSchema = z.object({
  q: z.string().trim().min(3, "Ketik minimal 3 huruf").max(60),
});

export type ShippingQuoteInput = z.infer<typeof shippingQuoteSchema>;
