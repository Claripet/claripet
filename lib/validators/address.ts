import { z } from "zod";

export const addressSchema = z.object({
  label: z.string().min(1).max(50), // e.g., "Home", "Office"
  full_name: z.string().min(1).max(100),
  phone: z.string().regex(/^\+?[0-9 ()-]{8,20}$/, "Nomor telepon tidak valid"),
  street: z.string().min(1).max(300),
  city: z.string().min(1).max(100),
  province: z.string().min(1).max(100),
  postal_code: z.string().min(4, "Kode pos tidak valid (4-10 digit)").max(10, "Kode pos tidak valid (4-10 digit)"),
  // Biteship area (kecamatan + kode pos). Optional so addresses saved before
  // Biteship keep validating; checkout asks for it before quoting.
  area_name: z.string().trim().min(1).max(200).nullish(),
  area_id: z.string().trim().regex(/^[A-Z0-9]{6,64}$/).nullish(),
  is_default: z.boolean().default(false),
});

export const updateAddressSchema = addressSchema.partial();

export type AddressInput = z.infer<typeof addressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
