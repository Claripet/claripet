/**
 * Keeps customer-triggered Biteship lookups inside a budget, because each
 * one is paid from the store's balance (rates Rp5, area search Rp2).
 *
 * - Answers are cached and shared: the same question asked again costs
 *   nothing.
 * - Each customer has a daily allowance of paid lookups.
 * - The whole site has a daily and a monthly Rupiah budget; past it, lookups
 *   pause instead of draining the balance (supabase/migrations/025).
 *
 * Budgets can be changed without a code change through the
 * BITESHIP_BUDGET_DAILY / BITESHIP_BUDGET_MONTHLY vars (Rupiah).
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { safeLog } from "@/lib/helpers/safeLog";

export type LookupKind = "rates" | "areas";

/** What Biteship charges per call, in Rupiah. */
export const LOOKUP_COST: Record<LookupKind, number> = { rates: 5, areas: 2 };

/** Paid lookups one customer may make per day (cached answers don't count). */
export const USER_DAILY_CALLS: Record<LookupKind, number> = { rates: 20, areas: 60 };

const DEFAULT_SITE_DAILY_RUPIAH = 1_000;
const DEFAULT_SITE_MONTHLY_RUPIAH = 10_000;

export type SpendResult = "ok" | "user_daily" | "site_daily" | "site_monthly";

function rupiahVar(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function siteBudget() {
  return {
    daily: rupiahVar("BITESHIP_BUDGET_DAILY", DEFAULT_SITE_DAILY_RUPIAH),
    monthly: rupiahVar("BITESHIP_BUDGET_MONTHLY", DEFAULT_SITE_MONTHLY_RUPIAH),
  };
}

/**
 * Records one paid lookup if every limit allows it. Fails closed: if the
 * budget cannot be checked, the lookup is refused rather than paid blind.
 */
export async function spendLookup(userId: string, kind: LookupKind): Promise<SpendResult> {
  const budget = siteBudget();
  try {
    const { data, error } = await createAdminClient().rpc("biteship_spend", {
      p_user: userId,
      p_kind: kind,
      p_cost: LOOKUP_COST[kind],
      p_user_daily_calls: USER_DAILY_CALLS[kind],
      p_site_daily_rupiah: budget.daily,
      p_site_monthly_rupiah: budget.monthly,
    });
    if (error) throw error;
    if (data === "ok" || data === "user_daily" || data === "site_daily" || data === "site_monthly") {
      if (data === "site_daily" || data === "site_monthly") {
        safeLog.error(`Biteship lookup budget reached (${data})`, { kind, budget });
      }
      return data;
    }
    throw new Error(`unexpected biteship_spend result: ${String(data)}`);
  } catch (err) {
    safeLog.error("Biteship budget check failed", err);
    return "site_daily";
  }
}

/** Customer-facing message for a refused lookup. */
export function budgetMessage(result: Exclude<SpendResult, "ok">, kind: LookupKind): string {
  if (result === "user_daily") {
    return kind === "rates"
      ? "Batas cek ongkir hari ini untuk akunmu sudah tercapai. Coba lagi besok, atau hubungi kami via WhatsApp."
      : "Batas pencarian kecamatan hari ini untuk akunmu sudah tercapai. Coba lagi besok, atau hubungi kami via WhatsApp.";
  }
  return kind === "rates"
    ? "Ongkir sedang tidak bisa dihitung otomatis. Hubungi kami via WhatsApp untuk menyelesaikan pesanan."
    : "Pencarian kecamatan sedang tidak tersedia. Hubungi kami via WhatsApp untuk menyelesaikan pesanan.";
}

/** A cached answer, or null (a cache problem is only a miss). */
export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const { data, error } = await createAdminClient()
      .from("biteship_cache")
      .select("payload")
      .eq("key", key)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (error) throw error;
    return (data?.payload as T | undefined) ?? null;
  } catch (err) {
    safeLog.error("Biteship cache read failed", err);
    return null;
  }
}

export async function cachePut(key: string, payload: unknown, ttlSeconds: number): Promise<void> {
  try {
    const { error } = await createAdminClient()
      .from("biteship_cache")
      .upsert({ key, payload, expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString() });
    if (error) throw error;
  } catch (err) {
    safeLog.error("Biteship cache write failed", err);
  }
}

/** Cache key for a rate quote: same area, pin (~1 m) and parcel → same answer. */
export function ratesCacheKey(input: {
  areaId: string;
  coordinate: { latitude: number; longitude: number } | null;
  weightGrams: number;
  subtotal: number;
}): string {
  const pin = input.coordinate
    ? `${input.coordinate.latitude.toFixed(5)},${input.coordinate.longitude.toFixed(5)}`
    : "-";
  return `rates:${input.areaId}:${pin}:${Math.round(input.weightGrams)}:${Math.round(input.subtotal)}`;
}

/** Cache key for an area search; case and spacing don't change the answer. */
export function areasCacheKey(q: string): string {
  return `areas:${q.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

export const RATES_CACHE_SECONDS = 30 * 60;
export const AREAS_CACHE_SECONDS = 7 * 24 * 60 * 60;
