/**
 * Shipping rates for customer requests.
 *
 * Every Biteship rate check is paid from the store's balance. Customer routes
 * (the ongkir button and order creation) must ask through here, never through
 * getShippingRates() directly: a cached answer first, then the lookup budget,
 * and only then the paid call.
 */

import {
  budgetMessage,
  cacheGet,
  cachePut,
  RATES_CACHE_SECONDS,
  ratesCacheKey,
  spendLookup,
  type SpendResult,
} from "@/lib/biteshipBudget";
import { getShippingRates, type ShippingRate } from "@/lib/shipping";

/** The budget refused a paid lookup. The message is meant for the customer. */
export class LookupRefusedError extends Error {
  readonly status: 429 | 503;

  constructor(reason: Exclude<SpendResult, "ok">) {
    super(budgetMessage(reason, "rates"));
    this.name = "LookupRefusedError";
    this.status = reason === "user_daily" ? 429 : 503;
  }
}

/**
 * The courier options for this customer's parcel. Asking again for the same
 * area, pin and cart is free, so ordering right after checking ongkir does
 * not pay twice.
 */
export async function getCustomerRates(
  userId: string,
  parcel: Parameters<typeof ratesCacheKey>[0],
): Promise<ShippingRate[]> {
  const key = ratesCacheKey(parcel);
  const cached = await cacheGet<ShippingRate[]>(key);
  if (cached) return cached;

  const spend = await spendLookup(userId, "rates");
  if (spend !== "ok") throw new LookupRefusedError(spend);

  const rates = await getShippingRates(parcel);
  await cachePut(key, rates, RATES_CACHE_SECONDS);
  return rates;
}
