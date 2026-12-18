-- ============================================================
-- 026 — The order is exactly the cart the customer saw
--
-- Customers write their own cart_items rows (RLS checks whose row it is, not
-- what is in it), and create_order_from_cart trusted them:
--
-- 1. The name came from the product and the price from the size, without
--    checking that they belong together. A row pairing an expensive product
--    with a cheap product's size was ordered at the cheap price.
-- 2. A product archived while it sat in a cart disappeared from the cart page
--    (RLS hides it) but was still ordered and billed.
-- 3. The cart was read again at every step, so an edit at the same moment
--    could give an order whose items did not match its total, and two order
--    requests at once could leave a second order with a total but no items.
-- 4. Free shipping is decided from the cart just before the order, so items
--    could be removed in between and the discount kept.
--
-- The function now takes the cart out once, in one step, and uses only that
-- copy. Lines that cannot be sold are dropped. p_expected_subtotal is the
-- subtotal shipping was quoted for; a different one is refused
-- (CART_CHANGED), and the refusal leaves the cart as it was.
--
-- Deploy order: run this BEFORE the code. The new parameter is last and has a
-- default, so the version already running keeps working.
--
-- Also removes three ClariPet Breath photos whose files do not exist, which
-- showed as broken images on the product page.
-- ============================================================

drop function if exists public.create_order_from_cart(uuid, jsonb, integer, text, text, text, integer, text, text);

create or replace function public.create_order_from_cart(
  p_user_id uuid,
  p_shipping_address jsonb,
  p_shipping_fee int,
  p_courier_code text,
  p_courier_service text,
  p_shipping_etd text,
  p_shipping_weight_grams int,
  p_payment_method text default null,
  p_notes text default null,
  p_expected_subtotal int default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cart jsonb;
  v_order_id uuid;
  v_subtotal int := 0;
  v_item record;
begin
  if p_user_id is null then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;
  if p_shipping_fee is null or p_shipping_fee < 0 then
    raise exception 'INVALID_SHIPPING_FEE' using errcode = 'P0001';
  end if;

  -- Take the cart out in one step; everything below uses only this copy. A
  -- second request at the same moment waits here, then finds the cart empty.
  with taken as (
    delete from cart_items
    where user_id = p_user_id
    returning product_id, size_id, qty
  )
  select jsonb_agg(jsonb_build_object('product_id', t.product_id, 'size_id', t.size_id, 'qty', t.qty))
  into v_cart
  from taken t
  join products p on p.id = t.product_id and p.status = 'active'
  join product_sizes ps on ps.id = t.size_id and ps.product_id = t.product_id;

  if v_cart is null then
    raise exception 'CART_EMPTY' using errcode = 'P0001';
  end if;

  -- Lock the sizes (always in the same order, so two customers buying the
  -- same things cannot deadlock), check stock, and price from product_sizes.
  for v_item in
    select ci.qty, p.name as product_name, ps.price, ps.stock
    from jsonb_to_recordset(v_cart) as ci(product_id uuid, size_id uuid, qty int)
    join products p on p.id = ci.product_id
    join product_sizes ps on ps.id = ci.size_id
    order by ps.id
    for update of ps
  loop
    if v_item.stock < v_item.qty then
      raise exception 'INSUFFICIENT_STOCK: % (% available, % requested)',
        v_item.product_name, v_item.stock, v_item.qty
        using errcode = 'P0002';
    end if;
    v_subtotal := v_subtotal + (v_item.price * v_item.qty);
  end loop;

  if p_expected_subtotal is not null and v_subtotal <> p_expected_subtotal then
    raise exception 'CART_CHANGED' using errcode = 'P0001';
  end if;

  insert into orders (
    user_id, status, subtotal, shipping_fee, total,
    shipping_address, payment_method, notes,
    courier_code, courier_service, shipping_etd, shipping_weight_grams
  )
  values (
    p_user_id, 'pending', v_subtotal, p_shipping_fee, v_subtotal + p_shipping_fee,
    p_shipping_address, p_payment_method, p_notes,
    p_courier_code, p_courier_service, p_shipping_etd, p_shipping_weight_grams
  )
  returning id into v_order_id;

  insert into order_items (order_id, product_id, product_name, size_label, qty, unit_price)
  select v_order_id, ci.product_id, p.name, ps.label, ci.qty, ps.price
  from jsonb_to_recordset(v_cart) as ci(product_id uuid, size_id uuid, qty int)
  join products p on p.id = ci.product_id
  join product_sizes ps on ps.id = ci.size_id;

  update product_sizes ps
  set stock = ps.stock - ci.qty
  from jsonb_to_recordset(v_cart) as ci(product_id uuid, size_id uuid, qty int)
  where ci.size_id = ps.id;

  return v_order_id;
end;
$$;

-- Supabase grants new functions to everyone by default; this one sets the
-- shipping fee, so only the server may call it.
revoke all on function public.create_order_from_cart(uuid, jsonb, integer, text, text, text, integer, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.create_order_from_cart(uuid, jsonb, integer, text, text, text, integer, text, text, integer)
  to service_role;

delete from public.product_images
where url in (
  '/images/products/breath-3.webp',
  '/images/products/breath-4.webp',
  '/images/products/breath-5.webp'
);
