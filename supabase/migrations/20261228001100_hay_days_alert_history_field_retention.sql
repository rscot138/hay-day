alter table public.hay_alert_evaluations
  alter column field_id drop not null;

alter table public.hay_alert_history
  alter column field_id drop not null;

alter table public.hay_alert_evaluations
  drop constraint if exists hay_alert_evaluations_field_id_fkey;

alter table public.hay_alert_evaluations
  add constraint hay_alert_evaluations_field_id_fkey
    foreign key (field_id)
    references public.hay_fields(id)
    on delete set null;

alter table public.hay_alert_history
  drop constraint if exists hay_alert_history_field_id_fkey;

alter table public.hay_alert_history
  add constraint hay_alert_history_field_id_fkey
    foreign key (field_id)
    references public.hay_fields(id)
    on delete set null;

drop trigger if exists hay_validate_alert_evaluation
  on public.hay_alert_evaluations;
drop trigger if exists hay_validate_alert_history
  on public.hay_alert_history;

create or replace function public.hay_validate_alert_records()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'hay_alert_evaluations' then
    if new.field_id is not null and not exists (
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
        and hay_evaluation_schedules.field_id is not distinct from new.field_id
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
        and hay_alert_evaluations.field_id is not distinct from new.field_id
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

comment on column public.hay_alert_evaluations.field_id is
  'Owning field at evaluation time. SET NULL preserves the evaluation when the field is deleted.';
comment on column public.hay_alert_history.field_id is
  'Owning field at notification time. SET NULL preserves notification history when the field is deleted.';
