import { z } from "zod";

export const contactMessageSchema = z.object({
  name: z.string().min(1, "Isi nama Anda").max(100, "Nama terlalu panjang"),
  email: z.string().email("Alamat email tidak valid"),
  subject: z.string().min(1, "Pilih subjek").max(100),
  message: z.string().min(1, "Isi pesan Anda").max(2000, "Pesan maksimal 2.000 karakter"),
  turnstileToken: z.string().optional(),
});

export type ContactMessageInput = z.infer<typeof contactMessageSchema>;
