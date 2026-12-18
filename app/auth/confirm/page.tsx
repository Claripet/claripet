"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { safeRedirectPath } from "@/lib/safeRedirect";

export const dynamic = "force-static";

/**
 * Where the links in our emails land (lib/supabase/emailLinks.ts).
 *
 * Supabase has already checked the link and put the session, or the reason it
 * failed, behind the # of the address. This page signs the customer in with it
 * and sends them on.
 */
export default function ConfirmLinkPage() {
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const result = new URLSearchParams(window.location.hash.slice(1));
    const next = safeRedirectPath(new URLSearchParams(window.location.search).get("next"));
    // The address now holds a working login: take it out of the history.
    window.history.replaceState(null, "", window.location.pathname);

    const fail = (code: string) => {
      const url =
        next === "/reset-password"
          ? "/forgot-password?error=reset_link_expired"
          : `/login?error=${encodeURIComponent(code)}`;
      window.location.replace(url);
    };

    const access_token = result.get("access_token");
    const refresh_token = result.get("refresh_token");
    if (!access_token || !refresh_token) {
      fail(result.get("error_code") ?? "otp_expired");
      return;
    }

    createClient()
      .auth.setSession({ access_token, refresh_token })
      .then(({ error }) => {
        if (error) fail(error.code ?? "link_failed");
        // Full load, so the next page is rendered with the new session cookie.
        else window.location.replace(next);
      })
      .catch(() => fail("link_failed"));
  }, []);

  return (
    <main style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
      <p className="muted" role="status">Sebentar, tautan Anda sedang diproses…</p>
    </main>
  );
}
