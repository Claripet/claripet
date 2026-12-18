-- ============================================================
-- 027 — Contact inbox, photo uploads and deleted accounts
--
-- 1. Anyone could write to contact_messages directly with the public key,
--    skipping the form's bot check and its limit of 5 messages per 10
--    minutes. Only the server writes to it now.
-- 2. Deleting a customer's account deleted their orders too, paid ones
--    included. Orders now stay, without an owner. Everything else that belongs
--    to the account (addresses, cart, pets, wishlist) is still deleted.
-- 3. The product-images bucket took any file of any size from an admin
--    session. It now has the limits of /api/admin/uploads.
-- 4. sync_product_from_price() is a trigger function that could also be called
--    through the API. Nobody needs to.
--
-- Deploy order: run this AFTER the code. The contact form of the version
-- before it writes as the visitor and would stop working.
--
-- Safe to run again.
-- ============================================================

drop policy if exists "contact_messages_insert_anyone" on public.contact_messages;
revoke insert on public.contact_messages from anon, authenticated;

alter table public.orders alter column user_id drop not null;
alter table public.orders drop constraint if exists orders_user_id_fkey;
alter table public.orders
  add constraint orders_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

update storage.buckets
set file_size_limit = 5242880, -- 5 MB
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'product-images';

revoke all on function public.sync_product_from_price() from public, anon, authenticated;
