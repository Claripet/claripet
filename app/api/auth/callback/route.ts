import { createClient } from "@/lib/supabase/server";
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { safeRedirectPath } from "@/lib/safeRedirect";

/**
 * Google sign-in callback. Links in our emails land on /auth/confirm instead.
 *
 * Supabase redirects here with either:
 *   ?code=...                 — PKCE flow (Google sign-in)
 *   ?token_hash=...&type=...  — an email template that links here directly
 *   ?error=...                — the provider or Supabase rejected the attempt
 */

/**
 * The public base URL to redirect back to.
 *
 * Behind a proxy (Vercel, nginx) `request.url` carries the internal host, which
 * would bounce the user to an unreachable address, so the forwarded host wins.
 */
function resolveBaseUrl(request: NextRequest, requestOrigin: string): string {
  if (process.env.NODE_ENV === "development") return requestOrigin;
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost) {
    const proto = request.headers.get("x-forwarded-proto") ?? "https";
    return `${proto}://${forwardedHost}`;
  }
  return process.env.NEXT_PUBLIC_SITE_URL ?? requestOrigin;
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const base = resolveBaseUrl(request, origin);

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const providerError = searchParams.get("error_code") ?? searchParams.get("error");
  const next = safeRedirectPath(searchParams.get("next"));

  // Only a code goes into the URL; the pages turn it into text
  // (lib/authMessages.ts). The detail is for the logs.
  const failure = (reason: string | undefined, detail?: string | null) => {
    console.warn("[auth callback] sign-in failed", JSON.stringify({ reason, detail }).slice(0, 300));
    return NextResponse.redirect(
      next === "/reset-password"
        ? `${base}/forgot-password?error=reset_link_expired`
        : `${base}/login?error=${encodeURIComponent(reason ?? "link_failed")}`,
    );
  };

  if (providerError) return failure(providerError, searchParams.get("error_description"));
  if (!code && !tokenHash) return failure("no_code");

  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return failure(error.code, error.message);
    return NextResponse.redirect(`${base}${next}`);
  }

  const { error } = await supabase.auth.verifyOtp({
    type: type ?? "email",
    token_hash: tokenHash!,
  });
  if (error) return failure(error.code, error.message);
  return NextResponse.redirect(`${base}${next}`);
}
