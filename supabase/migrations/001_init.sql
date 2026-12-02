-- Bamnang Coffee — Complete Database Schema, RLS, Storage, RPCs, and Cron Helpers
-- Run this migration in the Supabase SQL Editor after enabling pg_cron, pg_net, and Vault
-- and creating the required Vault secrets documented in SETUP.md.

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. TABLES
-- ============================================================================

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.shop_settings (
  id smallint primary key default 1 check (id = 1),
  shop_name text not null default 'Bamnang Coffee' check (btrim(shop_name) <> ''),
  pickup_instructions text not null default '',
  khqr_photo_path text null check (khqr_photo_path is null or btrim(khqr_photo_path) <> ''),
  updated_at timestamptz not null default now()
);

insert into public.shop_settings (id, shop_name, pickup_instructions, khqr_photo_path)
values (1, 'Bamnang Coffee', '', null)
on conflict (id) do nothing;

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  description text not null default '',
  price_cents integer not null check (price_cents > 0),
  photo_path text null check (photo_path is null or btrim(photo_path) <> ''),
  is_available boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_items_available_requires_photo check (
    not is_available or (photo_path is not null and btrim(photo_path) <> '')
  )
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  telegram_user_id bigint not null unique,
  private_chat_id bigint not null unique,
  first_name text not null check (btrim(first_name) <> ''),
  last_name text null,
  username text null,
  stamps integer not null default 0 check (stamps >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bot_sessions (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  step text not null default 'home',
  draft jsonb not null default '{}'::jsonb,
  revision integer not null default 0 check (revision >= 0),
  navigation_message_id bigint null,
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number bigint generated always as identity not null unique,
  checkout_token uuid not null unique,
  customer_id uuid not null references public.customers(id) on delete restrict,
  menu_item_id uuid not null references public.menu_items(id) on delete restrict,
  item_name text not null check (btrim(item_name) <> ''),
  unit_price_cents integer not null check (unit_price_cents > 0),
  temperature text not null check (temperature in ('hot', 'iced')),
  sugar_percent smallint not null check (sugar_percent in (0, 50, 100)),
  quantity smallint not null check (quantity between 1 and 5),
  redeemed_cups smallint not null default 0 check (redeemed_cups in (0, 1) and redeemed_cups <= quantity),
  total_cents integer not null check (
    total_cents >= 0
    and total_cents = unit_price_cents * (quantity - redeemed_cups)
  ),
  fulfillment text not null check (fulfillment in ('pickup', 'delivery')),
  latitude double precision null check (latitude is null or (latitude >= -90 and latitude <= 90)),
  longitude double precision null check (longitude is null or (longitude >= -180 and longitude <= 180)),
  status text not null default 'pending' check (status in ('pending', 'preparing', 'done')),
  payment_status text not null check (
    payment_status in ('submitted', 'approved', 'replacement_requested', 'not_required')
  ),
  slip_file_id text null check (slip_file_id is null or btrim(slip_file_id) <> ''),
  replacement_reason text null,
  created_at timestamptz not null default now(),
  preparing_at timestamptz null,
  completed_at timestamptz null,
  updated_at timestamptz not null default now(),
  constraint orders_fulfillment_coordinates_check check (
    (fulfillment = 'delivery' and latitude is not null and longitude is not null)
    or (fulfillment = 'pickup' and latitude is null and longitude is null)
  ),
  constraint orders_payment_slip_consistency_check check (
    (
      total_cents = 0
      and payment_status = 'not_required'
      and slip_file_id is null
      and replacement_reason is null
    )
    or (
      total_cents > 0
      and payment_status in ('submitted', 'approved', 'replacement_requested')
      and slip_file_id is not null
      and btrim(slip_file_id) <> ''
    )
  ),
  constraint orders_replacement_reason_check check (
    payment_status <> 'replacement_requested'
    or (replacement_reason is not null and btrim(replacement_reason) <> '')
  ),
  constraint orders_status_payment_gate_check check (
    status = 'pending' or payment_status in ('approved', 'not_required')
  ),
  constraint orders_completed_timestamp_check check (
    (status = 'done' and completed_at is not null)
    or (status <> 'done' and completed_at is null)
  ),
  constraint orders_preparing_timestamp_check check (
    status <> 'preparing' or preparing_at is not null
  )
);

create table if not exists public.loyalty_entries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  kind text not null check (kind in ('redeem', 'earn')),
  delta integer not null check (
    (kind = 'redeem' and delta = -10)
    or (kind = 'earn' and delta > 0)
  ),
  created_at timestamptz not null default now(),
  unique (order_id, kind)
);

create table if not exists public.telegram_updates (
  update_id bigint primary key,
  state text not null default 'processing' check (state in ('processing', 'done')),
  lease_until timestamptz null,
  created_at timestamptz not null default now(),
  processed_at timestamptz null,
  constraint telegram_updates_state_timestamps_check check (
    (state = 'done' and processed_at is not null)
    or (state = 'processing' and processed_at is null)
  )
);

create table if not exists public.notification_jobs (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  kind text not null check (
    kind in (
      'staff_order',
      'staff_refresh',
      'customer_ready',
      'slip_replacement',
      'owner_summary',
      'checkout_exception'
    )
  ),
  payload jsonb not null default '{}'::jsonb,
  state text not null default 'pending' check (state in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  lease_until timestamptz null,
  telegram_message_id bigint null,
  last_error text null,
  created_at timestamptz not null default now(),
  sent_at timestamptz null,
  constraint notification_jobs_sent_timestamp_check check (
    (state = 'sent' and sent_at is not null)
    or (state <> 'sent' and sent_at is null)
  )
);

-- ============================================================================
-- 2. INDEXES
-- ============================================================================

create index if not exists idx_menu_items_available_name
  on public.menu_items (name, id)
  where is_available = true;

create index if not exists idx_customers_search
  on public.customers (lower(first_name), lower(coalesce(last_name, '')), lower(coalesce(username, '')));

create index if not exists idx_customers_created_at
  on public.customers (created_at desc);

create index if not exists idx_orders_status_created_at
  on public.orders (status, created_at desc);

create index if not exists idx_orders_created_at
  on public.orders (created_at desc);

create index if not exists idx_orders_customer_created_at
  on public.orders (customer_id, created_at desc);

create index if not exists idx_orders_completed_at_item
  on public.orders (completed_at, menu_item_id)
  where status = 'done';

create index if not exists idx_loyalty_entries_customer_created
  on public.loyalty_entries (customer_id, created_at desc);

create index if not exists idx_notification_jobs_due
  on public.notification_jobs (next_attempt_at, created_at)
  where state in ('pending', 'sending');

create index if not exists idx_notification_jobs_kind_state_sent
  on public.notification_jobs (kind, state, sent_at desc);

-- ============================================================================
-- 3. UPDATED_AT TRIGGERS
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_shop_settings_updated_at on public.shop_settings;
create trigger trg_shop_settings_updated_at
  before update on public.shop_settings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_menu_items_updated_at on public.menu_items;
create trigger trg_menu_items_updated_at
  before update on public.menu_items
  for each row execute function public.set_updated_at();

drop trigger if exists trg_customers_updated_at on public.customers;
create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

drop trigger if exists trg_bot_sessions_updated_at on public.bot_sessions;
create trigger trg_bot_sessions_updated_at
  before update on public.bot_sessions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 4. AUTHORIZATION HELPER
-- ============================================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admins a
    where a.user_id = auth.uid()
  );
$$;

-- ============================================================================
-- 5. SERVER-ONLY WEBHOOK & SESSION ROUTINES
-- ============================================================================

create or replace function public.claim_telegram_update(
  p_update_id bigint,
  p_lease_seconds integer default 60
)
returns table (claimed boolean, already_done boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.telegram_updates%rowtype;
  v_lease_secs integer := greatest(10, least(coalesce(p_lease_seconds, 60), 600));
begin
  insert into public.telegram_updates (update_id, state, lease_until)
  values (p_update_id, 'processing', now() + make_interval(secs => v_lease_secs))
  on conflict (update_id) do nothing;

  if found then
    return query select true, false;
    return;
  end if;

  select * into v_row
  from public.telegram_updates
  where update_id = p_update_id
  for update;

  if v_row.state = 'done' then
    return query select false, true;
    return;
  end if;

  if v_row.lease_until is null or v_row.lease_until <= now() then
    update public.telegram_updates
    set lease_until = now() + make_interval(secs => v_lease_secs)
    where update_id = p_update_id;

    return query select true, false;
    return;
  end if;

  return query select false, false;
end;
$$;

create or replace function public.complete_telegram_update(p_update_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.telegram_updates
  set state = 'done',
      lease_until = null,
      processed_at = now()
  where update_id = p_update_id;
end;
$$;

create or replace function public.release_telegram_update(p_update_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.telegram_updates
  set lease_until = now() - interval '1 second'
  where update_id = p_update_id
    and state = 'processing';
end;
$$;

create or replace function public.upsert_customer_and_session(
  p_telegram_user_id bigint,
  p_private_chat_id bigint,
  p_first_name text,
  p_last_name text default null,
  p_username text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers%rowtype;
  v_session public.bot_sessions%rowtype;
  v_clean_first text := coalesce(nullif(btrim(p_first_name), ''), 'Customer');
begin
  insert into public.customers (
    telegram_user_id,
    private_chat_id,
    first_name,
    last_name,
    username
  )
  values (
    p_telegram_user_id,
    p_private_chat_id,
    v_clean_first,
    nullif(btrim(coalesce(p_last_name, '')), ''),
    nullif(btrim(coalesce(p_username, '')), '')
  )
  on conflict (telegram_user_id) do update
  set private_chat_id = excluded.private_chat_id,
      first_name = excluded.first_name,
      last_name = excluded.last_name,
      username = excluded.username
  returning * into v_customer;

  insert into public.bot_sessions (customer_id, step, draft, revision)
  values (v_customer.id, 'home', '{}'::jsonb, 0)
  on conflict (customer_id) do nothing;

  select * into v_session
  from public.bot_sessions
  where customer_id = v_customer.id;

  return jsonb_build_object(
    'customer', to_jsonb(v_customer),
    'session', to_jsonb(v_session)
  );
end;
$$;

create or replace function public.cas_bot_session(
  p_customer_id uuid,
  p_expected_revision integer,
  p_step text,
  p_draft jsonb,
  p_navigation_message_id bigint default null,
  p_update_nav_message boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.bot_sessions%rowtype;
begin
  select * into v_session
  from public.bot_sessions
  where customer_id = p_customer_id
  for update;

  if not found then
    return jsonb_build_object('updated', false, 'reason', 'not_found');
  end if;

  if v_session.revision <> p_expected_revision then
    return jsonb_build_object(
      'updated', false,
      'reason', 'revision_conflict',
      'session', to_jsonb(v_session)
    );
  end if;

  update public.bot_sessions
  set step = p_step,
      draft = coalesce(p_draft, '{}'::jsonb),
      revision = revision + 1,
      navigation_message_id = case
        when p_update_nav_message then p_navigation_message_id
        else navigation_message_id
      end
  where customer_id = p_customer_id
  returning * into v_session;

  return jsonb_build_object(
    'updated', true,
    'session', to_jsonb(v_session)
  );
end;
$$;

-- ============================================================================
-- 6. TRANSACTIONAL ORDER & LOYALTY ROUTINES
-- Consistent lock order across all routines: customers -> menu_items -> orders
-- ============================================================================

create or replace function public.submit_order(
  p_checkout_token uuid,
  p_customer_id uuid,
  p_menu_item_id uuid,
  p_expected_unit_price_cents integer,
  p_temperature text,
  p_sugar_percent smallint,
  p_quantity smallint,
  p_use_reward boolean,
  p_fulfillment text,
  p_latitude double precision,
  p_longitude double precision,
  p_slip_file_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.orders%rowtype;
  v_customer public.customers%rowtype;
  v_item public.menu_items%rowtype;
  v_order public.orders%rowtype;
  v_redeemed_cups smallint;
  v_total_cents integer;
  v_payment_status text;
  v_clean_slip text := nullif(btrim(coalesce(p_slip_file_id, '')), '');
  v_job_id uuid;
  v_exception_reason text;
begin
  if p_checkout_token is null then
    raise exception 'checkout_token is required';
  end if;

  if p_temperature not in ('hot', 'iced') then
    raise exception 'Invalid temperature';
  end if;

  if p_sugar_percent not in (0, 50, 100) then
    raise exception 'Invalid sugar_percent';
  end if;

  if p_quantity < 1 or p_quantity > 5 then
    raise exception 'Invalid quantity';
  end if;

  if p_fulfillment not in ('pickup', 'delivery') then
    raise exception 'Invalid fulfillment';
  end if;

  if p_fulfillment = 'delivery' then
    if p_latitude is null or p_longitude is null
      or p_latitude < -90 or p_latitude > 90
      or p_longitude < -180 or p_longitude > 180 then
      raise exception 'Valid delivery coordinates are required';
    end if;
  else
    if p_latitude is not null or p_longitude is not null then
      raise exception 'Coordinates are not allowed for pickup orders';
    end if;
  end if;

  -- Lock customer first (consistent lock ordering)
  select * into v_customer
  from public.customers
  where id = p_customer_id
  for update;

  if not found then
    raise exception 'Customer not found';
  end if;

  -- Idempotency check on checkout_token
  select * into v_existing
  from public.orders
  where checkout_token = p_checkout_token;

  if found then
    if v_existing.customer_id <> p_customer_id then
      raise exception 'Checkout token belongs to another customer';
    end if;

    select id into v_job_id
    from public.notification_jobs
    where dedupe_key = 'staff_order:' || v_existing.id::text;

    return jsonb_build_object(
      'status', 'duplicate',
      'order', to_jsonb(v_existing),
      'notification_job_id', v_job_id,
      'customer_stamps', v_customer.stamps
    );
  end if;

  -- Lock menu item second
  select * into v_item
  from public.menu_items
  where id = p_menu_item_id
  for update;

  -- Evaluate availability, quote match, and stamp eligibility
  v_exception_reason := null;

  if not found or not v_item.is_available then
    v_exception_reason := 'unavailable';
  elsif v_item.price_cents <> p_expected_unit_price_cents then
    v_exception_reason := 'price_changed';
  elsif coalesce(p_use_reward, false) and v_customer.stamps < 10 then
    v_exception_reason := 'insufficient_stamps';
  end if;

  if v_exception_reason is not null then
    -- If customer already uploaded a slip, preserve evidence and alert staff for reconciliation
    if v_clean_slip is not null then
      insert into public.notification_jobs (dedupe_key, kind, payload)
      values (
        'checkout_exception:' || p_checkout_token::text,
        'checkout_exception',
        jsonb_build_object(
          'checkout_token', p_checkout_token,
          'reason', v_exception_reason,
          'customer_id', v_customer.id,
          'customer_name', btrim(v_customer.first_name || ' ' || coalesce(v_customer.last_name, '')),
          'customer_username', v_customer.username,
          'telegram_user_id', v_customer.telegram_user_id,
          'menu_item_id', p_menu_item_id,
          'item_name', coalesce(v_item.name, 'Unknown item'),
          'expected_unit_price_cents', p_expected_unit_price_cents,
          'current_unit_price_cents', v_item.price_cents,
          'item_is_available', coalesce(v_item.is_available, false),
          'temperature', p_temperature,
          'sugar_percent', p_sugar_percent,
          'quantity', p_quantity,
          'use_reward', coalesce(p_use_reward, false),
          'customer_stamps', v_customer.stamps,
          'fulfillment', p_fulfillment,
          'latitude', p_latitude,
          'longitude', p_longitude,
          'slip_file_id', v_clean_slip
        )
      )
      on conflict (dedupe_key) do update
      set dedupe_key = excluded.dedupe_key
      returning id into v_job_id;

      return jsonb_build_object(
        'status', 'checkout_exception',
        'reason', v_exception_reason,
        'notification_job_id', v_job_id,
        'current_unit_price_cents', v_item.price_cents,
        'customer_stamps', v_customer.stamps
      );
    end if;

    return jsonb_build_object(
      'status', v_exception_reason,
      'current_unit_price_cents', v_item.price_cents,
      'customer_stamps', v_customer.stamps
    );
  end if;

  v_redeemed_cups := case when coalesce(p_use_reward, false) then 1 else 0 end;
  v_total_cents := v_item.price_cents * (p_quantity - v_redeemed_cups);

  if v_total_cents > 0 and v_clean_slip is null then
    return jsonb_build_object('status', 'slip_required');
  end if;

  if v_total_cents = 0 then
    v_payment_status := 'not_required';
    v_clean_slip := null;
  else
    v_payment_status := 'submitted';
  end if;

  insert into public.orders (
    checkout_token,
    customer_id,
    menu_item_id,
    item_name,
    unit_price_cents,
    temperature,
    sugar_percent,
    quantity,
    redeemed_cups,
    total_cents,
    fulfillment,
    latitude,
    longitude,
    status,
    payment_status,
    slip_file_id
  )
  values (
    p_checkout_token,
    v_customer.id,
    v_item.id,
    v_item.name,
    v_item.price_cents,
    p_temperature,
    p_sugar_percent,
    p_quantity,
    v_redeemed_cups,
    v_total_cents,
    p_fulfillment,
    p_latitude,
    p_longitude,
    'pending',
    v_payment_status,
    v_clean_slip
  )
  returning * into v_order;

  if v_redeemed_cups = 1 then
    update public.customers
    set stamps = stamps - 10
    where id = v_customer.id
    returning * into v_customer;

    insert into public.loyalty_entries (customer_id, order_id, kind, delta)
    values (v_customer.id, v_order.id, 'redeem', -10);
  end if;

  insert into public.notification_jobs (dedupe_key, kind, payload)
  values (
    'staff_order:' || v_order.id::text,
    'staff_order',
    jsonb_build_object('order_id', v_order.id)
  )
  on conflict (dedupe_key) do update
  set dedupe_key = excluded.dedupe_key
  returning id into v_job_id;

  return jsonb_build_object(
    'status', 'ok',
    'order', to_jsonb(v_order),
    'notification_job_id', v_job_id,
    'customer_stamps', v_customer.stamps
  );
end;
$$;

create or replace function public.approve_order_payment(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_job_id uuid;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found', 'message', 'Order not found.');
  end if;

  if v_order.status = 'done' then
    return jsonb_build_object('status', 'already_done', 'order', to_jsonb(v_order), 'notification_job_ids', '[]'::jsonb);
  end if;

  if v_order.payment_status in ('approved', 'not_required') then
    return jsonb_build_object('status', 'already_approved', 'order', to_jsonb(v_order), 'notification_job_ids', '[]'::jsonb);
  end if;

  if v_order.payment_status = 'replacement_requested' then
    return jsonb_build_object(
      'status', 'awaiting_replacement',
      'message', 'Cannot approve payment while waiting for a replacement slip from the customer.',
      'order', to_jsonb(v_order)
    );
  end if;

  update public.orders
  set payment_status = 'approved',
      replacement_reason = null
  where id = p_order_id
  returning * into v_order;

  insert into public.notification_jobs (dedupe_key, kind, payload)
  values (
    'staff_refresh:' || v_order.id::text || ':approved',
    'staff_refresh',
    jsonb_build_object('order_id', v_order.id)
  )
  on conflict (dedupe_key) do update
  set dedupe_key = excluded.dedupe_key
  returning id into v_job_id;

  return jsonb_build_object(
    'status', 'approved',
    'order', to_jsonb(v_order),
    'notification_job_ids', jsonb_build_array(v_job_id)
  );
end;
$$;

create or replace function public.request_slip_replacement(
  p_order_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_clean_reason text := btrim(coalesce(p_reason, ''));
  v_suffix text;
  v_customer_job_id uuid;
  v_staff_job_id uuid;
begin
  if v_clean_reason = '' or char_length(v_clean_reason) > 240 then
    return jsonb_build_object(
      'status', 'invalid_reason',
      'message', 'Provide a short reason between 1 and 240 characters.'
    );
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found', 'message', 'Order not found.');
  end if;

  if v_order.total_cents = 0 or v_order.payment_status = 'not_required' then
    return jsonb_build_object(
      'status', 'not_applicable',
      'message', 'Free reward orders do not require a payment slip.',
      'order', to_jsonb(v_order)
    );
  end if;

  if v_order.status <> 'pending' then
    return jsonb_build_object(
      'status', 'invalid_state',
      'message', 'Cannot request a replacement slip after preparation has started or completed.',
      'order', to_jsonb(v_order)
    );
  end if;

  if v_order.payment_status = 'approved' then
    return jsonb_build_object(
      'status', 'already_approved',
      'message', 'Payment has already been approved for this order.',
      'order', to_jsonb(v_order)
    );
  end if;

  update public.orders
  set payment_status = 'replacement_requested',
      replacement_reason = v_clean_reason
  where id = p_order_id
  returning * into v_order;

  v_suffix := md5(coalesce(v_order.slip_file_id, '') || ':' || v_clean_reason);

  insert into public.notification_jobs (dedupe_key, kind, payload)
  values (
    'slip_replacement:' || v_order.id::text || ':' || v_suffix,
    'slip_replacement',
    jsonb_build_object('order_id', v_order.id, 'reason', v_clean_reason)
  )
  on conflict (dedupe_key) do update
  set dedupe_key = excluded.dedupe_key
  returning id into v_customer_job_id;

  insert into public.notification_jobs (dedupe_key, kind, payload)
  values (
    'staff_refresh:' || v_order.id::text || ':repl_req:' || v_suffix,
    'staff_refresh',
    jsonb_build_object('order_id', v_order.id)
  )
  on conflict (dedupe_key) do update
  set dedupe_key = excluded.dedupe_key
  returning id into v_staff_job_id;

  return jsonb_build_object(
    'status', 'replacement_requested',
    'order', to_jsonb(v_order),
    'notification_job_ids', jsonb_build_array(v_customer_job_id, v_staff_job_id)
  );
end;
$$;

create or replace function public.submit_replacement_slip(
  p_order_id uuid,
  p_customer_id uuid,
  p_slip_file_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_clean_slip text := nullif(btrim(coalesce(p_slip_file_id, '')), '');
  v_job_id uuid;
begin
  if v_clean_slip is null then
    return jsonb_build_object('status', 'slip_required', 'message', 'A photo slip is required.');
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found or v_order.customer_id <> p_customer_id then
    return jsonb_build_object('status', 'not_found', 'message', 'Order not found for your account.');
  end if;

  if v_order.status <> 'pending' or v_order.payment_status <> 'replacement_requested' then
    return jsonb_build_object(
      'status', 'invalid_state',
      'message', 'This order is no longer awaiting a replacement slip.',
      'order', to_jsonb(v_order)
    );
  end if;

  update public.orders
  set slip_file_id = v_clean_slip,
      payment_status = 'submitted',
      replacement_reason = null
  where id = p_order_id
  returning * into v_order;

  insert into public.notification_jobs (dedupe_key, kind, payload)
  values (
    'staff_refresh:' || v_order.id::text || ':repl_sub:' || md5(v_clean_slip),
    'staff_refresh',
    jsonb_build_object(
      'order_id', v_order.id,
      'replacement_submitted', true
    )
  )
  on conflict (dedupe_key) do update
  set dedupe_key = excluded.dedupe_key
  returning id into v_job_id;

  return jsonb_build_object(
    'status', 'ok',
    'order', to_jsonb(v_order),
    'notification_job_id', v_job_id
  );
end;
$$;

create or replace function public.start_order_preparing(
  p_order_id uuid,
  p_approve_submitted_slip boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_next_payment_status text;
  v_job_id uuid;
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found', 'message', 'Order not found.');
  end if;

  if v_order.status = 'done' then
    return jsonb_build_object('status', 'already_done', 'order', to_jsonb(v_order), 'notification_job_ids', '[]'::jsonb);
  end if;

  if v_order.status = 'preparing' then
    return jsonb_build_object('status', 'already_preparing', 'order', to_jsonb(v_order), 'notification_job_ids', '[]'::jsonb);
  end if;

  if v_order.payment_status = 'replacement_requested' then
    return jsonb_build_object(
      'status', 'awaiting_replacement',
      'message', 'Cannot start preparing while awaiting a replacement payment slip.',
      'order', to_jsonb(v_order)
    );
  end if;

  v_next_payment_status := v_order.payment_status;

  if v_order.payment_status = 'submitted' then
    if not coalesce(p_approve_submitted_slip, false) then
      return jsonb_build_object(
        'status', 'payment_approval_required',
        'message', 'Payment must be approved before starting preparation.',
        'order', to_jsonb(v_order)
      );
    end if;
    v_next_payment_status := 'approved';
  end if;

  update public.orders
  set status = 'preparing',
      payment_status = v_next_payment_status,
      replacement_reason = null,
      preparing_at = coalesce(preparing_at, now())
  where id = p_order_id
  returning * into v_order;

  insert into public.notification_jobs (dedupe_key, kind, payload)
  values (
    'staff_refresh:' || v_order.id::text || ':preparing',
    'staff_refresh',
    jsonb_build_object('order_id', v_order.id)
  )
  on conflict (dedupe_key) do update
  set dedupe_key = excluded.dedupe_key
  returning id into v_job_id;

  return jsonb_build_object(
    'status', 'preparing',
    'order', to_jsonb(v_order),
    'notification_job_ids', jsonb_build_array(v_job_id)
  );
end;
$$;

create or replace function public.complete_order(
  p_order_id uuid,
  p_approve_submitted_slip boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_customer public.customers%rowtype;
  v_order public.orders%rowtype;
  v_next_payment_status text;
  v_earned_stamps integer;
  v_ready_job_id uuid;
  v_staff_job_id uuid;
begin
  select customer_id into v_customer_id
  from public.orders
  where id = p_order_id;

  if not found then
    return jsonb_build_object('status', 'not_found', 'message', 'Order not found.');
  end if;

  -- Lock customer before order to preserve global lock order
  select * into v_customer
  from public.customers
  where id = v_customer_id
  for update;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if v_order.status = 'done' then
    return jsonb_build_object(
      'status', 'already_done',
      'order', to_jsonb(v_order),
      'earned_stamps', 0,
      'customer_stamps', v_customer.stamps,
      'notification_job_ids', '[]'::jsonb
    );
  end if;

  if v_order.payment_status = 'replacement_requested' then
    return jsonb_build_object(
      'status', 'awaiting_replacement',
      'message', 'Cannot mark done while awaiting a replacement payment slip.',
      'order', to_jsonb(v_order)
    );
  end if;

  v_next_payment_status := v_order.payment_status;

  if v_order.payment_status = 'submitted' then
    if not coalesce(p_approve_submitted_slip, false) then
      return jsonb_build_object(
        'status', 'payment_approval_required',
        'message', 'Confirm payment verification before marking this paid order done.',
        'order', to_jsonb(v_order)
      );
    end if;
    v_next_payment_status := 'approved';
  end if;

  update public.orders
  set status = 'done',
      payment_status = v_next_payment_status,
      replacement_reason = null,
      completed_at = now()
  where id = p_order_id
  returning * into v_order;

  v_earned_stamps := v_order.quantity - v_order.redeemed_cups;

  if v_earned_stamps > 0 then
    insert into public.loyalty_entries (customer_id, order_id, kind, delta)
    values (v_order.customer_id, v_order.id, 'earn', v_earned_stamps)
    on conflict (order_id, kind) do nothing;

    if found then
      update public.customers
      set stamps = stamps + v_earned_stamps
      where id = v_order.customer_id
      returning * into v_customer;
    end if;
  end if;

  insert into public.notification_jobs (dedupe_key, kind, payload)
  values (
    'customer_ready:' || v_order.id::text,
    'customer_ready',
    jsonb_build_object(
      'order_id', v_order.id,
      'earned_stamps', v_earned_stamps
    )
  )
  on conflict (dedupe_key) do update
  set dedupe_key = excluded.dedupe_key
  returning id into v_ready_job_id;

  insert into public.notification_jobs (dedupe_key, kind, payload)
  values (
    'staff_refresh:' || v_order.id::text || ':done',
    'staff_refresh',
    jsonb_build_object('order_id', v_order.id)
  )
  on conflict (dedupe_key) do update
  set dedupe_key = excluded.dedupe_key
  returning id into v_staff_job_id;

  return jsonb_build_object(
    'status', 'completed',
    'order', to_jsonb(v_order),
    'earned_stamps', v_earned_stamps,
    'customer_stamps', v_customer.stamps,
    'notification_job_ids', jsonb_build_array(v_ready_job_id, v_staff_job_id)
  );
end;
$$;

-- ============================================================================
-- 7. SERVER-ONLY NOTIFICATION QUEUE ROUTINES
-- ============================================================================

create or replace function public.claim_notification_jobs(
  p_limit integer default 20,
  p_lease_seconds integer default 60,
  p_job_ids uuid[] default null
)
returns setof public.notification_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_lease_secs integer := greatest(15, least(coalesce(p_lease_seconds, 60), 600));
begin
  return query
  with due as (
    select j.id
    from public.notification_jobs j
    where (
      (j.state = 'pending' and j.next_attempt_at <= now())
      or (j.state = 'sending' and (j.lease_until is null or j.lease_until <= now()))
    )
    and (p_job_ids is null or j.id = any(p_job_ids))
    order by j.next_attempt_at asc, j.created_at asc
    limit v_limit
    for update skip locked
  )
  update public.notification_jobs j
  set state = 'sending',
      attempts = j.attempts + 1,
      lease_until = now() + make_interval(secs => v_lease_secs)
  from due
  where j.id = due.id
  returning j.*;
end;
$$;

create or replace function public.finish_notification_job(
  p_job_id uuid,
  p_telegram_message_id bigint default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notification_jobs
  set state = 'sent',
      sent_at = coalesce(sent_at, now()),
      lease_until = null,
      last_error = null,
      telegram_message_id = coalesce(p_telegram_message_id, telegram_message_id)
  where id = p_job_id;
end;
$$;

create or replace function public.fail_notification_job(
  p_job_id uuid,
  p_error text,
  p_retry_after_seconds integer default null,
  p_permanent boolean default false,
  p_max_attempts integer default 8
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempts integer;
  v_max integer := greatest(1, least(coalesce(p_max_attempts, 8), 20));
  v_delay integer;
begin
  select attempts into v_attempts
  from public.notification_jobs
  where id = p_job_id
  for update;

  if not found then
    return;
  end if;

  if coalesce(p_permanent, false) or v_attempts >= v_max then
    update public.notification_jobs
    set state = 'failed',
        lease_until = null,
        last_error = left(coalesce(p_error, 'Delivery failed'), 500)
    where id = p_job_id;
  else
    v_delay := coalesce(
      nullif(p_retry_after_seconds, 0),
      least(3600, 30 * power(2, least(v_attempts, 6))::integer)
    );

    update public.notification_jobs
    set state = 'pending',
        lease_until = null,
        last_error = left(coalesce(p_error, 'Temporary delivery failure'), 500),
        next_attempt_at = now() + make_interval(secs => greatest(5, v_delay))
    where id = p_job_id;
  end if;
end;
$$;

create or replace function public.retry_failed_notification_jobs(
  p_limit integer default 20
)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_ids uuid[];
begin
  with picked as (
    select id
    from public.notification_jobs
    where state = 'failed'
    order by created_at asc
    limit v_limit
    for update skip locked
  ),
  updated as (
    update public.notification_jobs j
    set state = 'pending',
        attempts = 0,
        next_attempt_at = now(),
        lease_until = null,
        last_error = null
    from picked
    where j.id = picked.id
    returning j.id
  )
  select coalesce(array_agg(id), array[]::uuid[])
  into v_ids
  from updated;

  return v_ids;
end;
$$;

-- ============================================================================
-- 8. SHARED REPORTING, CUSTOMER SUMMARY, AND INTEGRATION HEALTH QUERIES
-- ============================================================================

-- Shared sales report using Asia/Phnom_Penh half-open [start, next_start) intervals on completed_at.
-- Groups by stable menu_item_id and uses current catalog name (falling back to snapshot name).
-- Top-seller ties resolve by display name ascending, then menu_item_id ascending.
create or replace function public.get_sales_report(
  p_start_date date,
  p_period text default 'day'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_period_start_date date;
  v_period_end_date date;
  v_start_ts timestamptz;
  v_end_ts timestamptz;
  v_completed_orders integer := 0;
  v_total_cups integer := 0;
  v_redeemed_cups integer := 0;
  v_revenue_cents integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_top_drink jsonb := null;
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Forbidden';
  end if;

  if p_start_date is null then
    raise exception 'p_start_date is required';
  end if;

  if p_period not in ('day', 'week') then
    raise exception 'p_period must be day or week';
  end if;

  if p_period = 'day' then
    v_period_start_date := p_start_date;
    v_period_end_date := p_start_date + 1;
  else
    -- Weeks start Monday (ISODOW: Monday=1 .. Sunday=7)
    v_period_start_date := p_start_date - ((extract(isodow from p_start_date)::integer) - 1);
    v_period_end_date := v_period_start_date + 7;
  end if;

  v_start_ts := (v_period_start_date::timestamp at time zone 'Asia/Phnom_Penh');
  v_end_ts := (v_period_end_date::timestamp at time zone 'Asia/Phnom_Penh');

  select
    count(*)::integer,
    coalesce(sum(o.quantity), 0)::integer,
    coalesce(sum(o.redeemed_cups), 0)::integer,
    coalesce(sum(o.total_cents), 0)::integer
  into
    v_completed_orders,
    v_total_cups,
    v_redeemed_cups,
    v_revenue_cents
  from public.orders o
  where o.status = 'done'
    and o.completed_at >= v_start_ts
    and o.completed_at < v_end_ts;

  with grouped as (
    select
      o.menu_item_id,
      coalesce(m.name, max(o.item_name)) as display_name,
      sum(o.quantity)::integer as cups,
      sum(o.redeemed_cups)::integer as redeemed_cups,
      sum(o.quantity - o.redeemed_cups)::integer as paid_cups,
      sum(o.total_cents)::integer as revenue_cents,
      count(*)::integer as orders_count
    from public.orders o
    left join public.menu_items m on m.id = o.menu_item_id
    where o.status = 'done'
      and o.completed_at >= v_start_ts
      and o.completed_at < v_end_ts
    group by o.menu_item_id, m.name
    order by cups desc, display_name asc, o.menu_item_id asc
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'menu_item_id', g.menu_item_id,
          'name', g.display_name,
          'cups', g.cups,
          'redeemed_cups', g.redeemed_cups,
          'paid_cups', g.paid_cups,
          'revenue_cents', g.revenue_cents,
          'orders_count', g.orders_count
        )
        order by g.cups desc, g.display_name asc, g.menu_item_id asc
      ),
      '[]'::jsonb
    )
  into v_items
  from grouped g;

  if jsonb_array_length(v_items) > 0 then
    v_top_drink := v_items -> 0;
  end if;

  return jsonb_build_object(
    'period', p_period,
    'timezone', 'Asia/Phnom_Penh',
    'start_date', to_char(v_period_start_date, 'YYYY-MM-DD'),
    'end_date_inclusive', to_char(v_period_end_date - 1, 'YYYY-MM-DD'),
    'period_start_at', v_start_ts,
    'period_end_at', v_end_ts,
    'completed_orders', v_completed_orders,
    'total_cups', v_total_cups,
    'redeemed_cups', v_redeemed_cups,
    'revenue_cents', v_revenue_cents,
    'top_drink', v_top_drink,
    'items', v_items
  );
end;
$$;

-- Protected integration health summary for Settings (never exposes job payloads)
create or replace function public.get_integration_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_latest_summary_at timestamptz;
  v_latest_summary_key text;
  v_failed_count integer := 0;
  v_pending_count integer := 0;
  v_exception_count integer := 0;
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Forbidden';
  end if;

  select sent_at, dedupe_key
  into v_latest_summary_at, v_latest_summary_key
  from public.notification_jobs
  where kind = 'owner_summary'
    and state = 'sent'
  order by sent_at desc
  limit 1;

  select
    count(*) filter (where state = 'failed')::integer,
    count(*) filter (where state in ('pending', 'sending'))::integer,
    count(*) filter (where kind = 'checkout_exception' and state in ('pending', 'sending', 'failed'))::integer
  into
    v_failed_count,
    v_pending_count,
    v_exception_count
  from public.notification_jobs;

  return jsonb_build_object(
    'latest_owner_summary_at', v_latest_summary_at,
    'latest_owner_summary_date',
      case
        when v_latest_summary_key like 'owner_summary:%'
        then substring(v_latest_summary_key from 15)
        else null
      end,
    'failed_notification_count', v_failed_count,
    'pending_notification_count', v_pending_count,
    'checkout_exception_count', v_exception_count
  );
end;
$$;

-- Admin customer directory summary with completed order counts and last order date
create or replace function public.list_customers_summary(
  p_search text default '',
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := lower(btrim(coalesce(p_search, '')));
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_total integer := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Forbidden';
  end if;

  with filtered as (
    select c.*
    from public.customers c
    where v_search = ''
      or position(v_search in lower(btrim(c.first_name || ' ' || coalesce(c.last_name, '')))) > 0
      or position(v_search in lower(coalesce(c.username, ''))) > 0
  ),
  counted as (
    select count(*)::integer as total_count from filtered
  ),
  page as (
    select
      f.id,
      f.telegram_user_id,
      f.first_name,
      f.last_name,
      f.username,
      f.stamps,
      f.created_at,
      coalesce(stats.completed_orders, 0)::integer as completed_orders,
      stats.last_order_at
    from filtered f
    left join lateral (
      select
        count(*) filter (where o.status = 'done') as completed_orders,
        max(o.created_at) as last_order_at
      from public.orders o
      where o.customer_id = f.id
    ) stats on true
    order by stats.last_order_at desc nulls last, f.created_at desc
    limit v_limit
    offset v_offset
  )
  select
    (select total_count from counted),
    coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb)
  into v_total, v_rows
  from page p;

  return jsonb_build_object(
    'total', v_total,
    'items', v_rows
  );
end;
$$;

-- ============================================================================
-- 9. VAULT & CRON INSTALLATION HELPERS
-- Named Vault entries:
--   1. bamnang_functions_base_url  (e.g. https://<project-ref>.supabase.co/functions/v1)
--   2. bamnang_cron_secret         (must match Edge Function secret CRON_SECRET)
--   3. bamnang_install_date        (Phnom Penh local date YYYY-MM-DD)
-- ============================================================================

create or replace function public.get_vault_secret(p_name text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = p_name
  limit 1;
$$;

create or replace function public.invoke_scheduled_jobs()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base_url text;
  v_cron_secret text;
  v_request_id bigint;
begin
  select decrypted_secret into v_base_url
  from vault.decrypted_secrets
  where name = 'bamnang_functions_base_url'
  limit 1;

  select decrypted_secret into v_cron_secret
  from vault.decrypted_secrets
  where name = 'bamnang_cron_secret'
  limit 1;

  if v_base_url is null or btrim(v_base_url) = '' then
    raise exception 'Vault secret bamnang_functions_base_url is missing';
  end if;

  if v_cron_secret is null or btrim(v_cron_secret) = '' then
    raise exception 'Vault secret bamnang_cron_secret is missing';
  end if;

  select net.http_post(
    url := rtrim(btrim(v_base_url), '/') || '/scheduled-jobs',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', btrim(v_cron_secret)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  ) into v_request_id;

  return v_request_id;
end;
$$;

create or replace function public.install_scheduled_jobs_cron(
  p_active boolean default false
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing_id bigint;
  v_job_id bigint;
begin
  for v_existing_id in
    select jobid from cron.job where jobname = 'bamnang-scheduled-jobs'
  loop
    perform cron.unschedule(v_existing_id);
  end loop;

  select cron.schedule(
    'bamnang-scheduled-jobs',
    '*/5 * * * *',
    'select public.invoke_scheduled_jobs();'
  ) into v_job_id;

  if not coalesce(p_active, false) then
    perform cron.alter_job(job_id => v_job_id, active => false);
  end if;

  return v_job_id;
end;
$$;

create or replace function public.set_scheduled_jobs_cron_active(
  p_active boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job_id bigint;
  v_base_url text;
  v_cron_secret text;
  v_install_date text;
begin
  if p_active then
    select decrypted_secret into v_base_url from vault.decrypted_secrets where name = 'bamnang_functions_base_url' limit 1;
    select decrypted_secret into v_cron_secret from vault.decrypted_secrets where name = 'bamnang_cron_secret' limit 1;
    select decrypted_secret into v_install_date from vault.decrypted_secrets where name = 'bamnang_install_date' limit 1;

    if v_base_url is null or btrim(v_base_url) = '' then
      raise exception 'Create Vault secret bamnang_functions_base_url before activating the schedule.';
    end if;
    if v_cron_secret is null or btrim(v_cron_secret) = '' then
      raise exception 'Create Vault secret bamnang_cron_secret before activating the schedule.';
    end if;
    if v_install_date is null or btrim(v_install_date) !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Create Vault secret bamnang_install_date (YYYY-MM-DD) before activating the schedule.';
    end if;
  end if;

  select jobid into v_job_id
  from cron.job
  where jobname = 'bamnang-scheduled-jobs'
  limit 1;

  if v_job_id is null then
    v_job_id := public.install_scheduled_jobs_cron(p_active);
  else
    perform cron.alter_job(job_id => v_job_id, active => p_active);
  end if;

  return p_active;
end;
$$;

-- ============================================================================
-- 10. ROW LEVEL SECURITY & GRANTS
-- ============================================================================

alter table public.admins enable row level security;
alter table public.shop_settings enable row level security;
alter table public.menu_items enable row level security;
alter table public.customers enable row level security;
alter table public.bot_sessions enable row level security;
alter table public.orders enable row level security;
alter table public.loyalty_entries enable row level security;
alter table public.telegram_updates enable row level security;
alter table public.notification_jobs enable row level security;

-- Revoke default broad grants
revoke all on schema public from public;
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema public to authenticated, service_role;

-- Service role full access to application objects
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Minimal authenticated table privileges (RLS enforces admin membership)
grant select on public.admins to authenticated;
grant select, update on public.shop_settings to authenticated;
grant select, insert, update on public.menu_items to authenticated;
grant select on public.customers to authenticated;
grant select on public.orders to authenticated;
grant select on public.loyalty_entries to authenticated;

-- Admin-safe RPC execution grants only
grant execute on function public.is_admin() to authenticated;
grant execute on function public.get_sales_report(date, text) to authenticated;
grant execute on function public.get_integration_health() to authenticated;
grant execute on function public.list_customers_summary(text, integer, integer) to authenticated;

-- RLS Policies
drop policy if exists admins_select_own on public.admins;
create policy admins_select_own
  on public.admins
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists shop_settings_admin_select on public.shop_settings;
create policy shop_settings_admin_select
  on public.shop_settings
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists shop_settings_admin_update on public.shop_settings;
create policy shop_settings_admin_update
  on public.shop_settings
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin() and id = 1);

drop policy if exists menu_items_admin_select on public.menu_items;
create policy menu_items_admin_select
  on public.menu_items
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists menu_items_admin_insert on public.menu_items;
create policy menu_items_admin_insert
  on public.menu_items
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists menu_items_admin_update on public.menu_items;
create policy menu_items_admin_update
  on public.menu_items
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists customers_admin_select on public.customers;
create policy customers_admin_select
  on public.customers
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists orders_admin_select on public.orders;
create policy orders_admin_select
  on public.orders
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists loyalty_entries_admin_select on public.loyalty_entries;
create policy loyalty_entries_admin_select
  on public.loyalty_entries
  for select
  to authenticated
  using (public.is_admin());

-- Note: bot_sessions, telegram_updates, and notification_jobs intentionally have no
-- policies or grants for anon/authenticated, making them server-only.

-- ============================================================================
-- 11. STORAGE BUCKETS & POLICIES
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'menu-photos',
  'menu-photos',
  true,
  5242880,
  array['image/jpeg', 'image/png']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'shop-assets',
  'shop-assets',
  false,
  5242880,
  array['image/jpeg', 'image/png']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Public catalog image reads (menu-photos only)
drop policy if exists menu_photos_public_read on storage.objects;
create policy menu_photos_public_read
  on storage.objects
  for select
  to public
  using (bucket_id = 'menu-photos');

-- Admin-only writes on menu-photos
drop policy if exists menu_photos_admin_insert on storage.objects;
create policy menu_photos_admin_insert
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'menu-photos' and public.is_admin());

drop policy if exists menu_photos_admin_update on storage.objects;
create policy menu_photos_admin_update
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'menu-photos' and public.is_admin())
  with check (bucket_id = 'menu-photos' and public.is_admin());

drop policy if exists menu_photos_admin_delete on storage.objects;
create policy menu_photos_admin_delete
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'menu-photos' and public.is_admin());

-- Private admin-only read/write on shop-assets (merchant KHQR images)
drop policy if exists shop_assets_admin_select on storage.objects;
create policy shop_assets_admin_select
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'shop-assets' and public.is_admin());

drop policy if exists shop_assets_admin_insert on storage.objects;
create policy shop_assets_admin_insert
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'shop-assets' and public.is_admin());

drop policy if exists shop_assets_admin_update on storage.objects;
create policy shop_assets_admin_update
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'shop-assets' and public.is_admin())
  with check (bucket_id = 'shop-assets' and public.is_admin());

drop policy if exists shop_assets_admin_delete on storage.objects;
create policy shop_assets_admin_delete
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'shop-assets' and public.is_admin());

-- ============================================================================
-- 12. INSTALL CRON JOB INITIALLY INACTIVE (ACTIVATE IN SETUP.md STAGE 8)
-- ============================================================================

select public.install_scheduled_jobs_cron(false);
