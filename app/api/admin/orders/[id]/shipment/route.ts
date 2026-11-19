import { z } from "zod";
import { requireAdmin } from "@/lib/helpers/auth";
import { ok, error } from "@/lib/helpers/response";
import { withErrorHandling } from "@/lib/helpers/handler";
import { safeLog } from "@/lib/helpers/safeLog";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  BiteshipError,
  PLAN_REQUIRED_CODE,
  getShippingLabelUrl,
  isBiteshipConfigured,
  isBiteshipTestMode,
} from "@/lib/biteship";
import { createShipmentForOrder, syncOrderFromBiteship, ShipmentError } from "@/lib/biteshipOrders";

export const dynamic = "force-dynamic";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    mode: z.enum(["now", "scheduled", "drop_off"]),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pilih tanggal jemput").optional(),
    time: z.string().regex(/^\d{2}:\d{2}$/, "Pilih jam jemput").optional(),
  }),
  z.object({ action: z.literal("sync") }),
  z.object({ action: z.literal("label") }),
]);

function toResponse(err: unknown) {
  if (err instanceof ShipmentError) return error(err.message, err.status);
  if (err instanceof BiteshipError) {
    safeLog.error("Biteship request failed", err);
    if (err.code === PLAN_REQUIRED_CODE) {
      return error("Fitur ini butuh paket Biteship yang lebih tinggi. Unduh labelnya dari dashboard Biteship.", 402);
    }
    return error(`Biteship: ${err.message}`, 502);
  }
  throw err;
}

// GET /api/admin/orders/[id]/shipment — is Biteship set up, and in which mode
export const GET = withErrorHandling(async () => {
  await requireAdmin();
  return ok({ configured: isBiteshipConfigured(), testMode: isBiteshipTestMode() });
});

// POST /api/admin/orders/[id]/shipment — { action: "create" | "sync" | "label" }
export const POST = withErrorHandling(
  async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    await requireAdmin();
    if (!isBiteshipConfigured()) {
      return error("Biteship belum dikonfigurasi (BITESHIP_API_KEY kosong).", 503);
    }
    const input = actionSchema.parse(await req.json());

    try {
      if (input.action === "create") {
        if (input.mode === "scheduled") {
          if (!input.date || !input.time) return error("Pilih tanggal dan jam jemput.", 400);
          return ok(await createShipmentForOrder(id, { mode: "scheduled", date: input.date, time: input.time }));
        }
        return ok(await createShipmentForOrder(id, { mode: input.mode }));
      }

      if (input.action === "sync") {
        return ok(await syncOrderFromBiteship(id));
      }

      const { data: order } = await createAdminClient()
        .from("orders")
        .select("biteship_order_id")
        .eq("id", id)
        .maybeSingle();
      if (!order?.biteship_order_id) {
        return error("Label tersedia setelah pengiriman dibuat di Biteship.", 409);
      }
      return ok({ url: await getShippingLabelUrl(order.biteship_order_id) });
    } catch (err) {
      return toResponse(err);
    }
  },
);
