import { createAdminClient } from "@/lib/supabase/admin";
import { getClientIp } from "@/lib/helpers/clientIp";
import { contactMessageSchema } from "@/lib/validators/contact";
import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { stripDangerousMarkup } from "@/lib/helpers/sanitize";
import { verifyTurnstile } from "@/lib/helpers/turnstile";
import { logSecurityEvent } from "@/lib/helpers/securityLog";

export const POST = withErrorHandling(async (req: Request) => {
  // Rate Limit: 5 submissions per 10 minutes per IP — this endpoint is public/unauthenticated.
  const ip = getClientIp(req);
  if (ip !== "unknown" && !(await rateLimit(`contact_${ip}`, 5, 10 * 60 * 1000))) {
    return error("Terlalu banyak pesan terkirim. Coba lagi dalam 10 menit.", 429);
  }

  const body = await req.json();
  const { turnstileToken, ...input } = contactMessageSchema.parse(body);

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    await logSecurityEvent("bot_check_failed", { route: "contact", ip });
    return error("Pemeriksaan keamanan gagal. Silakan coba lagi.", 400);
  }

  input.name = stripDangerousMarkup(input.name);
  input.subject = stripDangerousMarkup(input.subject);
  input.message = stripDangerousMarkup(input.message);

  // Only the server may write to the inbox (027). While visitors could insert
  // directly, the limit and bot check above could be skipped with the public key.
  const { error: dbError } = await createAdminClient().from("contact_messages").insert(input);

  if (dbError) return error("Gagal mengirim pesan. Silakan coba lagi.", 500);
  return ok({ sent: true }, 201);
});
