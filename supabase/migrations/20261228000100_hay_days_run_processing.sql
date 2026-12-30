create type public.hay_forecast_run_status as enum (
  'pending',
  'received',
  'processing',
  'processed',
  'failed'
);

create type public.hay_forecast_run_source as enum ('user', 'system');

alter table public.hay_forecast_runs
  add column status public.hay_forecast_run_status not null default 'pending',
  add column source public.hay_forecast_run_source not null default 'user',
  add column received_at timestamptz,
  add column processed_at timestamptz,
  add column error_details text;

alter table public.hay_forecast_runs
  add constraint hay_forecast_runs_processed_times_check
    check (
      (received_at is null or processed_at is null or processed_at >= received_at)
      and (status = 'processed') = (processed_at is not null)
    );

comment on column public.hay_forecast_runs.status is
  'Trusted processing state. Client policies must not permit direct writes.';
comment on column public.hay_forecast_runs.received_at is
  'Timestamp when a trusted worker/server received the forecast run.';
comment on column public.hay_forecast_runs.processed_at is
  'Timestamp when processing completed successfully. Processing failures use error_details.';
comment on column public.hay_forecast_runs.error_details is
  'Sanitized, operator-safe error detail. Must not include secrets or raw provider credentials.';
comment on column public.hay_forecast_runs.source is
  'user = on-demand/history initiated by authenticated application code; system = trusted alert evaluation.';

create index hay_forecast_runs_status_requested_at_idx
  on public.hay_forecast_runs(status, requested_at desc);
create index hay_forecast_runs_source_requested_at_idx
  on public.hay_forecast_runs(source, requested_at desc);
