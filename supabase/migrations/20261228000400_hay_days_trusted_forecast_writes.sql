drop policy if exists "Hay forecast runs: users can create own runs"
  on public.hay_forecast_runs;

comment on table public.hay_forecast_runs is
  'Protected Hay Days forecast history. Authenticated users may read only their own rows. Inserts and processing updates are restricted to trusted server/service-role operations; clients have no INSERT/UPDATE/DELETE policies.';

comment on column public.hay_forecast_runs.source is
  'user = on-demand/history initiated through trusted application code; system = server-created alert evaluation. Clients cannot forge source or rows.';
