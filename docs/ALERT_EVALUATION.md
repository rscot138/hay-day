# P05 alert evaluation engine

## Status and boundaries

The P05 engine is a server-side module. It adds no public route and no HTTP
request is needed when a future scheduler invokes it. Import
`evaluateHayFieldAlerts` from `app/lib/server/alert-service.ts`:

```ts
import { evaluateHayFieldAlerts } from "@/app/lib/server/alert-service";
```

`evaluateHayFieldAlerts`
accepts a trusted Hay Days `userId` and `fieldId`, verifies field ownership,
loads saved preferences/catalog entries, and delegates forecast work to the
shared P04 `runHayForecast` service.

The module uses the Hay Days Supabase service-role key only in server-side
repository code. The function must only be invoked by trusted server
infrastructure after it derives the user ID from verified server context; never
pass client-provided user IDs, field ownership, alert type lists, or preferences
through a public endpoint.

The new migration
`supabase/migrations/20261229000000_hay_days_alert_engine.sql` is not applied
to the hosted database. It creates the evaluation-run ledger, adds the two P05
alert types to the server-controlled catalog, and installs the transactional
completion function. Apply it only to an approved target after reviewing it.

## Alert rules

Rules consume existing `HayDecision` fields; they do not recalculate hay
drying, weather risk, or recommendations.

### Favorable window developing

A window is eligible when the existing `bestWindow.exists` is true, its
confidence is `medium` or `high`, its start/end timestamps are valid, and
decision score/rain metrics are finite. A first eligible opportunity, a
recovery, or a genuinely distinct opportunity can create a developing event.

### Favorable window deteriorating

An eligible opportunity materially deteriorates if:

- the existing decision no longer has a qualified best window; or
- the existing decision score falls by at least 15 points; or
- the existing curing-window maximum precipitation probability rises by at
  least 20 percentage points.

These are centralized in `ALERT_RULE_THRESHOLDS`. A repeated deterioration
remains one active event. Recovery requires a qualified window whose score and
rain probability are both back within those limits of the opportunity's saved
baseline.

No separate drying model, alternative recommendation thresholds, or other
weather provider is used. Because P04 currently returns one `bestWindow`, P05
tracks the best opportunity only; it cannot enumerate and independently track
multiple distinct viable windows in one forecast. If product requirements later
need multiple concurrent windows, the smallest extension is for P04 to expose
the decision engine's already-validated candidate windows, with confidence and
existing evidence, rather than recalculating candidates in the alert engine.

## Stable events and transitions

An event identifier is based on field, harvest method, and the opportunity's
local start date using the provider timezone. It never uses the forecast
generation timestamp. When a new best window is within 30 hours of the previous
window for the same harvest method, it is treated as the same opportunity. This
covers overlapping/adjacent daily candidate windows despite forecast movement.
A window shift beyond that tolerance is treated as the old opportunity
deteriorating and a distinct opportunity developing.

The previous successful `hay_alert_evaluation_runs.state_snapshot` holds the
last valid opportunity state and baseline. Failed/incomplete forecasts create a
failed run but never replace that snapshot. If an opportunity recovers after
deteriorating, its prior event is resolved and the new developing event gets a
new occurrence ID, even when it reuses the same stable event identifier.

## Persistence, retries, and security

- Every valid invocation creates a `hay_alert_evaluation_runs` row. Successful
  runs record `event_detected` or `no_event`; ineligible invocations are
  `skipped`; failures are `failed`.
- `hay_alert_evaluations` stores active/resolved condition events. They are
  distinct from individual evaluation attempts and email delivery history.
- `hay_alert_history` is created only for a newly inserted event with a current
  enabled preference. Its database-generated occurrence ID forms the unique
  deterministic key `hay-alert:<occurrence-id>`. Its initial delivery status
  remains `pending`; P05 never marks delivery as sent or delivered.
- The P05 completion RPC serializes transitions per user/field with a
  transaction-scoped advisory lock. It resolves/upserts evaluations, creates
  notification-ready rows, and completes the evaluation run atomically.
- Existing unique constraints on active field/type/event and notification key
  remain defense-in-depth. Duplicate calls observing an active event update
  its latest conditions but do not create another occurrence or notification.
- The RPC rechecks that requested alert types are enabled in the catalog and
  currently selected by an enabled saved preference with the `email` delivery
  channel before creating a notification row.
- Authenticated users can read their own evaluation runs/events/history but
  have no client write policies. Trusted server code uses the service role.
- A newer completed forecast state wins over a stale concurrent evaluation.

## Preferences and eligibility

The engine reads `hay_alert_preferences` and `hay_alert_types` from Supabase.
If preferences are absent or globally disabled, it records a skipped run
without fetching weather. If no implemented P05 types are enabled in the
catalog, it similarly skips. It tracks implemented event state for a globally
enabled preference, but only creates notification-ready history for alert types
selected in the persisted preference. No user-submitted tier or subscription
data participates.

## Failure behavior

Missing/foreign fields are reported identically as not found. Missing field
coordinates skip evaluation. Forecast errors, malformed/incomplete forecast
data, and persistence failures never create favorable events. Failed evaluation
rows store only a sanitized error code/message; the full raw error is not
written to the database. A database failure in the atomic completion function
rolls back the run completion and all associated event/history changes.

## P07 invocation

Future Node scheduler/server code should import and call:

```ts
await evaluateHayFieldAlerts({ userId, fieldId });
```

P07 remains responsible for due-schedule selection and cadence. It must supply
an authenticated/verified user ID from trusted server context. P05 does not
create a cron route or service endpoint and does not change subscription
entitlement behavior.

The saved-field integration limits Free accounts to the oldest active field
for evaluation eligibility. Additional active fields are locked and their
schedules are marked billing-disabled on downgrade; a later Pro upgrade
restores only schedules disabled for this reason. Archiving disables that
field's schedule without deleting its alert or notification history. See
[SAVED_FIELDS.md](./SAVED_FIELDS.md) for field ownership, migration, and
guest-import behavior.

P06 may consume `hay_alert_history` rows with `delivery_status = 'pending'`.
Email sender idempotency and handling of ambiguous provider outcomes remain the
P06 implementation contract. The current delivery enum has no `processing`
claim state or lease fields. Before concurrent email workers are introduced,
P06 should add a reviewed claim/lease mechanism (for example a claim token and
lease expiry plus a database RPC using `FOR UPDATE SKIP LOCKED`) so a worker can
atomically claim pending rows and recover abandoned claims. Do not have workers
read pending rows and send without a claim.

## Tests

`npm run test:alerts` uses deterministic decision/forecast fixtures and a
repository test double. It exercises first detection, repeated calls, material
deterioration, minor change, recovery/new opportunity, adjacent-window
identity, ownership, disabled/unsupported preferences, incomplete/provider
failures, no-event persistence, and concurrent duplicate prevention at the
repository boundary.
