"use client";

import { useCallback, useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
    __turnstileScriptLoading?: Promise<void>;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

/** For a form that is submitted before the check has finished. */
export const BOT_CHECK_PENDING = "Pemeriksaan keamanan belum selesai. Tunggu beberapa detik, lalu coba lagi.";

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (window.__turnstileScriptLoading) return window.__turnstileScriptLoading;

  window.__turnstileScriptLoading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Turnstile script"));
    document.head.appendChild(script);
  });

  return window.__turnstileScriptLoading;
}

/**
 * Cloudflare Turnstile bot-check widget. Renders nothing when
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY isn't configured, so local dev and any
 * deploy that hasn't provisioned a Turnstile site keep working — the
 * matching server-side verifyTurnstile() (lib/helpers/turnstile.ts) skips
 * enforcement the same way when its secret key is unset.
 */
function Turnstile({ onToken, round }: { onToken: (token: string) => void; round: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!SITE_KEY || !containerRef.current) return;
    let cancelled = false;

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        widgetId.current = window.turnstile.render(containerRef.current, {
          sitekey: SITE_KEY,
          callback: (token) => {
            setFailed(false);
            onToken(token);
          },
          "expired-callback": () => onToken(""),
          "error-callback": () => setFailed(true),
        });
      })
      .catch(() => setFailed(true));

    return () => {
      cancelled = true;
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = undefined;
    };
  }, [onToken]);

  useEffect(() => {
    if (round > 0 && widgetId.current) window.turnstile?.reset(widgetId.current);
  }, [round]);

  if (!SITE_KEY) return null;

  return (
    <div style={{ margin: "12px 0" }}>
      <div ref={containerRef} />
      {failed && (
        <p className="muted" style={{ fontSize: 13 }}>
          Verifikasi keamanan gagal dimuat. Coba muat ulang halaman.
        </p>
      )}
    </div>
  );
}

/**
 * The bot check for one form: render `widget`, send `token` along, and call
 * `renew()` after every submit. Cloudflare accepts each token once, so without
 * a new one a customer who mistyped their password was refused on every retry.
 */
export function useTurnstile() {
  const [token, setToken] = useState("");
  const [round, setRound] = useState(0);
  const renew = useCallback(() => {
    setToken("");
    setRound((n) => n + 1);
  }, []);

  return {
    token,
    ready: !SITE_KEY || token !== "",
    renew,
    widget: <Turnstile onToken={setToken} round={round} />,
  };
}
