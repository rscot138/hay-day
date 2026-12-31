# P03 saved fields

## Status and migration

Saved fields are account-owned Hay Days records. The public anonymous forecast
continues to use the existing local-storage field and `/api/hay-decision`
contract.

The local migration
`supabase/migrations/20261230000200_hay_days_saved_fields.sql` adds the field
time zone and archive state, a retry key for guest import, and the billing
eligibility marker for evaluation schedules. Its service-role-only functions
serialize field creation per user, enforce the active-field limit, make guest
imports retry-safe, and archive fields without deleting them. This migration
was applied on 2026-12-31 to the dedicated Hay Days production project
(`vidysuscvevjjubkqyos`) with explicit approval. The remote migration history
confirms the P01, P05, and P08/P09 prerequisites and the P03 migration. The
push skipped Vault updates and did not deploy application code. No Cut Sheets
project was used.

The local CLI environment has no Docker or Podman runtime, so the migration
was not executed against a local PostgreSQL instance.

## Field access

- Free accounts can actively use the oldest non-archived field. Later fields
  remain visible but locked until the account upgrades or those fields are
  archived.
- Pro accounts can use all non-archived fields; no fixed Pro field cap is
  imposed.
- A downgrade does not delete fields or change their settings. It locks excess
  fields and disables their scheduled evaluations. An upgrade restores only
  schedules that were disabled by billing eligibility; user-disabled and
  archived schedules stay disabled.
- Archiving is a soft archive. Its evaluation schedule is disabled, and alert
  and notification history is retained.
- Alert evaluation checks active-field status and Free eligibility directly,
  so a stale scheduler call cannot evaluate an archived or locked field.
- Field ownership comes from the authenticated Supabase user. Public request
  bodies cannot set an owner or tier. The server verifies entitlement before
  writes and fails closed if entitlement cannot be verified.

## Guest import and saved-field UI

Opening Saved fields in the forecast page requests the account-only
`/api/fields` routes. A guest field is kept in local storage until the server
confirms import. A stable local migration key makes retries idempotent. If a
field with the same location already exists, its settings are never silently
overwritten; mismatching guest settings remain on the device until the user
chooses what to save. A Free field-limit conflict also leaves local data intact.

The saved-field workspace is loaded on demand, so its authenticated field
management code is not part of the anonymous forecast client bundle. Stripe
secrets, the service-role client, and entitlement queries remain server-only.
The production client chunk scan found no Stripe server-module names or secret
environment identifiers.

## Pro overview

The authenticated Pro overview requests one forecast per active field through
the field-specific server route. Requests are independent: a failed field
shows a Recheck action without hiding successful results. Ordering uses the
existing HayDecision recommendation, best-window confidence, and rain metrics;
it does not implement a separate weather or hay-decision engine.

## P03 acceptance verification

The production migration added `timezone`, `archived_at`, and
`guest_migration_key` to `hay_fields`, plus `billing_disabled` to
`hay_evaluation_schedules`. The expected field and schedule indexes,
constraints, and active RLS policies are present. The create and archive RPCs
are executable by `service_role` only; they are not executable by `anon` or
`authenticated`.

Before and after the migration, the field, schedule, alert, subscription, and
Stripe event tables contained zero rows. Synthetic auth users and field
fixtures were used only in isolated acceptance checks; transactional fixtures
were rolled back, and the temporary concurrency-test user was deleted. A
post-test check confirmed there are no remaining P03 test users or saved-field,
schedule, alert, subscription, or Stripe-event rows.

The following remote database scenarios passed:

- Free field creation, second-field rejection, Pro multi-field creation, and
  rejection of a guest import over the Free limit.
- Guest import retry idempotency, equivalent-location deduplication when
  settings differ, and preservation of the already-saved settings.
- Concurrent Free creation: exactly one of two simultaneous attempts created
  a field; the other received `FIELD_LIMIT_REACHED`.
- Repeated archive was idempotent and disabled the field's evaluation
  schedule.
- Authenticated RLS allowed reading the user's own field and prevented reading
  or updating another user's field.

New RPC ACLs are correctly restricted. Two pre-existing trigger functions,
`hay_set_updated_at` and `hay_validate_evaluation_schedule`, still report
`EXECUTE` grants to `anon` and `authenticated` despite their migrations
revoking from `PUBLIC`. They are PostgreSQL trigger-returning functions and
cannot be invoked directly as ordinary SQL functions, so this did not block
P03 acceptance; removing the explicit role grants remains a separate
hardening follow-up.

The local automated suites passed: 41 tests across auth (5), billing (7),
fields (6), forecasts (5), and alerts (18), plus typecheck. Lint passed for the
P03-owned files. Linting the modified decision page also reports existing
React purity/effect violations in unchanged forecast code; the production
build had passed after stopping the development server, with existing Edge
Runtime deprecation warnings.

This was not a full authenticated browser or live Stripe lifecycle run.
Billing cadence transition rules passed unit tests, and the user previously
reported a successful Stripe test-mode monthly subscription/webhook, but
upgrade/downgrade webhook transitions and hosted Stripe test-key configuration
were not independently exercised here. Existing alert/notification history
was empty, so retention of populated history could not be demonstrated.
Guest local-storage retention, stale scheduler calls against archived/locked
fields, anonymous browser forecast behavior, and Pro overview UI behavior
remain browser-level acceptance checks. No application deployment occurred.

Run:

```text
npm run test:fields
npm run typecheck
```

`npm run test:fields` covers field validation, Free eligibility selection,
recommendation ranking, and schedule downgrade/upgrade rules. The automated
tests do not replace authenticated browser acceptance testing.
