import { createEmailLinkClient } from "@/lib/supabase/emailLinks";
import { getClientIp } from "@/lib/helpers/clientIp";
import { forgotPasswordSchema } from "@/lib/validators/auth";
import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { rateLimit } from "@/lib/helpers/rateLimit";
import { verifyTurnstile } from "@/lib/helpers/turnstile";
import { logSecurityEvent } from "@/lib/helpers/securityLog";
import { safeLog } from "@/lib/helpers/safeLog";

/**
 * POST /api/auth/forgot-password
 *
 * Previously context/AuthContext.tsx called supabase.auth.resetPasswordForEmail
 * directly from the browser client, bypassing every app-level rate limit.
 * Routing it through this endpoint gives it the same IP-based limiting and
 * bot-check every other public auth route already has.
 */
export const POST = withErrorHandling(async (req: Request) => {
  const ip = getClientIp(req);
  if (ip !== "unknown" && !(await rateLimit(`forgot_pw_${ip}`, 3, 10 * 60 * 1000))) {
    return error("Terlalu banyak permintaan. Coba lagi dalam 10 menit.", 429);
  }

  const body = await req.json();
  const { email, turnstileToken } = forgotPasswordSchema.parse(body);

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    await logSecurityEvent("bot_check_failed", { route: "forgot-password", ip });
    return error("Pemeriksaan keamanan gagal. Silakan coba lagi.", 400);
  }

  const redirectTo = `${new URL(req.url).origin}/auth/confirm?next=%2Freset-password`;

  // A failure is logged but not shown: it would let a caller find out which
  // emails are registered. The page says "if an account exists..." either way.
  const { error: authError } = await createEmailLinkClient().auth.resetPasswordForEmail(email, { redirectTo });
  if (authError) safeLog.error("Password reset email not sent", authError);

  return ok({ message: "If an account exists, a reset link has been sent." });
});
