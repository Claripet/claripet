-- ============================================================
-- 025 — Biteship lookup budget
--
-- Every rate check (Rp5) and area search (Rp2) is paid from the store's
-- Biteship balance. Per-minute rate limits alone still let a script on one
-- account run all day, so this adds:
--
-- 1. biteship_usage: paid lookups per day, per customer and for the whole
--    site, in Rupiah.
-- 2. biteship_spend(): one atomic check-and-record. It refuses when the
--    customer has used today's allowance, or when the site has reached its
--    daily or monthly budget. Days follow Jakarta time.
-- 3. biteship_cache: answers reused for the same question (same area, pin
--    and cart; same kecamatan search), so repeats cost nothing.
--
-- Only the service role touches these: RLS is on with no policies, and the
-- function is not executable by anon/authenticated.
-- ============================================================

create table if not exists public.biteship_usage (
  day date not null,
  scope text not null,          -- 'site' or 'user:<uuid>'
  kind text not null,           -- 'rates' | 'areas'
  calls integer not null default 0,
  rupiah integer not null default 0,
  primary key (day, scope, kind)
);

alter table public.biteship_usage enable row level security;

create table if not exists public.biteship_cache (
  key text primary key,
  payload jsonb not null,
  expires_at timestamptz not null
);

create index if not exists biteship_cache_expires_idx on public.biteship_cache (expires_at);

alter table public.biteship_cache enable row level security;

create or replace function public.biteship_spend(
  p_user uuid,
  p_kind text,
  p_cost integer,
  p_user_daily_calls integer,
  p_site_daily_rupiah integer,
  p_site_monthly_rupiah integer
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := (now() at time zone 'Asia/Jakarta')::date;
  v_month date := date_trunc('month', (now() at time zone 'Asia/Jakarta'))::date;
  v_user_scope text := 'user:' || p_user::text;
  v_user_calls integer;
  v_site_day integer;
  v_site_month integer;
begin
  if p_kind not in ('rates', 'areas') or p_cost < 0 then
    raise exception 'invalid biteship_spend arguments';
  end if;

  -- One spender at a time, so parallel requests cannot all slip under a cap.
  perform pg_advisory_xact_lock(hashtext('biteship_spend'));

  select coalesce(sum(calls), 0) into v_user_calls
    from biteship_usage
   where day = v_day and scope = v_user_scope and kind = p_kind;
  if v_user_calls >= p_user_daily_calls then
    return 'user_daily';
  end if;

  select coalesce(sum(rupiah), 0) into v_site_day
    from biteship_usage
   where day = v_day and scope = 'site';
  if v_site_day + p_cost > p_site_daily_rupiah then
    return 'site_daily';
  end if;

  select coalesce(sum(rupiah), 0) into v_site_month
    from biteship_usage
   where day >= v_month and scope = 'site';
  if v_site_month + p_cost > p_site_monthly_rupiah then
    return 'site_monthly';
  end if;

  insert into biteship_usage (day, scope, kind, calls, rupiah)
  values (v_day, 'site', p_kind, 1, p_cost), (v_day, v_user_scope, p_kind, 1, p_cost)
  on conflict (day, scope, kind) do update
    set calls = biteship_usage.calls + 1,
        rupiah = biteship_usage.rupiah + excluded.rupiah;

  -- Housekeeping, cheap enough to do inline.
  delete from biteship_usage where day < v_day - 120;
  delete from biteship_cache where expires_at < now() - interval '1 day';

  return 'ok';
end;
$$;

revoke all on function public.biteship_spend(uuid, text, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.biteship_spend(uuid, text, integer, integer, integer, integer) to service_role;
