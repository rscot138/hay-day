create table public.hay_alert_types (
  alert_type text primary key,
  enabled boolean not null default true,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hay_alert_types_nonblank check (btrim(alert_type) <> '')
);

comment on table public.hay_alert_types is
  'Server-maintained Hay Days alert type catalog. End users select from this catalog; they cannot manage catalog entries.';

insert into public.hay_alert_types (alert_type, description)
values
  ('cut_window', 'A forecast-supported hay cutting opportunity.'),
  ('tedding_window', 'A forecast-supported tedding opportunity.'),
  ('bale_window', 'A forecast-supported baling opportunity.');

alter table public.hay_alert_types enable row level security;

create policy "Hay alert types: authenticated users can read catalog"
on public.hay_alert_types
for select
to authenticated
using (true);

create trigger hay_alert_types_set_updated_at
before update on public.hay_alert_types
for each row execute function public.hay_set_updated_at();

alter table public.hay_alert_preferences
  drop column supported_alert_types;

comment on column public.hay_alert_preferences.alert_types is
  'Enabled alert type names selected from the server-maintained hay_alert_types catalog.';

create or replace function public.hay_validate_alert_preference()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.hay_fields
    where hay_fields.id = new.field_id
      and hay_fields.user_id = new.user_id
  ) then
    raise exception 'Alert preference field must belong to preference user';
  end if;

  if exists (
    select 1
    from unnest(coalesce(new.alert_types, '{}'::text[])) as enabled(type_name)
    where btrim(enabled.type_name) = ''
  ) then
    raise exception 'Enabled alert types cannot be blank';
  end if;

  if coalesce(cardinality(new.alert_types), 0)
    <> (
      select count(distinct enabled.type_name)
      from unnest(coalesce(new.alert_types, '{}'::text[])) as enabled(type_name)
    )
  then
    raise exception 'Enabled alert types cannot contain duplicates';
  end if;

  if exists (
    select 1
    from unnest(coalesce(new.alert_types, '{}'::text[])) as requested(type_name)
    left join public.hay_alert_types catalog
      on catalog.alert_type = requested.type_name
     and catalog.enabled
    where catalog.alert_type is null
  ) then
    raise exception 'Enabled alert types must be supported';
  end if;

  return new;
end;
$$;

revoke execute on function public.hay_validate_alert_preference() from public;
