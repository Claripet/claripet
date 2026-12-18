import { createEmailLinkClient } from "@/lib/supabase/emailLinks";
import { getClientIp } from "@/lib/helpers/clientIp";
import { signupSchema } from "@/lib/validators/auth";
import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { verifyTurnstile } from "@/lib/helpers/turnstile";
import { logSecurityEvent } from "@/lib/helpers/securityLog";
import { authMessage } from "@/lib/authMessages";

export const POST = withErrorHandling(async (req: Request) => {
  // Rate Limit: 3 requests per minute
  const ip = getClientIp(req);
  if (ip !== "unknown" && !(await rateLimit(`signup_${ip}`, 3, 60 * 1000))) {
    return error("Terlalu banyak percobaan. Coba lagi dalam 1 menit.", 429);
  }

  const body = await req.json();
  const { email, password, full_name, turnstileToken } = signupSchema.parse(body);

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    await logSecurityEvent("bot_check_failed", { route: "signup", ip });
    return error("Pemeriksaan keamanan gagal. Silakan coba lagi.", 400);
  }

  const { error: authError } = await createEmailLinkClient().auth.signUp({
    email,
    password,
    options: {
      data: { full_name },
      // The page that finishes signing in. Without this Supabase sends the
      // customer to the home page, which cannot.
      emailRedirectTo: `${new URL(req.url).origin}/auth/confirm`,
    },
  });

  if (authError) {
    return error(authMessage(authError.code, "Pendaftaran gagal. Silakan coba lagi."), 400);
  }

  // Supabase's answer is left out: its user object differs for an email that
  // is already registered, which would let anyone look up who has an account.
  return ok({ sent: true }, 201);
});
