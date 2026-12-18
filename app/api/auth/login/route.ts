import { createClient } from "@/lib/supabase/server";
import { getClientIp } from "@/lib/helpers/clientIp";
import { loginSchema } from "@/lib/validators/auth";
import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { rateLimit, isRateLimited } from "@/lib/helpers/rateLimit";
import { verifyTurnstile } from "@/lib/helpers/turnstile";
import { logSecurityEvent } from "@/lib/helpers/securityLog";
import { authMessage } from "@/lib/authMessages";

// Account lockout: 5 failed attempts against one email locks it for 15
// minutes. Checked via isRateLimited() (read-only) before every attempt so a
// successful sign-in never itself counts as a "use" of the budget; only a
// failed attempt below calls rateLimit() to actually record one.
const LOCKOUT_LIMIT = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

export const POST = withErrorHandling(async (req: Request) => {
  // Rate Limit: 5 requests per minute per IP
  const ip = getClientIp(req);
  if (ip !== "unknown" && !(await rateLimit(`login_${ip}`, 5, 60 * 1000))) {
    return error("Terlalu banyak percobaan masuk. Coba lagi dalam 1 menit.", 429);
  }

  const body = await req.json();
  const { email, password, turnstileToken } = loginSchema.parse(body);
  const emailKey = `login_email_${email.trim().toLowerCase()}`;

  if (await isRateLimited(emailKey, LOCKOUT_LIMIT)) {
    await logSecurityEvent("account_lockout_blocked", { email, ip });
    return error("Terlalu banyak percobaan gagal untuk akun ini. Coba lagi dalam 15 menit, atau atur ulang kata sandi.", 429);
  }

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    await logSecurityEvent("bot_check_failed", { route: "login", ip });
    return error("Pemeriksaan keamanan gagal. Silakan coba lagi.", 400);
  }

  const supabase = await createClient();
  const { data, error: authError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (authError) {
    // Supabase being down or busy (5xx, 429) or an unconfirmed email is not a
    // wrong password, and must not lock the customer out.
    if (authError.status === 400 && authError.code !== "email_not_confirmed") {
      await rateLimit(emailKey, LOCKOUT_LIMIT, LOCKOUT_WINDOW_MS);
    }
    await logSecurityEvent("login_failed", { email, ip, code: authError.code });
    return error(authMessage(authError.code), 401);
  }

  return ok({
    user: data.user,
    session: data.session,
  });
});
