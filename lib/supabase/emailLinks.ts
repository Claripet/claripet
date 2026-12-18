import { createClient } from "@supabase/supabase-js";
import { SITE_URL } from "@/lib/site";

/**
 * Supabase client for the requests that send a customer a link by email
 * (confirm sign-up, reset password). The link lands on /auth/confirm.
 *
 * The cookie-bound client in server.ts uses PKCE, and those links only work in
 * the browser that asked for them and for five minutes. Customers sign up in
 * Instagram's browser and open the email in Gmail, or an hour later. With the
 * implicit flow the link works in any browser until it expires (one hour).
 */
export function createEmailLinkClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    { auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

/**
 * Where those links land, and go on to `next` from there.
 *
 * Always the shop's own address. Supabase also allows http://localhost:3000,
 * so a host wrongly taken from the request would be mailed out unnoticed.
 */
export function emailLinkTarget(next = "/"): string {
  return `${SITE_URL}/auth/confirm?next=${encodeURIComponent(next)}`;
}
