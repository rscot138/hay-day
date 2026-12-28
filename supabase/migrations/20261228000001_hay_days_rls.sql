alter table public.hay_profiles enable row level security;
alter table public.hay_fields enable row level security;
alter table public.hay_forecast_runs enable row level security;
alter table public.hay_subscriptions enable row level security;

create policy "Hay profiles: users can view own profile"
on public.hay_profiles
for select
to authenticated
using ((select auth.uid()) = id);

create policy "Hay profiles: users can update own profile"
on public.hay_profiles
for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create policy "Hay fields: users can view own fields"
on public.hay_fields
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Hay fields: users can insert own fields"
on public.hay_fields
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Hay fields: users can update own fields"
on public.hay_fields
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Hay fields: users can delete own fields"
on public.hay_fields
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "Hay forecast runs: users can view own runs"
on public.hay_forecast_runs
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Hay forecast runs: users can create own runs"
on public.hay_forecast_runs
for insert
to authenticated
with check (
  (select auth.uid()) = user_id
  and (
    field_id is null
    or exists (
      select 1
      from public.hay_fields
      where hay_fields.id = hay_forecast_runs.field_id
        and hay_fields.user_id = (select auth.uid())
    )
  )
);

create policy "Hay subscriptions: users can view own subscription"
on public.hay_subscriptions
for select
to authenticated
using ((select auth.uid()) = user_id);

-- No user INSERT, UPDATE, or DELETE policies are provided for subscriptions.
-- Subscription state must be changed only by trusted server/webhook code using
-- the service role key or an equivalent elevated database role.
