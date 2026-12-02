begin;

create table if not exists public.osiris_pilot_capacity (
  singleton boolean primary key default true check (singleton),
  capacity smallint not null check (capacity between 1 and 5),
  created_at timestamp with time zone not null default pg_catalog.clock_timestamp(),
  updated_at timestamp with time zone not null default pg_catalog.clock_timestamp()
);

insert into public.osiris_pilot_capacity (singleton, capacity)
values (true, 5)
on conflict (singleton) do nothing;

create table if not exists public.osiris_pilot_reservations (
  reservation_id uuid primary key,
  stripe_session_id text unique,
  status text not null check (status in ('reserved', 'paid', 'released')),
  hold_expires_at timestamp with time zone not null,
  created_at timestamp with time zone not null default pg_catalog.clock_timestamp(),
  updated_at timestamp with time zone not null default pg_catalog.clock_timestamp()
);

alter table public.osiris_pilot_capacity enable row level security;
alter table public.osiris_pilot_reservations enable row level security;

revoke all on table public.osiris_pilot_capacity, public.osiris_pilot_reservations
  from public, anon, authenticated, service_role;

create or replace function public.reserve_osiris_pilot_slot_v1(
  p_reservation_id uuid,
  p_hold_expires_at timestamp with time zone
)
returns table (outcome text)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_capacity smallint;
  v_reserved integer;
  v_now timestamp with time zone := pg_catalog.clock_timestamp();
begin
  if p_reservation_id is null
     or p_hold_expires_at is null
     or p_hold_expires_at < v_now + interval '30 minutes'
     or p_hold_expires_at > v_now + interval '33 minutes' then
    raise exception using errcode = '22023', message = 'invalid Osiris pilot reservation command';
  end if;

  select c.capacity
    into v_capacity
  from public.osiris_pilot_capacity as c
  where c.singleton = true
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Osiris pilot capacity is not configured';
  end if;

  select count(*)::integer into v_reserved
  from public.osiris_pilot_reservations as r
  where r.status in ('reserved', 'paid');

  if v_reserved >= v_capacity then
    return query select 'FULL'::text;
    return;
  end if;

  insert into public.osiris_pilot_reservations (reservation_id, status, hold_expires_at)
  values (p_reservation_id, 'reserved', p_hold_expires_at);

  return query select 'RESERVED'::text;
end;
$$;

create or replace function public.attach_osiris_pilot_session_v1(
  p_reservation_id uuid,
  p_stripe_session_id text
)
returns table (outcome text)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_status text;
  v_session_id text;
begin
  if p_reservation_id is null or nullif(pg_catalog.btrim(p_stripe_session_id), '') is null then
    raise exception using errcode = '22023', message = 'invalid Osiris pilot session binding';
  end if;

  update public.osiris_pilot_reservations as r
  set stripe_session_id = p_stripe_session_id,
      updated_at = pg_catalog.clock_timestamp()
  where r.reservation_id = p_reservation_id
    and r.status = 'reserved'
    and (r.stripe_session_id is null or r.stripe_session_id = p_stripe_session_id);

  if found then
    return query select 'ATTACHED'::text;
    return;
  end if;

  select r.status, r.stripe_session_id into v_status, v_session_id
  from public.osiris_pilot_reservations as r
  where r.reservation_id = p_reservation_id for update;

  if found and v_status = 'reserved' and v_session_id = p_stripe_session_id then
    return query select 'ATTACHED'::text;
    return;
  end if;
  raise exception using errcode = 'P0002', message = 'Osiris pilot reservation not attachable';
end;
$$;

create or replace function public.complete_osiris_pilot_slot_v1(
  p_reservation_id uuid,
  p_stripe_session_id text
)
returns table (outcome text)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_status text;
  v_session_id text;
begin
  if p_reservation_id is null or nullif(pg_catalog.btrim(p_stripe_session_id), '') is null then
    raise exception using errcode = '22023', message = 'invalid Osiris pilot completion';
  end if;

  update public.osiris_pilot_reservations as r
  set status = 'paid', updated_at = pg_catalog.clock_timestamp()
  where r.reservation_id = p_reservation_id
    and r.stripe_session_id = p_stripe_session_id
    and r.status = 'reserved';

  if found then
    return query select 'PAID'::text;
    return;
  end if;

  select r.status, r.stripe_session_id into v_status, v_session_id
  from public.osiris_pilot_reservations as r
  where r.reservation_id = p_reservation_id for update;

  if found and v_session_id = p_stripe_session_id and v_status = 'paid' then
    return query select 'PAID'::text;
    return;
  end if;
  raise exception using errcode = 'P0002', message = 'Osiris pilot reservation not completable';
end;
$$;

create or replace function public.release_osiris_pilot_slot_v1(
  p_reservation_id uuid,
  p_stripe_session_id text
)
returns table (outcome text)
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_status text;
  v_session_id text;
begin
  if p_reservation_id is null then
    raise exception using errcode = '22023', message = 'invalid Osiris pilot release';
  end if;

  update public.osiris_pilot_reservations as r
  set status = 'released', updated_at = pg_catalog.clock_timestamp()
  where r.reservation_id = p_reservation_id
    and r.status = 'reserved'
    and (p_stripe_session_id is null or r.stripe_session_id = p_stripe_session_id);

  if found then
    return query select 'RELEASED'::text;
    return;
  end if;

  select r.status, r.stripe_session_id into v_status, v_session_id
  from public.osiris_pilot_reservations as r
  where r.reservation_id = p_reservation_id for update;

  if found
     and (p_stripe_session_id is null or v_session_id = p_stripe_session_id)
     and v_status in ('released', 'paid') then
    return query select pg_catalog.upper(v_status)::text;
    return;
  end if;
  raise exception using errcode = 'P0002', message = 'Osiris pilot reservation not releasable';
end;
$$;

revoke all on table public.osiris_pilot_capacity, public.osiris_pilot_reservations
  from public, anon, authenticated, service_role;
revoke all on function public.reserve_osiris_pilot_slot_v1(uuid, timestamp with time zone) from public, anon, authenticated;
revoke all on function public.attach_osiris_pilot_session_v1(uuid, text) from public, anon, authenticated;
revoke all on function public.complete_osiris_pilot_slot_v1(uuid, text) from public, anon, authenticated;
revoke all on function public.release_osiris_pilot_slot_v1(uuid, text) from public, anon, authenticated;

grant execute on function public.reserve_osiris_pilot_slot_v1(uuid, timestamp with time zone) to service_role;
grant execute on function public.attach_osiris_pilot_session_v1(uuid, text) to service_role;
grant execute on function public.complete_osiris_pilot_slot_v1(uuid, text) to service_role;
grant execute on function public.release_osiris_pilot_slot_v1(uuid, text) to service_role;

comment on table public.osiris_pilot_reservations is
  'Private service-owned ledger for five Osiris pilot places. Reserved rows count until Stripe confirms expiry; paid rows consume a place.';

commit;
