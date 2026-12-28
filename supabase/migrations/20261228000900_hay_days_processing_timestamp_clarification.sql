comment on column public.hay_forecast_runs.processed_at is
  'Terminal completion timestamp. It is set when processing reaches a successful processed or failed terminal state, not only for successful runs.';

comment on column public.hay_forecast_runs.error_details is
  'Sanitized, operator-safe error detail for failed terminal processing. Must not include secrets or raw provider credentials.';
