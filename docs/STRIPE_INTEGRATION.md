# Hay Days Stripe integration

## Scope and boundaries

Hay Days uses Stripe Billing and hosted Checkout/Customer Portal. The public
forecast remains unauthenticated and does not import Stripe code. Checkout,
portal creation, webhook verification, subscription persistence, entitlement
resolution, and schedule cadence updates are server-side.

P05 and P08 migrations were applied to the user-approved Hay Days production
Supabase project on 2026-12-30. No production Stripe activation, live payment
processing, or Stripe test-mode lifecycle validation was performed.

## Stripe dashboard setup required from you

Create or configure these in the Hay Days Stripe account, preferably test mode:

1. A product named `Hay Days Pro`.
2. A recurring monthly price for $9/month.
3. A recurring annual price. Set the annual amount/product policy in Stripe;
   the application does not hardcode annual pricing.
4. Record the monthly and annual Price IDs.
5. Create a test-mode publishable key and secret key.
6. Configure the hosted Customer Portal:
   - allow payment-method updates;
   - allow subscription cancellation;
   - allow invoice/history access;
   - configure cancellation behavior to match the period-end policy.
7. Add a webhook endpoint for:
   `https://<hay-days-domain>/api/billing/webhook`
   and subscribe to:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.paid`
   - `invoice.payment_failed`
8. Record the webhook signing secret.

For local testing, run:

```sh
stripe listen --forward-to localhost:3000/api/billing/webhook
```

Use the `whsec_...` value printed by Stripe CLI for
`STRIPE_WEBHOOK_SECRET`.

## Environment variables

Server-only:

- `STRIPE_SECRET_KEY`: test/live Stripe secret key.
- `STRIPE_WEBHOOK_SECRET`: endpoint/webhook signing secret.
- `STRIPE_MONTHLY_PRICE_ID`: monthly recurring Price ID.
- `STRIPE_ANNUAL_PRICE_ID`: annual recurring Price ID.
- `STRIPE_TRIAL_PRO_ENABLED`: `true` only when a legitimate configured trial
  should receive Pro; default `false`.

Public/future:

- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`: publishable key. Checkout redirects
  do not use Stripe.js, so this variable is currently informational/future
  client integration.
- `NEXT_PUBLIC_SITE_URL`: canonical application origin for Checkout success,
  cancellation, and portal return URLs.

Never commit secrets or put `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`, or `SUPABASE_SERVICE_ROLE_KEY` in a
`NEXT_PUBLIC_*` variable.

## Checkout and portal behavior

Only authenticated users can call checkout or portal API routes. The server
derives the user ID from Supabase Auth. Browser-supplied customer IDs,
subscription IDs, tier claims, and Price IDs are not accepted.

Checkout:

- accepts only `monthly` or `annual`;
- validates the server-side Price ID allowlist;
- reuses an existing Hay Days customer;
- searches Stripe customer metadata for the authenticated user before
  creating a customer;
- stores `hay_days_user_id` metadata on the customer and subscription;
- prevents a new checkout when the persisted status is active, trialing,
  past_due, or canceled-at-period-end with a future paid-through date;
- redirects to hosted Stripe Checkout;
- uses `allow_promotion_codes` so future promotional coupons do not require
  a billing redesign.

Portal:

- resolves the authenticated user's Stripe customer from
  `hay_subscriptions`;
- creates a hosted Customer Portal session;
- returns the user to `/account`.

## Webhook and idempotency

`POST /api/billing/webhook`:

1. reads the raw request body;
2. verifies `stripe-signature` with `STRIPE_WEBHOOK_SECRET`;
3. inserts/returns the `hay_stripe_events` ledger row;
4. rejects event ID/type conflicts;
5. skips already processed or currently processing events;
6. claims `received` or retryable `failed` events as `processing`;
7. reconciles the current Stripe subscription state;
8. marks the event processed or failed with sanitized error details.

The event ledger unique Stripe event ID prevents duplicate processing.
Out-of-order events are safe because subscription processing retrieves the
current Stripe subscription state instead of trusting event payload order.
For `customer.subscription.deleted`, the event object's canceled subscription
is reconciled. For other subscription events, the current subscription is
retrieved.

Checkout completion does not grant Pro by itself. It is reconciled through the
authoritative Stripe subscription state.

## Subscription persistence

Migration:

`supabase/migrations/20261230000000_hay_days_stripe_billing.sql`

It preserves P01/P02 history and adds:

- `incomplete_expired` to the subscription status enum;
- `billing_interval` (`monthly`/`annual`);
- `last_synced_at`;
- `last_stripe_event_id` with a foreign key to
  `hay_stripe_events.stripe_event_id`;
- nonblank checks for Price ID and event ID.

Existing P01 fields remain authoritative:

- `provider_customer_id`
- `provider_subscription_id`
- `status`
- `price_id`
- `current_period_start`
- `current_period_end`
- `cancel_at_period_end`
- `canceled_at`

Do not apply this migration to a hosted project without approval. No local
database was required for this implementation.

## Entitlement policy

The centralized server service is
`app/lib/server/entitlement.ts`.

| Stripe status | Hay Days access |
| --- | --- |
| `active` | Pro, only when a successful Stripe sync and future period end exist |
| `trialing` | Pro only when `STRIPE_TRIAL_PRO_ENABLED=true`; otherwise Free |
| `past_due` | Pro through the current paid-through period end; then Free |
| `canceled` | Pro only if `cancel_at_period_end=true` and period end is future |
| `unpaid` | Free |
| `incomplete` | Free |
| `incomplete_expired` | Free |
| `paused` | Free |

The approved failed-payment policy is **until the current paid-through period
end**. There is no additional fixed grace period. `past_due` access ends at
the current period end, then Free.

The service fails closed:

- invalid/missing user ID: Free/unavailable;
- database unavailable: Free/unavailable;
- active/trialing/past_due/canceled-at-period-end state missing successful
  sync or period end: unavailable/Free;
- unknown status: unavailable/Free.

The account page displays unavailable rather than granting Pro.

## Alert schedule integration

Webhook reconciliation updates all existing `hay_evaluation_schedules` rows
for the user:

- Pro entitlement: `interval_minutes = 360`;
- Free entitlement: `interval_minutes = 1440`;
- `last_entitlement_checked_at` is updated;
- when cadence changes, `next_evaluation_at` is recalculated from
  `last_evaluated_at` or now.

Existing alert evaluations/history remain intact. A subscription transition
does not create alert notifications. P07 scheduler remains the single
six-hour scheduler architecture.

## Account interface

`/account` displays:

- Free/Pro/unavailable plan;
- Stripe status;
- monthly/annual interval;
- next renewal or paid-through date;
- cancellation-at-period-end state.

Free users receive monthly and annual Checkout actions. Pro, past-due, and
canceled-at-period-end users receive Manage Subscription. Canceled users
without period-end cancellation receive a new subscription action.

Checkout success/cancellation query states are informational only. Pro access
is never granted by checkout return parameters.

## Test mode verification

Against a dedicated approved non-production Hay Days Supabase project and
Stripe test mode:

1. Set test keys, test Price IDs, webhook secret, and canonical site URL.
2. Apply the P08 migration only to the approved test target.
3. Register/sign in a Hay Days test user.
4. Start monthly Checkout; complete with Stripe test card.
5. Confirm webhook event ledger rows, subscription persistence, account plan,
   and 360-minute schedule.
6. Repeat Checkout and confirm active user receives Manage Subscription rather
   than duplicate Checkout.
7. Open Customer Portal and update payment/cancel.
8. Trigger `invoice.payment_failed` with test mode and confirm `past_due`
   remains Pro only through period end.
9. Trigger subscription update/delete events and confirm out-of-order replay
   does not corrupt current state.
10. Replay a processed webhook event and confirm no duplicate processing.
11. Verify invalid webhook signature returns 400.
12. Verify unauthenticated checkout/portal routes return 401.

No Stripe test-mode end-to-end or hosted webhook lifecycle test was performed.
The production database migration and read-only schema checks are recorded
below; do not use the production project for test registrations.

## Migration order and validation record

The migration order and applied status are:

1. **P05 alert engine** —
   `supabase/migrations/20261229000000_hay_days_alert_engine.sql`. It follows
   the earlier alert evaluation/history schema and alert-type catalog
   migrations. It adds evaluation runs, the P05 catalog entries, and the
   service-role-only transactional completion function.
2. **P08 Stripe billing** —
   `supabase/migrations/20261230000000_hay_days_stripe_billing.sql`. It follows
   the core subscription schema and
   `20261228000800_hay_days_stripe_events.sql`; it extends the subscription
   status/columns and adds Stripe-event processing lease fields. Its foreign
   key targets the unique `hay_stripe_events.stripe_event_id`.
3. **P08 permission correction** —
   `supabase/migrations/20261230000100_hay_days_alert_trigger_function_privileges.sql`.
   It removes direct execution grants for `anon` and `authenticated` from the
   P05 trigger function while retaining `service_role` execution.

The timestamps put P05 before P08. All three migrations were applied to the
user-approved production project `vidysuscvevjjubkqyos`; the post-apply
migration list showed all three versions present.

### Execution record — 2026-12-30

| Check | Result |
| --- | --- |
| `npm run test:billing` | Passed: 7 tests |
| `npm run test:alerts` | Passed: 18 tests |
| `npm run typecheck` | Passed |
| `npx eslint app/api/billing/portal/route.ts app/lib/server/stripe-reconcile.ts` | Passed |
| `npm run lint` | Failed: 12 errors and 15 warnings remain outside the billing files |
| P05, P08, and permission-correction migration application | Passed on the approved production project; migration history verified |
| PostgreSQL constraints, indexes, triggers, RLS policies, and function grants | Verified read-only after migration; trigger-only function grants corrected and rechecked |
| Initial local Checkout attempt | User reports a monthly test-mode attempt; local `/api/billing/checkout` returned 200, but the account remained Free/Incomplete |
| Production monthly webhook flow | On the later production test, read-only checks found one each of `invoice.paid`, `checkout.session.completed`, and `customer.subscription.created`, all `processed` |
| Production subscription state | One active monthly row has current sync/event/period fields consistent with Pro entitlement; one earlier `incomplete` row remains |
| Evaluation schedule state | No schedule rows existed, so cadence persistence was not exercised |
| Supabase webhook transaction, retry, and schedule transition behavior | Not validated |
| Customer Portal, payment update, cancellation, failure/recovery, expiration, duplicate/out-of-order replay | Not run |

The user explicitly authorized the production migration after superseding the
earlier no-production constraint. P05 added its two catalog entries; the
migrations did not update existing subscription, evaluation, or notification
history rows. The user reports that Stripe test settings are now configured.
The supplied `POST /api/billing/checkout 200` log confirms Checkout session
creation only; it is not evidence of webhook delivery or active entitlement.
That initial local run used production Supabase while its Stripe webhook
endpoint targeted the production URL, and the account stayed Free/Incomplete.
The user later reports deploying the webhook code and successfully testing a
monthly plan in Stripe test mode. At 2026-12-30 22:21 UTC, read-only production
checks confirmed the three processed events above and one active monthly
subscription row with the required sync, future period, Price, customer,
subscription, and event fields. This is consistent with Pro entitlement.
Stripe `livemode` is not stored in the ledger, so test-mode provenance remains
user-reported rather than independently verified. The earlier `incomplete`
row remains; its owner was not inspected and it was left untouched. No
evaluation schedules existed to verify cadence updates.

### Open acceptance items and remediation

- Configure local testing against a dedicated non-production Hay Days
  Supabase project. For a local app, run Stripe CLI forwarding:
  `stripe listen --forward-to localhost:3000/api/billing/webhook`, then set the
  listener's `whsec_...` as the local `STRIPE_WEBHOOK_SECRET`. Do not send or
  commit the secret. Confirm `checkout.session.completed` and
  `customer.subscription.*` deliveries appear in that non-production project's
  ledger as processed before evaluating entitlement and schedule changes.
- After webhook reconciliation is confirmed, execute the remaining test
  checklist: monthly and annual Checkout, existing customer, Portal/payment
  update, cancellation, failed payment/recovery, expiration, duplicate and
  out-of-order delivery. Record the observed results.
- The webhook reconciliation path performs ledger claim, subscription
  persistence, cadence updates, and final event status as separate requests;
  no database-level transaction spanning those writes has been demonstrated.
  Exercise injected failures and retries against the non-production project,
  and add a transactional database operation if tests show an inconsistent
  subscription/schedule/event state.
- Static review found `source: "hay_days"` on customer metadata, while Checkout
  session and subscription metadata currently carry the Hay Days user ID but
  not that product marker, and webhook handling does not require a product
  marker. Add and validate a consistent marker before claiming Stripe-level
  product isolation. Runtime confirmation that the Hay Days project is
  isolated from Cut Sheets remains a manual project-configuration check.
- Existing alert history preservation and absence of billing imports from the
  public forecast route are supported by schema/code inspection only; verify
  retained history and the built client bundle in the approved test
  environment before acceptance.

The user reports that Stripe test variables, product/pricing, and webhook
configuration are set; their values were not inspected. Manual setup still
needed for remaining non-production validation: a dedicated test Supabase
project/user, local Stripe CLI forwarding or a non-production webhook URL,
annual test Price verification, and Customer Portal configuration. Live
payments remain out of scope.
