const HERE = "https://here.invalid";

/**
 * The `redirect` / `next` value of a link, if it stays on this site; "/" if not.
 *
 * Resolved the way a browser does it. Looking only at the first characters let
 * "/<tab>/evil.com" through, because browsers drop the tab and read
 * "//evil.com".
 */
export function safeRedirectPath(value: string | null | undefined): string {
  if (!value?.startsWith("/")) return "/";
  try {
    return new URL(value, HERE).origin === HERE ? value : "/";
  } catch {
    return "/";
  }
}
