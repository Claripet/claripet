import { describe, expect, it } from "vitest";
import { errorText } from "@/lib/errorText";

const OFFLINE = "Tidak bisa terhubung. Cek koneksi Anda, lalu coba lagi.";

describe("errorText", () => {
  it("keeps our own Indonesian message", () => {
    expect(errorText(new Error("Keranjang kosong"), "Gagal")).toBe("Keranjang kosong");
  });

  it("replaces the browser's English for a lost connection or a cut-off answer", () => {
    expect(errorText(new TypeError("Failed to fetch"), "Gagal")).toBe(OFFLINE);
    expect(errorText(new SyntaxError("Unexpected token '<'"), "Gagal")).toBe(OFFLINE);
  });

  it("falls back when there is no message at all", () => {
    expect(errorText(new Error(""), "Gagal")).toBe("Gagal");
    expect(errorText(undefined, "Gagal")).toBe("Gagal");
  });
});
