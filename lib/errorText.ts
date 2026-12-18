/** A lost connection or a cut-off answer. Browsers report those in English. */
export function isConnectionError(err: unknown): boolean {
  return err instanceof TypeError || err instanceof SyntaxError;
}

/** What the customer reads when a request fails. Our own API already answers in Indonesian. */
export function errorText(err: unknown, fallback: string): string {
  if (isConnectionError(err)) return "Tidak bisa terhubung. Cek koneksi Anda, lalu coba lagi.";
  return err instanceof Error && err.message ? err.message : fallback;
}
