# Hay Days Supabase setup

## Architecture decision

Hay Days must use a dedicated Supabase project, separate from the Homestead
Commerce/Cut Sheets project. Hay Days authentication, users, subscriptions,
storage, and application data must not be connected to or migrated into the Cut
Sheets project.

The existing Homestead Commerce organization may be reused if the Supabase
organization supports the desired billing and access model, but the project
itself must be created separately. Do not modify the Cut Sheets project as part
of Hay Days setup.

No production project, database, DNS, secrets, or deployment settings should be
created or changed by this repository work. Production setup requires explicit
approval.

## Local project

This repository contains a Hay Days-specific Supabase CLI configuration and
migrations under [../supabase](../supabase). The `project_id` in
`supabase/config.toml` is a local identifier and is not the Supabase project ref
of a hosted project.

1. Install the Supabase CLI and Docker.
2. From the repository root, run `supabase start`.
3. Apply local migrations with `supabase db reset`.
4. Start the Next.js app with `npm run dev`.

To connect a local checkout to an approved hosted project:

1. Create the Hay Days project in the Supabase dashboard or through an approved
   Supabase organization workflow.
2. Record the project ref without sharing or committing any secret values.
3. Run `supabase link --project-ref <hay-days-project-ref>`.
4. Review `supabase db diff --linked` or the migration files before applying
   anything.
5. Apply migrations only after explicit approval for the target environment.

Do not run `supabase link` against Cut Sheets or any shared project.

## Schema

The initial migrations create:

- `hay_profiles`: one profile per Supabase Auth user.
- `hay_fields`: user-owned field settings and coordinates.
- `hay_forecast_runs`: user forecast requests and protected weather/decision
  snapshots.
- `hay_subscriptions`: Hay Days-only subscription state intended for trusted
  server/webhook updates.
- `hay_evaluation_schedules`: server-maintained due state for field evaluations.
- `hay_alert_preferences`: user/field alert settings.
- `hay_alert_evaluations`: trusted condition evaluations separated from forecast
  retrieval and email delivery.
- `hay_alert_evaluation_runs`: one persisted row per evaluation attempt,
  including no-event, skipped, and failed outcomes.
- `hay_alert_history`: trusted notification and delivery outcomes.
- `hay_alert_types`: server-maintained alert type catalog.
- `hay_stripe_events`: Stripe webhook event ledger for safe retries.

The saved-field extension is documented in
[SAVED_FIELDS.md](./SAVED_FIELDS.md). Its migration adds time-zone and soft
archive state to `hay_fields`, plus retry-safe guest import and schedule
eligibility controls.

The core migration includes constraints and indexes. The RLS migration enables
RLS on all four tables and grants authenticated users access only to their own
rows. Subscription insert/update/delete policies are intentionally omitted;
trusted server code must perform those writes using an elevated role.

Forecast runs, alert evaluations/history, schedules, and Stripe events use
additional RLS and trust boundaries documented below.

The auth trigger creates a profile after a new Auth user is created. The
application and migrations must use the dedicated Hay Days Auth service; no
Cut Sheets user or auth data is assumed or copied.

Before expanding the schema, review:

- forecast retention and snapshot PII;
- field/farm ownership models;
- Stripe-to-user reconciliation;
- deletion and export requirements;
- whether forecast runs should be inserted from the browser or only by trusted
  server code.

## Environment variables

Copy `.env.example` to `.env.local` for local development.

### Browser/public

- `NEXT_PUBLIC_SUPABASE_URL`: URL of the **Hay Days** Supabase project.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Hay Days publishable/anon key.
- `NEXT_PUBLIC_SITE_URL`: optional canonical application origin used to create
  site links. Set it to `https://haydays.app` in Vercel Production; local
  development can use `http://localhost:3000`. Production auth callbacks use
  the canonical Hay Days domain independently of this setting.
- `NEXT_PUBLIC_POSTHOG_KEY`: optional Hay Days PostHog key override.
- `NEXT_PUBLIC_POSTHOG_HOST`: optional Hay Days PostHog host override.
- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`: Hay Days Stripe publishable key, when
  the Stripe integration is implemented.
- `NEXT_PUBLIC_PRESENTING_PARTNER_ENABLED`: existing presenting-partner flag.

Public variables are visible to every browser. Never put a Supabase service-role
key or Stripe secret in a `NEXT_PUBLIC_*` variable.

The authentication implementation uses only the Hay Days public anon key with
Supabase Auth and user-scoped RLS. It does not use the service-role key for
sign-in, profile reads, or account access. See
[AUTHENTICATION.md](./AUTHENTICATION.md) for dashboard setup and flow checks.

### Server-only

- `SUPABASE_SERVICE_ROLE_KEY`: Hay Days service-role key, used only by trusted
  server code.
- `GOOGLE_GEOCODE_KEY`: Google geocoding server key.
- `STRIPE_SECRET_KEY`: Hay Days Stripe secret key.
- `STRIPE_WEBHOOK_SECRET`: Hay Days Stripe webhook signing secret.
- `STRIPE_MONTHLY_PRICE_ID`: Hay Days test/live monthly recurring Price ID.
- `STRIPE_ANNUAL_PRICE_ID`: Hay Days test/live annual recurring Price ID.
- `STRIPE_TRIAL_PRO_ENABLED`: set `true` only when a legitimate Stripe trial
  is configured and trialing users should receive Pro.

Server-only variables must be configured in the Hay Days Vercel project or
another approved Hay Days deployment environment. They must not be committed.

## Stripe and webhooks

No Stripe resources or webhook endpoints should be shared with Cut Sheets.
Create or reuse Hay Days-specific Stripe products, prices, and webhook
configuration. Trusted webhook code should update
`public.hay_subscriptions` for the matching Hay Days Auth user.

Use Stripe test credentials for local and preview environments. Production
credentials require approval and secure environment configuration.

See [STRIPE_INTEGRATION.md](./STRIPE_INTEGRATION.md) for required Stripe
products, prices, webhook events, Customer Portal setup, test-mode flow, and
the failed-payment period-end policy.

## RLS and service-role guidance

- Browser code should use the anon/publishable key.
- RLS is defense-in-depth; application authorization must still be explicit.
- Only trusted server code should use the service-role key.
- A service-role key bypasses RLS and must never be shipped to the browser.
- Subscription state should not be writable from browser policies.
- Authenticated users may read their own forecast history but have no forecast
  insert, update, or delete policies. Trusted server/service-role code creates
  forecast runs and writes processing state. This prevents an authenticated
  browser client from forging `source = 'system'` alert evaluations.
- The separate `hay_evaluation_schedules` table has authenticated read-only
  RLS. Schedule creation and updates are trusted-server operations.
- Saved-field archival is soft: schedules are disabled, while field-linked
  notification and evaluation history remains available to the owning user.
- Authenticated users can read their own alert preferences and alert
  evaluations/history, but evaluations and history have no client write
  policies. Alert history and evaluation writes belong to trusted server
  operations.
- Deleting a field sets historical alert evaluation and alert history field
  references to NULL. The user ID and alert/event/occurrence/notification
  identifiers and delivery details remain, so field deletion does not erase
  notification history. RLS continues to scope retained records to the owning
  user. Active-event uniqueness is not expected to apply to future evaluations
  for a deleted field.
- `hay_alert_preferences` is user-managed and field ownership is enforced by
  RLS and a trigger. Alert type names are text values so future alert types do
  not require enum migrations.
- `hay_alert_types` is readable by authenticated users but has no authenticated
  INSERT, UPDATE, or DELETE policies. Trusted server operations control the
  catalog. The alert preference trigger validates enabled names against enabled
  catalog rows, rejects blanks/duplicates, and prevents users from defining
  supported types.
- `hay_stripe_events` is enabled for RLS but has no authenticated policies;
  only trusted webhook code may read or write the ledger.
- Before a migration is applied, review the service-role and Auth trigger owner
  behavior in the target Supabase environment.

## Run processing and scheduling migrations

Apply migrations only to the dedicated Hay Days project and only with approval
for the target environment. Existing migrations must remain unchanged once
applied; later work should add a higher timestamped migration.

Local:

```sh
supabase start
supabase db reset
```

Approved hosted environment:

```sh
supabase link --project-ref <hay-days-project-ref>
supabase db diff --linked
supabase db push
```

Do not run these commands against the Cut Sheets project. The final `db push`
is a production-affecting operation and requires explicit approval.

The new migrations add:

- forecast processing status, received/processed timestamps, sanitized error
  details, and user/system source classification;
- server-maintained evaluation schedules with 360-minute (Pro) or 1440-minute
  (Free) intervals;
- partial unique indexes for non-null Stripe customer and subscription IDs;
- removal of the authenticated forecast-run insert policy.
- alert preferences, trusted alert evaluations, and trusted notification/delivery
  history;
- a Hay Days Stripe webhook event ledger.
- a separate P05 evaluation-run ledger and transactional alert transition RPC
  (see [ALERT_EVALUATION.md](./ALERT_EVALUATION.md)); this migration is not
  currently applied to the hosted project.

### Forecast processing timestamps

`hay_forecast_runs.processed_at` is a terminal timestamp: it is set for both
successful `processed` runs and terminal `failed` runs. It is not a success-only
timestamp. `received_at` is the trusted worker receipt time. `status =
'processing'` has receipt data and no terminal timestamp; `failed` must include
sanitized `error_details`.

### Alert lifecycle

Forecast retrieval, alert evaluation, and email delivery are separate stages:

1. trusted scheduler/server code retrieves or creates forecast data;
2. trusted evaluation code creates or updates `hay_alert_evaluations`;
3. trusted delivery code creates or updates `hay_alert_history` and invokes the
   email provider.

`alert_type` and `event_identifier` are stable text identifiers rather than a
closed enum, allowing future types without substantial schema changes.
`occurrence_id` identifies one lifecycle occurrence. An unchanged active
condition is unique by field, alert type, and event identifier through a partial
unique index, preventing repeated evaluation records for that active condition.
Notification keys should be occurrence-derived and are unique, preventing a retry
from creating duplicate delivery records.

When an alert resolves, P05 trusted evaluation code must transition the
evaluation to `resolved` and set `resolved_at` in the same server operation.
This is required before a later recurrence can create a new occurrence.
Keeping an unchanged active condition in `active` state prevents duplicate
evaluation records, while resolution releases that active event so a later
recurrence has a distinct `occurrence_id` and notification lifecycle.
Suppressed evaluations should use the same resolved lifecycle where
applicable.

Alert history records provider message IDs, attempts, sent/delivery timestamps,
delivery status, and sanitized errors. Email delivery should be idempotent using
the unique `notification_key` and provider/deployment retry controls.

### P06 email delivery deduplication contract

The future email implementation should:

1. Generate a deterministic `notification_key` from the stable alert occurrence
   (and delivery channel/provider variant if those are legitimately different).
2. Claim/create the `hay_alert_history` notification record before attempting
   email delivery, using the unique notification key so concurrent/retried
   workers cannot create duplicate records.
3. Use the provider's supported idempotency key/API mechanism where available,
   with the same occurrence-derived key as the database claim.
4. Treat ambiguous delivery outcomes (timeout, unknown provider response,
   uncertain enqueue state) as unresolved/retriable, and reconcile provider
   status before sending again. Do not blindly resend based only on a local
   timeout or uncertain outcome.
5. Record provider message IDs and sanitized delivery outcomes, and avoid
   exposing provider secrets or raw payloads in `error_details`.

### Stripe webhook idempotency

`hay_stripe_events.stripe_event_id` is unique. Trusted webhook code should:

1. attempt receipt insertion for the Stripe event ID;
2. use a conflict/no-op result for duplicate deliveries;
3. claim only `received` or retryable `failed` events as `processing`;
4. perform one subscription update transactionally or with provider-event
   reconciliation;
5. mark the event `processed` or `failed` with terminal `processed_at`;
6. retry failed events using the ledger rather than processing a duplicate event
   blindly.

Unique event ID storage plus the processing state prevents duplicate webhook
delivery from creating duplicate subscription effects when trusted application
code enforces claim and reconciliation rules.

### Scheduling and entitlement

The scheduler should operate on `hay_evaluation_schedules`, filtering:

```sql
where enabled
  and next_evaluation_at <= now()
order by next_evaluation_at
limit 100;
```

The partial due index supports this without scanning forecast-run history.
Trusted server code should lock/claim due rows, run the evaluation, and advance
`next_evaluation_at` only after the server records the outcome. Alert forecast
rows should be inserted with `source = 'system'` using a trusted role.

Entitlement must be determined server-side. The scheduler should not trust a
client tier or subscription status. It should read the dedicated Hay Days
`hay_subscriptions` row and verify its provider subscription/customer IDs and
server-controlled status/period fields. It should then:

1. Confirm the row belongs to the current Hay Days Auth user.
2. Treat the Stripe status as current only when the server has synchronized it
   and it is an entitled status (initially `active` or `trialing`; add others
   only after product approval).
3. Map Hay Days's server-configured Stripe price/product IDs to Pro. IDs must
   be allowlisted in server configuration or a server-managed mapping; they
   must not be accepted from client input.
4. Default everything else to Free.
5. Set the schedule interval to 360 minutes for Pro and 1440 minutes for Free,
   and update `last_entitlement_checked_at`.

Provider webhooks or another approved server synchronization job should maintain
`hay_subscriptions`; application code must not accept client-provided entitlement
claims. The exact Stripe price/product IDs and whether grace periods apply are
product and integration decisions and should be configured before Stripe
application integration.

## Cut Sheets boundary

Do not copy Cut Sheets database objects or secrets into Hay Days. Do not add
Hay Days tables, functions, policies, or migrations to the Cut Sheets project.
Any reusable organizational convention should be recorded here, not shared at
the database object level.
