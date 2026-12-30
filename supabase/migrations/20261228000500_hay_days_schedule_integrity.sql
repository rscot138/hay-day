alter table public.hay_forecast_runs
  drop constraint if exists hay_forecast_runs_processed_times_check,
  add constraint hay_forecast_runs_processed_times_check
    check (
      (
        received_at is null
        or processed_at is null
        or processed_at >= received_at
      )
      and (
        status in ('received', 'processing', 'processed', 'failed')
      ) = (received_at is not null)
      and (
        status in ('processed', 'failed')
      ) = (processed_at is not null)
      and (
        status <> 'failed'
        or error_details is not null
      )
    );

create or replace function public.hay_validate_evaluation_schedule()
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
    raise exception 'Evaluation schedule field must belong to schedule user';
  end if;
  return new;
end;
$$;

create trigger hay_validate_evaluation_schedule
before insert or update on public.hay_evaluation_schedules
for each row execute function public.hay_validate_evaluation_schedule();

revoke execute on function public.hay_validate_evaluation_schedule() from public;
