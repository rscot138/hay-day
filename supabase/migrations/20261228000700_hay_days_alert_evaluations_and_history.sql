create type public.hay_alert_evaluation_status as enum (
  'active',
  'resolved',
  'suppressed'
);

create type public.hay_alert_delivery_status as enum (
  'pending',
  'sent',
  'delivered',
  'failed',
  'bounced',
  'complained'
);

create table public.hay_alert_evaluations (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null unique default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  field_id uuid not null references public.hay_fields(id) on delete cascade,
  forecast_run_id uuid references public.hay_forecast_runs(id) on delete set null,
  schedule_id uuid references public.hay_evaluation_schedules(id) on delete set null,
  alert_type text not null,
  event_identifier text not null,
  status public.hay_alert_evaluation_status not null default 'active',
  conditions jsonb not null default '{}'::jsonb,
  evaluated_at timestamptz not null default now(),
  resolved_at timestamptz,
  constraint hay_alert_evaluations_type_nonblank
    check (btrim(alert_type) <> ''),
  constraint hay_alert_evaluations_event_nonblank
    check (btrim(event_identifier) <> ''),
  constraint hay_alert_evaluations_resolution_check
    check (
      (status = 'active' and resolved_at is null)
      or (status <> 'active' and resolved_at is not null)
    )
);

comment on table public.hay_alert_evaluations is
  'Trusted forecast/condition evaluations. alert_type and event_identifier are text for extensible alert types.';
comment on column public.hay_alert_evaluations.event_identifier is
  'Stable identifier for an unchanged alert condition. occurrence_id distinguishes one notification lifecycle from a later recurrence.';

create unique index hay_alert_evaluations_active_event_unique_idx
  on public.hay_alert_evaluations(field_id, alert_type, event_identifier)
  where status = 'active';

alter table public.hay_alert_evaluations
  add constraint hay_alert_evaluations_id_occurrence_unique
    unique (id, occurrence_id);

create index hay_alert_evaluations_user_evaluated_at_idx
  on public.hay_alert_evaluations(user_id, evaluated_at desc);
create index hay_alert_evaluations_field_type_status_idx
  on public.hay_alert_evaluations(field_id, alert_type, status);
create index hay_alert_evaluations_forecast_run_id_idx
  on public.hay_alert_evaluations(forecast_run_id);

create table public.hay_alert_history (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.hay_alert_evaluations(id) on delete restrict,
  occurrence_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  field_id uuid not null references public.hay_fields(id) on delete cascade,
  alert_type text not null,
  event_identifier text not null,
  notification_key text not null unique,
  delivery_status public.hay_alert_delivery_status not null default 'pending',
  provider_message_id text,
  attempts integer not null default 0 check (attempts >= 0),
  sent_at timestamptz,
  delivered_at timestamptz,
  error_details text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hay_alert_history_type_nonblank
    check (btrim(alert_type) <> ''),
  constraint hay_alert_history_event_nonblank
    check (btrim(event_identifier) <> ''),
  constraint hay_alert_history_notification_key_nonblank
    check (btrim(notification_key) <> ''),
  constraint hay_alert_history_terminal_times_check
    check (
      (delivery_status = 'pending' and sent_at is null and delivered_at is null)
      or (delivery_status = 'sent' and sent_at is not null and delivered_at is null)
      or (delivery_status = 'delivered' and sent_at is not null and delivered_at is not null)
      or (delivery_status in ('failed', 'bounced', 'complained'))
    ),
  constraint hay_alert_history_evaluation_occurrence_fk
    foreign key (evaluation_id, occurrence_id)
    references public.hay_alert_evaluations(id, occurrence_id)
);

comment on table public.hay_alert_history is
  'Trusted notification and delivery records. notification_key is unique and should be derived from occurrence_id to prevent duplicate delivery.';

create index hay_alert_history_user_created_at_idx
  on public.hay_alert_history(user_id, created_at desc);
create index hay_alert_history_field_alert_created_at_idx
  on public.hay_alert_history(field_id, alert_type, created_at desc);
create index hay_alert_history_evaluation_id_idx
  on public.hay_alert_history(evaluation_id);
create index hay_alert_history_delivery_status_idx
  on public.hay_alert_history(delivery_status, created_at);

alter table public.hay_alert_evaluations enable row level security;
alter table public.hay_alert_history enable row level security;

create policy "Hay alert evaluations: users can view own evaluations"
on public.hay_alert_evaluations
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Hay alert history: users can view own history"
on public.hay_alert_history
for select
to authenticated
using ((select auth.uid()) = user_id);

create trigger hay_alert_history_set_updated_at
before update on public.hay_alert_history
for each row execute function public.hay_set_updated_at();

create or replace function public.hay_validate_alert_records()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'hay_alert_evaluations' then
    if not exists (
      select 1
      from public.hay_fields
      where hay_fields.id = new.field_id
        and hay_fields.user_id = new.user_id
    ) then
      raise exception 'Alert evaluation field must belong to evaluation user';
    end if;
    if new.forecast_run_id is not null and not exists (
      select 1
      from public.hay_forecast_runs
      where hay_forecast_runs.id = new.forecast_run_id
        and hay_forecast_runs.user_id = new.user_id
    ) then
      raise exception 'Alert evaluation forecast run must belong to evaluation user';
    end if;
    if new.schedule_id is not null and not exists (
      select 1
      from public.hay_evaluation_schedules
      where hay_evaluation_schedules.id = new.schedule_id
        and hay_evaluation_schedules.user_id = new.user_id
        and hay_evaluation_schedules.field_id = new.field_id
    ) then
      raise exception 'Alert evaluation schedule must belong to evaluation user and field';
    end if;
  elsif tg_table_name = 'hay_alert_history' then
    if not exists (
      select 1
      from public.hay_alert_evaluations
      where hay_alert_evaluations.id = new.evaluation_id
        and hay_alert_evaluations.occurrence_id = new.occurrence_id
        and hay_alert_evaluations.user_id = new.user_id
        and hay_alert_evaluations.field_id = new.field_id
        and hay_alert_evaluations.alert_type = new.alert_type
        and hay_alert_evaluations.event_identifier = new.event_identifier
    ) then
      raise exception 'Alert history must match its evaluation';
    end if;
  end if;
  return new;
end;
$$;

create trigger hay_validate_alert_evaluation
before insert or update on public.hay_alert_evaluations
for each row execute function public.hay_validate_alert_records();

create trigger hay_validate_alert_history
before insert or update on public.hay_alert_history
for each row execute function public.hay_validate_alert_records();

revoke execute on function public.hay_validate_alert_records() from public;
