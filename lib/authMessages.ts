/**
 * What customers read when sign-in, sign-up or an email link fails.
 *
 * Supabase answers in English developer wording, so these are looked up by its
 * error code (https://supabase.com/docs/guides/auth/debugging/error-codes).
 * Only the code travels in the URL after a failed link: a message in the URL
 * would let anyone share a claripetcare.com link showing their own text.
 */
const MESSAGES = new Map<string, string>([
  ["invalid_credentials", "Email atau kata sandi salah."],
  [
    "email_not_confirmed",
    "Email Anda belum dikonfirmasi. Klik tautan di email dari kami, cek juga folder spam. Tidak ada? Daftar lagi dengan email yang sama untuk dikirimi tautan baru.",
  ],
  ["user_banned", "Akun ini dinonaktifkan. Silakan hubungi kami."],
  ["user_already_exists", "Email ini sudah terdaftar. Silakan masuk."],
  ["email_exists", "Email ini sudah terdaftar. Silakan masuk."],
  ["email_address_invalid", "Alamat email tidak valid."],
  ["signup_disabled", "Pendaftaran sedang ditutup. Silakan hubungi kami."],
  ["weak_password", "Kata sandi terlalu mudah ditebak. Pakai minimal 8 karakter dengan huruf dan angka."],
  ["same_password", "Kata sandi baru harus berbeda dari yang lama."],
  ["over_request_rate_limit", "Terlalu banyak percobaan. Coba lagi beberapa menit lagi."],
  [
    "over_email_send_rate_limit",
    "Email belum bisa dikirim sekarang. Coba lagi beberapa menit lagi, atau masuk dengan Google.",
  ],
  ["access_denied", "Proses masuk dibatalkan. Silakan coba lagi."],
  [
    "otp_expired",
    "Tautan sudah kedaluwarsa atau sudah pernah dipakai. Kalau email Anda sudah dikonfirmasi, langsung masuk saja.",
  ],
  // Ours: a password-reset link that can no longer be used.
  ["reset_link_expired", "Tautan reset sudah kedaluwarsa atau sudah pernah dipakai. Minta tautan baru di bawah ini."],
]);

const FALLBACK = "Proses masuk gagal. Silakan coba lagi.";

export function authMessage(code: string | null | undefined, fallback: string = FALLBACK): string {
  return (code && MESSAGES.get(code)) || fallback;
}
