create type public.hay_alert_evaluation_run_status as enum (
  'running',
  'completed',
  'skipped',
  'failed'
);

create type public.hay_alert_evaluation_run_outcome as enum (
  'no_event',
  'event_detected',
  'alerts_disabled',
  'no_supported_alert_types',
  'missing_coordinates',
  'failed'
);

create table public.hay_alert_evaluation_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  field_id uuid references public.hay_fields(id) on delete set null,
  status public.hay_alert_evaluation_run_status not null default 'running',
  outcome public.hay_alert_evaluation_run_outcome,
  forecast_reference text,
  weather_snapshot jsonb,
  decision_snapshot jsonb,
  state_snapshot jsonb,
  error_details text,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint hay_alert_evaluation_runs_terminal_state_check
    check (
      (status = 'running' and outcome is null and completed_at is null)
      or (
        status = 'completed'
        and outcome is not null
        and outcome in ('no_event', 'event_detected')
        and completed_at is not null
      )
      or (
        status = 'skipped'
        and outcome is not null
        and outcome in ('alerts_disabled', 'no_supported_alert_types', 'missing_coordinates')
        and completed_at is not null
      )
      or (
        status = 'failed'
        and outcome is not null
        and outcome = 'failed'
        and completed_at is not null
        and error_details is not null
      )
    )
);

comment on table public.hay_alert_evaluation_runs is
  'One row per P05 evaluation attempt, including no-event, skipped, and failed attempts. This is separate from alert event lifecycle and delivery history.';
comment on column public.hay_alert_evaluation_runs.weather_snapshot is
  'Compact normalized weather metadata and recent-rain summary; does not duplicate the full hourly forecast.';
comment on column public.hay_alert_evaluation_runs.decision_snapshot is
  'Compact authoritative decision evidence without debug candidate traces or a duplicate hourly forecast.';
comment on column public.hay_alert_evaluation_runs.state_snapshot is
  'Latest valid summarized opportunity state. Failed or incomplete forecasts must not overwrite this state.';
comment on column public.hay_alert_evaluation_runs.error_details is
  'Sanitized diagnostic code/message only; never store provider credentials, tokens, or raw request payloads.';

alter table public.hay_alert_evaluation_runs enable row level security;

create policy "Hay alert evaluation runs: users can view own runs"
on public.hay_alert_evaluation_runs
for select
to authenticated
using ((select auth.uid()) = user_id);

create index hay_alert_evaluation_runs_user_field_time_idx
  on public.hay_alert_evaluation_runs(user_id, field_id, started_at desc);
create index hay_alert_evaluation_runs_latest_state_idx
  on public.hay_alert_evaluation_runs(user_id, field_id, completed_at desc)
  where status = 'completed' and state_snapshot is not null;

insert into public.hay_alert_types (alert_type, description)
values
  ('favorable_window_developing', 'A meaningful haymaking opportunity is emerging.'),
  ('favorable_window_deteriorating', 'A previously identified haymaking opportunity is materially worsening.')
on conflict (alert_type) do nothing;

create or replace function public.hay_complete_alert_evaluation(
  p_run_id uuid,
  p_user_id uuid,
  p_field_id uuid,
  p_evaluated_at timestamptz,
  p_forecast_reference text,
  p_weather_snapshot jsonb,
  p_decision_snapshot jsonb,
  p_state_snapshot jsonb,
  p_resolve_event_ids uuid[],
  p_active_events jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_run public.hay_alert_evaluation_runs%rowtype;
  v_item jsonb;
  v_alert_type text;
  v_event_identifier text;
  v_conditions jsonb;
  v_notify boolean;
  v_existing_id uuid;
  v_occurrence_id uuid;
  v_inserted boolean;
  v_notification_created boolean;
  v_event_count integer := 0;
  v_notification_count integer := 0;
  v_created_events jsonb := '[]'::jsonb;
  v_is_stale boolean := false;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || ':' || p_field_id::text, 0)
  );

  if not exists (
    select 1
    from public.hay_fields
    where id = p_field_id and user_id = p_user_id
  ) then
    raise exception 'Alert evaluation field not found for user';
  end if;

  select *
  into v_run
  from public.hay_alert_evaluation_runs
  where id = p_run_id
    and user_id = p_user_id
    and field_id = p_field_id
    and status = 'running'
  for update;

  if not found then
    raise exception 'Alert evaluation run is not available for completion';
  end if;

  select exists (
    select 1
    from public.hay_alert_evaluation_runs
    where user_id = p_user_id
      and field_id = p_field_id
      and status = 'completed'
      and nullif(state_snapshot ->> 'evaluatedAt', '')::timestamptz > p_evaluated_at
  )
  into v_is_stale;

  if v_is_stale then
    update public.hay_alert_evaluation_runs
    set status = 'completed',
        outcome = 'no_event',
        forecast_reference = p_forecast_reference,
        weather_snapshot = p_weather_snapshot,
        decision_snapshot = p_decision_snapshot,
        completed_at = pg_catalog.now()
    where id = p_run_id;

    return pg_catalog.jsonb_build_object(
      'outcome', 'no_event',
      'stale', true,
      'createdEvents', '[]'::jsonb,
      'notificationCount', 0
    );
  end if;

  update public.hay_alert_evaluations
  set status = 'resolved',
      resolved_at = pg_catalog.now()
  where id = any(coalesce(p_resolve_event_ids, '{}'::uuid[]))
    and user_id = p_user_id
    and field_id = p_field_id
    and status = 'active';

  for v_item in
    select value
    from pg_catalog.jsonb_array_elements(coalesce(p_active_events, '[]'::jsonb))
  loop
    v_alert_type := v_item ->> 'alertType';
    v_event_identifier := v_item ->> 'eventIdentifier';
    v_conditions := v_item -> 'conditions';
    v_notify := coalesce((v_item ->> 'notify')::boolean, false);

    if v_alert_type is null or pg_catalog.btrim(v_alert_type) = ''
      or v_event_identifier is null or pg_catalog.btrim(v_event_identifier) = ''
      or v_conditions is null
    then
      raise exception 'Invalid alert event payload';
    end if;

    if not exists (
      select 1
      from public.hay_alert_types
      where alert_type = v_alert_type and enabled
    ) then
      raise exception 'Alert type is not enabled in the catalog';
    end if;

    select id, occurrence_id
    into v_existing_id, v_occurrence_id
    from public.hay_alert_evaluations
    where user_id = p_user_id
      and field_id = p_field_id
      and alert_type = v_alert_type
      and event_identifier = v_event_identifier
      and status = 'active'
    for update;

    v_inserted := false;
    v_notification_created := false;

    if found then
      update public.hay_alert_evaluations
      set conditions = v_conditions,
          evaluated_at = p_evaluated_at
      where id = v_existing_id
        and evaluated_at <= p_evaluated_at;
    else
      insert into public.hay_alert_evaluations (
        user_id,
        field_id,
        alert_type,
        event_identifier,
        status,
        conditions,
        evaluated_at
      )
      values (
        p_user_id,
        p_field_id,
        v_alert_type,
        v_event_identifier,
        'active',
        v_conditions,
        p_evaluated_at
      )
      returning id, occurrence_id
      into v_existing_id, v_occurrence_id;

      v_inserted := true;
      v_event_count := v_event_count + 1;

      if v_notify and exists (
        select 1
        from public.hay_alert_preferences pref
        where pref.user_id = p_user_id
          and pref.field_id = p_field_id
          and pref.enabled
          and 'email' = any(pref.delivery_channels)
          and v_alert_type = any(pref.alert_types)
      ) then
        insert into public.hay_alert_history (
          evaluation_id,
          occurrence_id,
          user_id,
          field_id,
          alert_type,
          event_identifier,
          notification_key
        )
        values (
          v_existing_id,
          v_occurrence_id,
          p_user_id,
          p_field_id,
          v_alert_type,
          v_event_identifier,
          'hay-alert:' || v_occurrence_id::text
        );

        v_notification_created := true;
        v_notification_count := v_notification_count + 1;
      end if;
    end if;

    if v_inserted then
      v_created_events := v_created_events || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'evaluationId', v_existing_id,
          'occurrenceId', v_occurrence_id,
          'alertType', v_alert_type,
          'eventIdentifier', v_event_identifier,
          'notificationPending', v_notification_created
        )
      );
    end if;
  end loop;

  update public.hay_alert_evaluation_runs
  set status = 'completed',
      outcome = case
        when v_event_count > 0 then 'event_detected'::public.hay_alert_evaluation_run_outcome
        else 'no_event'::public.hay_alert_evaluation_run_outcome
      end,
      forecast_reference = p_forecast_reference,
      weather_snapshot = p_weather_snapshot,
      decision_snapshot = p_decision_snapshot,
      state_snapshot = p_state_snapshot,
      completed_at = pg_catalog.now()
  where id = p_run_id;

  return pg_catalog.jsonb_build_object(
    'outcome', case when v_event_count > 0 then 'event_detected' else 'no_event' end,
    'stale', false,
    'createdEvents', v_created_events,
    'notificationCount', v_notification_count
  );
end;
$$;

revoke all on function public.hay_complete_alert_evaluation(
  uuid, uuid, uuid, timestamptz, text, jsonb, jsonb, jsonb, uuid[], jsonb
) from public, anon, authenticated;

grant execute on function public.hay_complete_alert_evaluation(
  uuid, uuid, uuid, timestamptz, text, jsonb, jsonb, jsonb, uuid[], jsonb
) to service_role;
