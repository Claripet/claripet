"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { ConfirmModal, type ConfirmTone } from "@/components/ui/ConfirmModal";
import { useCart } from "@/context/CartContext";
import { formatPrice } from "@/lib/format";
import { ADMIN_TRANSITIONS, STATUS_LABELS_ID, TRACKING_EDITABLE, courierName } from "@/lib/orderStatus";
import type { OrderStatus } from "@/lib/validators/order";
import { PROBLEM_STATUSES, biteshipStatusLabel } from "@/lib/biteshipStatus";

type ShipMode = "now" | "scheduled" | "drop_off";

/** Tomorrow in WIB as YYYY-MM-DD — the default scheduled pickup date. */
function tomorrowWib() {
  const d = new Date(Date.now() + 7 * 3600 * 1000 + 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

/** The happy path, in order. Cancelled sits outside it. */
const FLOW: OrderStatus[] = ["pending", "paid", "processing", "shipped", "delivered"];

const STEP_ICON: Record<OrderStatus, string> = {
  pending: "clock",
  paid: "wallet",
  processing: "package",
  shipped: "truck",
  delivered: "package-check",
  cancelled: "x-circle",
};

type StatusAction = {
  title: string;
  hint: string;
  dialogTitle: string;
  dialogMessage: string;
  confirmText: string;
  tone: ConfirmTone;
};

const ACTIONS: Partial<Record<OrderStatus, StatusAction>> = {
  paid: {
    title: "Tandai Dibayar",
    hint: "Dana sudah masuk",
    dialogTitle: "Tandai pesanan sebagai dibayar?",
    dialogMessage: "Lakukan ini hanya jika uangnya benar-benar sudah masuk.",
    confirmText: "Ya, sudah dibayar",
    tone: "warning",
  },
  processing: {
    title: "Mulai Proses",
    hint: "Pesanan sedang dikemas",
    dialogTitle: "Proses pesanan ini?",
    dialogMessage: "Status berubah menjadi Diproses, dan pelanggan akan melihat bahwa pesanannya sedang dikemas.",
    confirmText: "Ya, proses sekarang",
    tone: "default",
  },
  shipped: {
    title: "Tandai Dikirim",
    hint: "Paket sudah diserahkan ke kurir",
    dialogTitle: "Kirim pesanan ini?",
    dialogMessage: "Pelanggan akan melihat nomor resi di bawah ini dan bisa melacak paketnya.",
    confirmText: "Ya, sudah dikirim",
    tone: "default",
  },
  delivered: {
    title: "Tandai Terkirim",
    hint: "Paket sudah sampai ke pelanggan",
    dialogTitle: "Tandai pesanan sebagai terkirim?",
    dialogMessage: "Pesanan akan ditutup dan statusnya tidak bisa diubah lagi.",
    confirmText: "Ya, sudah sampai",
    tone: "success",
  },
  cancelled: {
    title: "Batalkan Pesanan",
    hint: "",
    dialogTitle: "Batalkan pesanan ini?",
    dialogMessage: "Stok akan dikembalikan dan pesanan tidak bisa diaktifkan lagi.",
    confirmText: "Ya, batalkan pesanan",
    tone: "danger",
  },
};

export default function AdminOrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [resi, setResi] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendingStatus, setPendingStatus] = useState<OrderStatus | null>(null);
  const { showToastMsg } = useCart();
  const [shipConfig, setShipConfig] = useState<{ configured: boolean; testMode: boolean } | null>(null);
  const [shipDialog, setShipDialog] = useState(false);
  const [shipMode, setShipMode] = useState<ShipMode>("now");
  const [shipDate, setShipDate] = useState(tomorrowWib);
  const [shipTime, setShipTime] = useState("10:00");
  const [shipBusy, setShipBusy] = useState<"sync" | "label" | null>(null);

  const fetchOrder = useCallback(() => {
    return fetch(`/api/admin/orders/${id}`)
      .then((r) => r.json())
      .then((json) => {
        if (json.success) {
          setOrder(json.data);
          setResi(json.data.tracking_number ?? "");
        }
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    void fetchOrder();
  }, [fetchOrder]);

  useEffect(() => {
    fetch(`/api/admin/orders/${id}/shipment`)
      .then((r) => r.json())
      .then((json) => json.success && setShipConfig(json.data))
      .catch(() => setShipConfig(null));
  }, [id]);

  /** POST an action to the shipment route; returns the response data or null. */
  const shipmentAction = async (body: Record<string, unknown>) => {
    try {
      const res = await fetch(`/api/admin/orders/${id}/shipment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!json?.success) {
        const msg = json?.error ?? "Permintaan ke Biteship gagal.";
        setError(msg);
        showToastMsg(msg, "error");
        return null;
      }
      setError(null);
      return json.data;
    } catch {
      const msg = "Koneksi terputus. Periksa internet lalu coba lagi.";
      setError(msg);
      showToastMsg(msg, "error");
      return null;
    }
  };

  const createShipment = async () => {
    const data = await shipmentAction({
      action: "create",
      mode: shipMode,
      ...(shipMode === "scheduled" ? { date: shipDate, time: shipTime } : {}),
    });
    setShipDialog(false);
    if (data) {
      showToastMsg(data.tracking_number ? `Pengiriman dibuat. Resi: ${data.tracking_number}` : "Pengiriman dibuat di Biteship.");
    }
    await fetchOrder();
  };

  const syncShipment = async () => {
    setShipBusy("sync");
    const data = await shipmentAction({ action: "sync" });
    if (data) showToastMsg("Status pengiriman diperbarui.");
    setShipBusy(null);
    await fetchOrder();
  };

  const openLabel = async () => {
    // Open the tab inside the click so popup blockers allow it, then point it
    // at the PDF once Biteship returns the URL.
    const tab = window.open("", "_blank");
    setShipBusy("label");
    const data = await shipmentAction({ action: "label" });
    setShipBusy(null);
    if (data?.url && tab) tab.location.href = data.url;
    else tab?.close();
  };

  const patch = async (body: Record<string, unknown>, success: string) => {
    setUpdating(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (json?.success) {
        showToastMsg(success);
      } else {
        const msg = json?.error ?? "Gagal menyimpan perubahan.";
        setError(msg);
        showToastMsg(msg, "error");
      }
    } catch {
      const msg = "Koneksi terputus. Periksa internet lalu coba lagi.";
      setError(msg);
      showToastMsg(msg, "error");
    } finally {
      setUpdating(false);
      await fetchOrder();
    }
  };

  const confirmStatusChange = async () => {
    if (!pendingStatus) return;
    const body: Record<string, unknown> = { status: pendingStatus };
    if (pendingStatus === "shipped" && resi.trim() && resi.trim() !== order.tracking_number) {
      body.tracking_number = resi.trim();
    }
    try {
      await patch(body, `Status diubah ke ${STATUS_LABELS_ID[pendingStatus]}.`);
    } finally {
      setPendingStatus(null);
    }
  };

  const saveResi = async () => {
    if (!resi.trim()) return;
    await patch({ tracking_number: resi.trim() }, "Nomor resi disimpan.");
  };

  if (loading) return <p className="muted">Loading...</p>;
  if (!order) return <p className="muted">Order not found</p>;

  const status = order.status as OrderStatus;
  const nextStatuses = ADMIN_TRANSITIONS[status] ?? [];
  const resiEditable = TRACKING_EDITABLE.includes(status);
  const addr = order.shipping_address ?? {};
  const forwardActions = nextStatuses.filter((s) => s !== "cancelled");
  const canCancel = nextStatuses.includes("cancelled");
  const hasResi = Boolean(resi.trim() || order.tracking_number);
  const currentIndex = FLOW.indexOf(status);
  const pendingAction = pendingStatus ? ACTIONS[pendingStatus] : null;
  const hasShipment = Boolean(order.biteship_order_id);
  const canCreateShipment = !hasShipment && (status === "paid" || status === "processing");
  const showShipmentPanel = hasShipment || canCreateShipment;
  const shipmentProblem = PROBLEM_STATUSES.has(String(order.biteship_status ?? "").toLowerCase());
  // Grab is dispatched to coordinates right away: no schedule, no drop-off.
  const instantCourier = order.courier_code === "grab";

  return (
    <div>
      <Link
        href="/admin/orders"
        style={{ display: "inline-flex", alignItems: "center", gap: 6, marginBottom: 16, color: "var(--navy)", fontWeight: 500 }}
      >
        <Icon name="arrow-left" size={18} /> Back to Orders
      </Link>

      <div className="card" style={{ padding: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", marginBottom: 24 }}>
          <div>
            <h1 className="h2" style={{ marginBottom: 6 }}>Order #{order.id.slice(0, 8).toUpperCase()}</h1>
            <div style={{ fontSize: 14, color: "var(--text-soft)" }}>
              {new Date(order.created_at).toLocaleString("id-ID")}
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <Link
              href={`/admin/orders/print?ids=${order.id}`}
              target="_blank"
              className="btn btn-ghost btn-sm"
            >
              <Icon name="printer" size={16} /> Cetak Label
            </Link>
            <span className={`badge badge-${order.status}`} style={{ fontSize: 14, padding: "6px 14px" }}>
              {STATUS_LABELS_ID[status] ?? order.status}
            </span>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 24, marginBottom: 24 }}>
          <div>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Customer</h4>
            <div style={{ color: "var(--text)" }}>{order.profile?.full_name ?? "—"}</div>
          </div>
          <div>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Shipping Address</h4>
            <div style={{ color: "var(--text-soft)", fontSize: 14, lineHeight: 1.6 }}>
              <div style={{ color: "var(--navy)", fontWeight: 500 }}>{addr.full_name}</div>
              <div>{addr.phone}</div>
              <div>{addr.street}</div>
              <div>{addr.city}, {addr.province} {addr.postal_code}</div>
              {addr.area_name && <div>Area: {addr.area_name}</div>}
            </div>
          </div>
          <div>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Courier</h4>
            <div style={{ color: "var(--text-soft)", fontSize: 14, lineHeight: 1.6 }}>
              <div style={{ color: "var(--navy)", fontWeight: 600 }}>
                {courierName(order.courier_code)} {order.courier_service ?? ""}
              </div>
              {order.shipping_weight_grams ? <div>Berat: {(order.shipping_weight_grams / 1000).toFixed(2)} kg</div> : null}
              {order.shipping_etd ? <div>Estimasi: {order.shipping_etd}</div> : null}
              {order.payment_ref ? <div>Midtrans ref: {order.payment_ref}</div> : null}
            </div>
          </div>
        </div>

        {order.notes && (
          <div style={{ border: "1px solid var(--line)", borderRadius: "var(--r-md)", padding: 14, marginBottom: 24 }}>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Catatan pelanggan</h4>
            <div style={{ color: "var(--text)", fontSize: 14, whiteSpace: "pre-wrap" }}>{order.notes}</div>
          </div>
        )}

        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 20, marginBottom: 20 }}>
          <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Items</h4>
          {order.items.map((item: any) => (
            <div
              key={item.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "10px 0",
                borderBottom: "1px solid var(--line-soft)",
              }}
            >
              <div>
                <div style={{ fontWeight: 500, color: "var(--navy)" }}>{item.product_name}</div>
                <div style={{ fontSize: 13, color: "var(--text-soft)" }}>{item.size_label} x {item.qty}</div>
              </div>
              <div style={{ fontWeight: 600, color: "var(--navy)" }}>
                {formatPrice(item.unit_price * item.qty)}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 32, marginBottom: 24, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 13, color: "var(--text-soft)" }}>Subtotal</div>
            <div style={{ fontWeight: 600 }}>{formatPrice(order.subtotal)}</div>
          </div>
          <div>
            <div style={{ fontSize: 13, color: "var(--text-soft)" }}>Shipping</div>
            <div style={{ fontWeight: 600 }}>{order.shipping_fee === 0 ? "Free" : formatPrice(order.shipping_fee)}</div>
          </div>
          <div>
            <div style={{ fontSize: 13, color: "var(--text-soft)" }}>Total</div>
            <div style={{ fontWeight: 700, fontSize: 18, color: "var(--navy)" }}>
              {formatPrice(order.total)}
            </div>
          </div>
        </div>

        {showShipmentPanel && (
          <div style={{ borderTop: "1px solid var(--line)", paddingTop: 20, marginBottom: 20 }}>
            <div className="shp-panel">
              <div className="shp-panel-head">
                <div className="shp-panel-title">
                  <span className="os-action-icon"><Icon name="truck" size={18} /></span>
                  Pengiriman Biteship
                </div>
                {shipConfig?.testMode && <span className="shp-chip warn">Mode Testing</span>}
              </div>

              {hasShipment ? (
                <>
                  <dl className="shp-grid" style={{ margin: 0 }}>
                    <div className="shp-field">
                      <dt>Status kurir</dt>
                      <dd>
                        <span className={`shp-chip${shipmentProblem ? " warn" : ""}`}>
                          {biteshipStatusLabel(order.biteship_status)}
                        </span>
                      </dd>
                    </div>
                    <div className="shp-field">
                      <dt>Nomor resi</dt>
                      <dd className={order.tracking_number ? "" : "waiting"}>
                        {order.tracking_number ?? "Menunggu resi dari kurir"}
                      </dd>
                    </div>
                    <div className="shp-field">
                      <dt>ID Biteship</dt>
                      <dd>{order.biteship_order_id}</dd>
                    </div>
                    <div className="shp-field">
                      <dt>Terakhir diperbarui</dt>
                      <dd>{order.biteship_synced_at ? new Date(order.biteship_synced_at).toLocaleString("id-ID") : "-"}</dd>
                    </div>
                  </dl>
                  {shipmentProblem && (
                    <div className="cm-note cm-note-danger">
                      <Icon name="alert-triangle" size={16} />
                      <span>Ada masalah di pengiriman ini. Cek detailnya di dashboard Biteship.</span>
                    </div>
                  )}
                  <div className="shp-actions">
                    <button className="btn btn-ghost btn-sm" onClick={syncShipment} disabled={shipBusy !== null}>
                      <Icon name={shipBusy === "sync" ? "loader" : "clock"} size={16} className={shipBusy === "sync" ? "cm-spin" : undefined} />
                      Sinkronkan status
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={openLabel} disabled={shipBusy !== null}>
                      <Icon name={shipBusy === "label" ? "loader" : "printer"} size={16} className={shipBusy === "label" ? "cm-spin" : undefined} />
                      Label Biteship
                    </button>
                  </div>
                </>
              ) : !shipConfig?.configured ? (
                <p>
                  Biteship belum dikonfigurasi di server (BITESHIP_API_KEY kosong). Sampai itu diisi, kirim manual lalu isi
                  nomor resi di bawah.
                </p>
              ) : !addr.area_id ? (
                <p>
                  Pesanan ini dibuat sebelum ada pilihan kecamatan, jadi tidak bisa dikirim lewat Biteship. Kirim manual lalu
                  isi nomor resi di bawah.
                </p>
              ) : (
                <>
                  <p>
                    Buat pengiriman {courierName(order.courier_code)} {(order.courier_service ?? "").toUpperCase()} di
                    Biteship. Nomor resi langsung keluar dan otomatis tersimpan di pesanan ini.
                  </p>
                  <div className="shp-actions">
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        if (instantCourier) setShipMode("now");
                        setShipDialog(true);
                      }}
                      disabled={updating}
                    >
                      <Icon name="truck" size={16} /> Buat Pengiriman
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {resiEditable && !hasShipment && (
          <div style={{ borderTop: "1px solid var(--line)", paddingTop: 20, marginBottom: 20 }}>
            <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Nomor Resi</h4>
            <p style={{ fontSize: 13, color: "var(--text-soft)", margin: "0 0 10px" }}>
              Untuk pengiriman manual: isi setelah paket diserahkan ke {courierName(order.courier_code)}. Wajib diisi sebelum
              status diubah ke Dikirim.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type="text"
                value={resi}
                onChange={(e) => setResi(e.target.value)}
                placeholder="Contoh: JP1234567890"
                maxLength={40}
                style={{
                  padding: "9px 12px",
                  border: "1.5px solid var(--line)",
                  borderRadius: "var(--r-md)",
                  fontFamily: "inherit",
                  fontSize: 14,
                  minWidth: 240,
                }}
              />
              <button
                className="btn btn-ghost btn-sm"
                onClick={saveResi}
                disabled={updating || !resi.trim() || resi.trim() === order.tracking_number}
              >
                Simpan Resi
              </button>
            </div>
          </div>
        )}

        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 20 }}>
          <h4 style={{ fontSize: 14, fontWeight: 600, marginBottom: 16 }}>Status Pesanan</h4>

          {status === "cancelled" ? (
            <div className="os-cancelled">
              <Icon name="x-circle" size={20} /> Pesanan ini sudah dibatalkan dan statusnya tidak bisa diubah lagi.
            </div>
          ) : (
            <ol className="os-track" aria-label="Progres pesanan">
              {FLOW.map((s, i) => {
                const state = i < currentIndex ? "done" : i === currentIndex ? "done current" : "";
                return (
                  <li key={s} className={`os-step ${state}`} aria-current={i === currentIndex ? "step" : undefined}>
                    <span className="os-dot">
                      <Icon name={i < currentIndex ? "check" : STEP_ICON[s]} size={18} />
                    </span>
                    {STATUS_LABELS_ID[s]}
                  </li>
                );
              })}
            </ol>
          )}

          {status === "delivered" && (
            <p style={{ fontSize: 14, color: "var(--text-soft)", margin: 0 }}>
              Pesanan sudah selesai; statusnya tidak bisa diubah lagi.
            </p>
          )}

          {forwardActions.length > 0 && (
            <div className="os-actions">
              {forwardActions.map((s) => {
                const action = ACTIONS[s]!;
                const needsResi = s === "shipped" && !hasResi;
                return (
                  <button
                    key={s}
                    type="button"
                    className={`os-action os-action-${s}`}
                    onClick={() => setPendingStatus(s)}
                    disabled={updating || needsResi}
                  >
                    <span className="os-action-icon">
                      <Icon name={STEP_ICON[s]} size={20} />
                    </span>
                    <span className="os-action-text">
                      <span className="os-action-title">{action.title}</span>
                      <span className={`os-action-hint${needsResi ? " warn" : ""}`}>
                        {needsResi ? "Isi nomor resi di atas dulu" : action.hint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {canCancel && (
            <button type="button" className="os-cancel" onClick={() => setPendingStatus("cancelled")} disabled={updating}>
              <Icon name="x-circle" size={16} /> Batalkan pesanan
            </button>
          )}

          {error && (
            <div className="os-error" role="alert">
              <Icon name="alert-circle" size={18} /> {error}
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        isOpen={pendingAction !== null}
        title={pendingAction?.dialogTitle ?? ""}
        message={pendingAction?.dialogMessage}
        confirmText={pendingAction?.confirmText}
        cancelText="Kembali"
        tone={pendingAction?.tone}
        icon={pendingStatus ? STEP_ICON[pendingStatus] : undefined}
        onConfirm={confirmStatusChange}
        onCancel={() => setPendingStatus(null)}
      >
        {pendingStatus === "shipped" && (
          <dl className="cm-summary" style={{ margin: 0 }}>
            <div><dt>Kurir</dt><dd>{courierName(order.courier_code)} {order.courier_service ?? ""}</dd></div>
            <div><dt>No. resi</dt><dd>{(resi.trim() || order.tracking_number || "").toUpperCase()}</dd></div>
          </dl>
        )}
        {pendingStatus === "cancelled" && hasShipment && (
          <div className="cm-note">
            <Icon name="truck" size={16} />
            <span>Pengiriman di Biteship juga akan dibatalkan, selama kurir belum menjemput paketnya.</span>
          </div>
        )}
        {pendingStatus === "cancelled" && status !== "pending" && (
          <div className="cm-note cm-note-danger">
            <Icon name="alert-triangle" size={16} />
            <span>
              Pelanggan sudah membayar. Dana <strong>tidak</strong> dikembalikan otomatis, jadi lakukan refund
              lewat dashboard Midtrans.
            </span>
          </div>
        )}
      </ConfirmModal>

      <ConfirmModal
        isOpen={shipDialog}
        title="Buat pengiriman di Biteship?"
        message={`Kurir ${courierName(order.courier_code)} ${(order.courier_service ?? "").toUpperCase()} ke ${addr.full_name ?? "pelanggan"}. Pastikan paket sudah siap.`}
        confirmText="Buat pengiriman"
        cancelText="Kembali"
        icon="truck"
        onConfirm={createShipment}
        onCancel={() => setShipDialog(false)}
      >
        <div className="shp-label">Cara serah terima</div>
        <div className="shp-schedules" role="radiogroup" aria-label="Cara serah terima">
          {([
            ["now", "Jemput sekarang", "Kurir datang secepatnya"],
            ["scheduled", "Jadwalkan jemput", "Pilih tanggal dan jam"],
            ["drop_off", "Antar ke agen", "Paket kamu bawa sendiri ke agen kurir"],
          ] as const).filter(([value]) => !instantCourier || value === "now").map(([value, title, hint]) => (
            <label key={value} className="shp-schedule">
              <input type="radio" name="ship-mode" checked={shipMode === value} onChange={() => setShipMode(value)} />
              {title}
              <small>{hint}</small>
            </label>
          ))}
        </div>
        {instantCourier && (
          <div className="cm-note">
            <Icon name="truck" size={16} />
            <span>Kurir instan langsung dicarikan begitu pengiriman dibuat. Pastikan paket sudah siap diambil.</span>
          </div>
        )}
        {shipMode === "scheduled" && !instantCourier && (
          <div className="shp-dims" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <label>
              Tanggal
              <input type="date" value={shipDate} onChange={(e) => setShipDate(e.target.value)} />
            </label>
            <label>
              Jam
              <input type="time" value={shipTime} onChange={(e) => setShipTime(e.target.value)} />
            </label>
          </div>
        )}
        {shipConfig?.testMode && (
          <div className="cm-note">
            <Icon name="alert-circle" size={16} />
            <span>Mode Testing: pengiriman hanya simulasi, kurir tidak akan datang.</span>
          </div>
        )}
      </ConfirmModal>
    </div>
  );
}
