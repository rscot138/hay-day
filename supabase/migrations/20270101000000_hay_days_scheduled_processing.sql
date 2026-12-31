alter table public.hay_evaluation_schedules
  add column claim_token uuid,
  add column claim_expires_at timestamptz,
  add column last_attempted_at timestamptz,
  add column last_processing_status text,
  add column last_processing_error text,
  add constraint hay_schedule_claim_pair_check
    check ((claim_token is null) = (claim_expires_at is null));

create table public.hay_scheduler_runs (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'running'
    check (status in ('running', 'completed', 'failed', 'interrupted')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  duration_ms integer,
  metrics jsonb not null default '{}'::jsonb,
  error_code text
);
alter table public.hay_scheduler_runs enable row level security;
revoke all on public.hay_scheduler_runs from public, anon, authenticated;
grant all on public.hay_scheduler_runs to service_role;

create function public.hay_prepare_evaluation_schedules(p_limit integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare v_count integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'INVALID_SCHEDULE_BATCH';
  end if;
  insert into public.hay_evaluation_schedules
    (user_id, field_id, enabled, interval_minutes, next_evaluation_at)
  select p.user_id, p.field_id, true, 1440, pg_catalog.now()
  from public.hay_alert_preferences p
  join public.hay_fields f on f.id = p.field_id and f.user_id = p.user_id
  join auth.users u on u.id = p.user_id
  where p.enabled and f.archived_at is null and not u.is_anonymous
    and not exists (
      select 1 from public.hay_evaluation_schedules s
      where s.user_id = p.user_id and s.field_id = p.field_id
    )
  order by p.created_at, p.id
  limit p_limit
  on conflict (user_id, field_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.hay_claim_due_evaluation()
returns setof public.hay_evaluation_schedules
language plpgsql
set search_path = ''
as $$
declare v_id uuid;
begin
  select s.id into v_id
  from public.hay_evaluation_schedules s
  join public.hay_fields f on f.id = s.field_id and f.user_id = s.user_id
  join auth.users u on u.id = s.user_id
  where (
      (s.enabled and not s.billing_disabled and s.next_evaluation_at <= pg_catalog.now())
      or (s.billing_disabled and coalesce(s.last_entitlement_checked_at, '-infinity'::timestamptz)
          <= pg_catalog.now() - interval '6 hours')
    )
    and (s.claim_token is null or s.claim_expires_at <= pg_catalog.now())
    and f.archived_at is null and not u.is_anonymous
  order by s.next_evaluation_at, s.id
  for update of s skip locked
  limit 1;
  if v_id is null then return; end if;
  return query
    update public.hay_evaluation_schedules s
    set claim_token = pg_catalog.gen_random_uuid(),
        claim_expires_at = pg_catalog.now() + interval '10 minutes',
        last_attempted_at = pg_catalog.now(),
        last_processing_status = 'processing',
        last_processing_error = null
    where s.id = v_id
    returning s.*;
end;
$$;

create function public.hay_finish_scheduled_evaluation(
  p_schedule_id uuid, p_token uuid, p_status text, p_error text,
  p_next_at timestamptz
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_status not in ('failed', 'skipped', 'deferred') then
    raise exception 'INVALID_SCHEDULE_RESULT';
  end if;
  update public.hay_evaluation_schedules
  set claim_token = null,
      claim_expires_at = null,
      last_processing_status = p_status,
      last_processing_error = p_error,
      next_evaluation_at = case
        when p_status = 'deferred' then greatest(pg_catalog.now(), coalesce(p_next_at, pg_catalog.now()))
        when p_status = 'failed' then pg_catalog.now() + interval '6 hours'
        else pg_catalog.now() + interval '1 minute' * interval_minutes
      end
  where id = p_schedule_id and claim_token = p_token
    and claim_expires_at > pg_catalog.now();
  if not found then raise exception 'SCHEDULE_CLAIM_UNAVAILABLE'; end if;
end;
$$;

create function public.hay_complete_scheduled_alert_evaluation(
  p_schedule_id uuid, p_token uuid, p_subscription_updated_at timestamptz,
  p_is_pro boolean, p_pro_until timestamptz,
  p_run_id uuid, p_user_id uuid, p_field_id uuid, p_evaluated_at timestamptz,
  p_forecast_reference text, p_weather_snapshot jsonb, p_decision_snapshot jsonb,
  p_state_snapshot jsonb, p_resolve_event_ids uuid[], p_active_events jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_schedule public.hay_evaluation_schedules%rowtype;
  v_version timestamptz;
  v_result jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );
  select * into v_schedule from public.hay_evaluation_schedules
  where id = p_schedule_id and user_id = p_user_id and field_id = p_field_id
  for update;
  if not found or p_token is null or p_is_pro is null
    or v_schedule.claim_token is null or v_schedule.claim_expires_at is null
    or v_schedule.claim_token is distinct from p_token
    or v_schedule.claim_expires_at <= pg_catalog.now()
    or not v_schedule.enabled or v_schedule.billing_disabled
    or v_schedule.next_evaluation_at > pg_catalog.now()
    or v_schedule.interval_minutes <> (case when p_is_pro then 360 else 1440 end)
    or (v_schedule.last_evaluated_at is not null and
        v_schedule.last_evaluated_at + interval '1 minute' * v_schedule.interval_minutes > pg_catalog.now())
  then raise exception 'SCHEDULE_CLAIM_UNAVAILABLE'; end if;

  if not exists (
    select 1 from public.hay_fields f join auth.users u on u.id = f.user_id
    where f.id = p_field_id and f.user_id = p_user_id
      and f.archived_at is null and not u.is_anonymous
  ) then raise exception 'SCHEDULE_FIELD_INELIGIBLE'; end if;

  select s.updated_at into v_version
  from public.hay_subscriptions s where s.user_id = p_user_id
  for share;
  if v_version is distinct from p_subscription_updated_at then
    raise exception 'SCHEDULE_ENTITLEMENT_CHANGED';
  end if;
  if p_is_pro then
    if p_pro_until is null or p_pro_until <= pg_catalog.now() then
      raise exception 'SCHEDULE_ENTITLEMENT_CHANGED';
    end if;
  elsif p_field_id is distinct from (
    select f.id from public.hay_fields f
    where f.user_id = p_user_id and f.archived_at is null
    order by f.created_at, f.id limit 1
  ) then raise exception 'SCHEDULE_FIELD_INELIGIBLE'; end if;

  v_result := public.hay_complete_alert_evaluation(
    p_run_id, p_user_id, p_field_id, p_evaluated_at, p_forecast_reference,
    p_weather_snapshot, p_decision_snapshot, p_state_snapshot,
    p_resolve_event_ids, p_active_events
  );
  update public.hay_evaluation_schedules
  set last_evaluated_at = pg_catalog.now(),
      next_evaluation_at = pg_catalog.now() + interval '1 minute' * interval_minutes,
      claim_token = null, claim_expires_at = null,
      last_processing_status = 'completed', last_processing_error = null
  where id = p_schedule_id;
  return v_result;
end;
$$;

revoke all on function public.hay_prepare_evaluation_schedules(integer) from public, anon, authenticated;
revoke all on function public.hay_claim_due_evaluation() from public, anon, authenticated;
revoke all on function public.hay_finish_scheduled_evaluation(uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.hay_complete_scheduled_alert_evaluation(uuid, uuid, timestamptz, boolean, timestamptz, uuid, uuid, uuid, timestamptz, text, jsonb, jsonb, jsonb, uuid[], jsonb) from public, anon, authenticated;
grant execute on function public.hay_prepare_evaluation_schedules(integer) to service_role;
grant execute on function public.hay_claim_due_evaluation() to service_role;
grant execute on function public.hay_finish_scheduled_evaluation(uuid, uuid, text, text, timestamptz) to service_role;
grant execute on function public.hay_complete_scheduled_alert_evaluation(uuid, uuid, timestamptz, boolean, timestamptz, uuid, uuid, uuid, timestamptz, text, jsonb, jsonb, jsonb, uuid[], jsonb) to service_role;
