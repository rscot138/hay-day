create table public.hay_evaluation_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  field_id uuid not null references public.hay_fields(id) on delete cascade,
  enabled boolean not null default true,
  interval_minutes integer not null
    check (interval_minutes in (360, 1440)),
  last_evaluated_at timestamptz,
  next_evaluation_at timestamptz not null,
  last_entitlement_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, field_id)
);

comment on table public.hay_evaluation_schedules is
  'Minimal server-maintained due state for Hay Days alert evaluations. One row per user field.';

alter table public.hay_evaluation_schedules enable row level security;

create policy "Hay evaluation schedules: users can view own schedules"
on public.hay_evaluation_schedules
for select
to authenticated
using ((select auth.uid()) = user_id);

create trigger hay_evaluation_schedules_set_updated_at
before update on public.hay_evaluation_schedules
for each row execute function public.hay_set_updated_at();

create index hay_evaluation_schedules_due_idx
  on public.hay_evaluation_schedules(next_evaluation_at, user_id)
  where enabled;

create index hay_evaluation_schedules_field_idx
  on public.hay_evaluation_schedules(field_id);
