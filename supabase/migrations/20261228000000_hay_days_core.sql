create extension if not exists pgcrypto;

create type public.hay_crop_type as enum ('alfalfa', 'grass', 'mixed');
create type public.hay_swath_density as enum ('light', 'medium', 'heavy');
create type public.hay_conditioning as enum ('none', 'roller', 'impeller');
create type public.hay_harvest_method as enum ('dry_hay', 'baleage');
create type public.hay_last_cut_timing as enum ('recent', '20-25', '25-30', '30+', 'unknown');
create type public.hay_subscription_status as enum (
  'incomplete',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
  'paused'
);

create table public.hay_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  timezone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.hay_profiles is
  'Hay Days application profile. It is separate from any other Homestead Commerce project.';

create table public.hay_fields (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '',
  crop_type public.hay_crop_type not null default 'mixed',
  swath_density public.hay_swath_density not null default 'medium',
  conditioning public.hay_conditioning not null default 'roller',
  harvest_method public.hay_harvest_method not null default 'dry_hay',
  last_cut_timing public.hay_last_cut_timing not null default 'unknown',
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hay_fields_latitude_check
    check (latitude is null or (latitude >= -90 and latitude <= 90)),
  constraint hay_fields_longitude_check
    check (longitude is null or (longitude >= -180 and longitude <= 180)),
  constraint hay_fields_coordinates_together_check
    check ((latitude is null) = (longitude is null))
);

comment on table public.hay_fields is
  'User-owned Hay Days field settings and locations.';

create table public.hay_forecast_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  field_id uuid references public.hay_fields(id) on delete set null,
  latitude double precision not null
    check (latitude >= -90 and latitude <= 90),
  longitude double precision not null
    check (longitude >= -180 and longitude <= 180),
  input_snapshot jsonb not null default '{}'::jsonb,
  weather_snapshot jsonb,
  decision_snapshot jsonb,
  provider text not null default 'open-meteo',
  requested_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

comment on table public.hay_forecast_runs is
  'Audit/metering records for Hay Days forecasts. Weather and decision snapshots may contain PII or user settings and must remain protected.';

create table public.hay_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  provider text not null default 'stripe',
  provider_customer_id text,
  provider_subscription_id text,
  status public.hay_subscription_status not null default 'incomplete',
  price_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hay_subscriptions_provider_check check (provider = 'stripe')
);

comment on table public.hay_subscriptions is
  'Hay Days-only subscription state. Intended to be maintained by trusted server/webhook code, not end-user writes.';

create or replace function public.hay_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

create trigger hay_profiles_set_updated_at
before update on public.hay_profiles
for each row execute function public.hay_set_updated_at();

create trigger hay_fields_set_updated_at
before update on public.hay_fields
for each row execute function public.hay_set_updated_at();

create trigger hay_subscriptions_set_updated_at
before update on public.hay_subscriptions
for each row execute function public.hay_set_updated_at();

create or replace function public.hay_create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.hay_profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger hay_create_profile_for_new_user
after insert on auth.users
for each row execute function public.hay_create_profile_for_new_user();

revoke execute on function public.hay_create_profile_for_new_user() from public;
revoke execute on function public.hay_set_updated_at() from public;

create index hay_fields_user_id_idx on public.hay_fields(user_id);
create index hay_fields_user_id_updated_at_idx on public.hay_fields(user_id, updated_at desc);
create index hay_forecast_runs_user_id_requested_at_idx
  on public.hay_forecast_runs(user_id, requested_at desc);
create index hay_forecast_runs_field_id_requested_at_idx
  on public.hay_forecast_runs(field_id, requested_at desc);
create index hay_subscriptions_provider_customer_id_idx
  on public.hay_subscriptions(provider_customer_id);
create index hay_subscriptions_provider_subscription_id_idx
  on public.hay_subscriptions(provider_subscription_id);
