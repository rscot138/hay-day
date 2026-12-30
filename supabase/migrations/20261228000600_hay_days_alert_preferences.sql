create table public.hay_alert_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  field_id uuid not null references public.hay_fields(id) on delete cascade,
  enabled boolean not null default true,
  supported_alert_types text[] not null default '{}'::text[],
  alert_types text[] not null default '{}'::text[],
  delivery_channels text[] not null default '{}'::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, field_id),
  constraint hay_alert_preferences_types_check
    check (alert_types <@ supported_alert_types)
);

comment on table public.hay_alert_preferences is
  'Hay Days user/field alert preferences. Alert type names are text to allow future types without enum migrations.';
comment on column public.hay_alert_preferences.supported_alert_types is
  'Server/application-supported alert type names available for this preference row.';
comment on column public.hay_alert_preferences.alert_types is
  'Enabled alert type names; every value must be present in supported_alert_types.';

alter table public.hay_alert_preferences enable row level security;

create policy "Hay alert preferences: users can view own preferences"
on public.hay_alert_preferences
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Hay alert preferences: users can insert own preferences"
on public.hay_alert_preferences
for insert
to authenticated
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1
    from public.hay_fields
    where hay_fields.id = field_id
      and hay_fields.user_id = (select auth.uid())
  )
);

create policy "Hay alert preferences: users can update own preferences"
on public.hay_alert_preferences
for update
to authenticated
using ((select auth.uid()) = user_id)
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1
    from public.hay_fields
    where hay_fields.id = field_id
      and hay_fields.user_id = (select auth.uid())
  )
);

create policy "Hay alert preferences: users can delete own preferences"
on public.hay_alert_preferences
for delete
to authenticated
using ((select auth.uid()) = user_id);

create trigger hay_alert_preferences_set_updated_at
before update on public.hay_alert_preferences
for each row execute function public.hay_set_updated_at();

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
    from unnest(new.supported_alert_types) as supported(type_name)
    where btrim(supported.type_name) = ''
  ) then
    raise exception 'Supported alert types cannot be blank';
  end if;
  if exists (
    select 1
    from unnest(new.alert_types) as enabled(type_name)
    where btrim(enabled.type_name) = ''
  ) then
    raise exception 'Enabled alert types cannot be blank';
  end if;
  if exists (
    select 1
    from unnest(new.alert_types) as enabled(type_name)
    where enabled.type_name <> all (new.supported_alert_types)
  ) then
    raise exception 'Enabled alert types must be supported';
  end if;
  return new;
end;
$$;

create trigger hay_validate_alert_preference
before insert or update on public.hay_alert_preferences
for each row execute function public.hay_validate_alert_preference();

revoke execute on function public.hay_validate_alert_preference() from public;

create index hay_alert_preferences_field_id_idx
  on public.hay_alert_preferences(field_id);
