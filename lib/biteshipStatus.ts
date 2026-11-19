/** Biteship order statuses — client-safe (no server imports). */

/** Statuses after which the courier has the parcel. */
export const IN_TRANSIT_STATUSES = new Set(["picked", "in_transit", "dropping_off", "on_hold"]);

/** Statuses in which a shipment can still be cancelled through the API. */
export const CANCELLABLE_STATUSES = new Set(["confirmed", "scheduled", "allocated", "picking_up"]);

/** Statuses the admin needs to act on. */
export const PROBLEM_STATUSES = new Set([
  "cancelled",
  "rejected",
  "courier_not_found",
  "returned",
  "return_in_transit",
  "disposed",
  "on_hold",
]);

export const BITESHIP_STATUS_LABELS: Record<string, string> = {
  confirmed: "Dikonfirmasi",
  scheduled: "Dijadwalkan",
  allocated: "Kurir ditugaskan",
  picking_up: "Kurir menuju lokasi jemput",
  picked: "Paket sudah dijemput",
  in_transit: "Dalam perjalanan",
  dropping_off: "Kurir mengantar ke penerima",
  delivered: "Terkirim",
  on_hold: "Ditahan",
  cancelled: "Dibatalkan",
  rejected: "Ditolak",
  courier_not_found: "Kurir tidak ditemukan",
  return_in_transit: "Dalam perjalanan retur",
  returned: "Dikembalikan ke pengirim",
  disposed: "Dimusnahkan",
};

export function biteshipStatusLabel(status: string | null | undefined): string {
  if (!status) return "-";
  return BITESHIP_STATUS_LABELS[status.toLowerCase()] ?? status;
}
