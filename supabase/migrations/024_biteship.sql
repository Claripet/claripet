-- ============================================================
-- 024 — Biteship shipping
--
-- Shipping moves from RajaOngkir (quote only, resi typed by hand) to
-- Biteship, which quotes per area (kecamatan + kode pos), books the courier
-- and returns the resi when the shipment is created.
--
-- 1. addresses: the Biteship area the customer picked. Nullable so addresses
--    saved before this keep working; checkout asks for the area before it
--    quotes.
-- 2. orders: the Biteship order this order ships under and its latest status.
--    Order shipping addresses are jsonb and simply gain area_name/area_id
--    keys — create_order_from_cart stores them unchanged.
-- ============================================================

alter table public.addresses
  add column if not exists area_name text,
  add column if not exists area_id text;

alter table public.orders
  add column if not exists biteship_order_id text,
  add column if not exists biteship_status text,
  add column if not exists biteship_synced_at timestamptz;

-- One Biteship shipment per order, and the webhook looks orders up by it.
create unique index if not exists orders_biteship_order_id_key
  on public.orders (biteship_order_id)
  where biteship_order_id is not null;

-- The webhook may identify a shipment by its waybill only.
create index if not exists orders_tracking_number_idx
  on public.orders (tracking_number)
  where tracking_number is not null;
