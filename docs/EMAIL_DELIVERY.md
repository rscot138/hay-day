# P06 email delivery

P06 consumes P05's pending `hay_alert_history` records; it does not evaluate
weather or generate alert events. The email delivery ledger is separate from
P05 so additional channels can have their own delivery state.

## Setup

1. Verify `haydays.app` in Resend and authorize the sender
   `Hay Days <alerts@haydays.app>`. Use a restricted sending API key.
2. Set `RESEND_API_KEY`, `EMAIL_DELIVERY_WORKER_SECRET` (at least 32 randomly
   generated characters), `NEXT_PUBLIC_SITE_URL`, and the existing Hay Days
   Supabase server credentials in the server environment. Use the correct
   Hay Days HTTPS origin in production. Never put secrets in `NEXT_PUBLIC_`
   variables or commit them.
3. Review and apply
   `supabase/migrations/20261231000000_hay_days_notification_delivery.sql`
   to an approved Hay Days database after its P01, P05, and P03 prerequisites.
   The migration was applied to the dedicated Hay Days production project
   (`vidysuscvevjjubkqyos`) on 2026-12-31 with explicit approval. The remote
   delivery table has RLS enabled, and its three worker RPCs are executable by
   `service_role`, not `anon` or `authenticated`. Application code has not
   been deployed.
4. P07 configures one six-hour Vercel Schedule invocation that also attempts up to
   five email deliveries. See [SCHEDULED_PROCESSING.md](./SCHEDULED_PROCESSING.md)
   for migration and deployment prerequisites. Alternatively, trusted
   infrastructure may `POST` to `/api/internal/email-deliveries` with
   `Authorization: Bearer <EMAIL_DELIVERY_WORKER_SECRET>`; that endpoint
   processes at most 20 notifications per invocation.
5. Test both alert types with approved test recipients before enabling routine
   delivery. Resend acceptance is not proof of inbox delivery.

## Processing and recovery

- The service-role-only ledger and RPCs claim one email at a time with row
  locks and a two-minute lease. A unique history/channel pair prevents
  duplicate claims. The P05 history continues to report `pending` until
  acceptance or a terminal failure; the ledger contains the detailed state.
- The worker checks current field ownership, archive state, Free/Pro
  eligibility, enabled alert type, email preference, and verified account
  email before preparing each send. Changes made after a provider submission
  begins cannot recall an email already in flight.
- Before calling Resend, the worker durably marks the submission as started and
  freezes its payload. The stable Resend idempotency key is based on the P05
  history ID. Only a successful provider response containing a message ID is
  marked `sent`; sanitized response status and error codes are recorded.
- Explicit rate-limit responses and pre-submission failures are eligible for
  exponential-backoff retries, up to four total claims. Invalid recipients,
  disabled preferences, archived or billing-locked fields are cancelled;
  explicit provider rejections become permanently failed.
- Expired claims before submission can be reclaimed within that limit. An
  expired claim after submission, a network timeout, 5xx, conflict, or
  malformed/ambiguous response becomes `uncertain` and is **never retried
  automatically**. This deliberately favors avoiding duplicates over
  guaranteed delivery.
- Operators must reconcile uncertain deliveries with Resend before taking any
  action. Resend retains idempotency keys for only 24 hours; do not blindly
  requeue uncertain records, including after this window. A process paused
  after starting submission could still complete later, so confirm the worker
  has stopped as well as the provider outcome before any manual intervention.
- The private delivery table stores the frozen email payload and is accessible
  only to the service role. It can contain an email address and field details;
  protect database access and apply the product's data-retention policy.

## Validation

`npm run test:email` executes rendering, eligibility, response classification,
worker isolation, and the complete SQL migration chain with an embedded
PostgreSQL-compatible database. It exercises P05-created records, claim
fencing, recovery, immutable retries, retry limits, provider acceptance, and
service-role function privileges. Embedded tests do not replace concurrent
multi-connection hosted PostgreSQL tests or real Resend delivery.

On 2026-12-31, an approved isolated production test created both alert types
through P05 and used the P06 preparation, provider, and completion logic.
Resend returned HTTP 200 for each; both history and delivery rows recorded
`sent` with matching provider message IDs before the test rows and synthetic
account were removed. The test used a temporary ID-restricted claim rather
than the global queue claim, to avoid touching other production notifications.
Resend/provider and authentication audit logs may remain. The recipient
confirmed that both messages arrived and rendered correctly, including on
mobile. Provider failure and multi-connection production concurrency remain
unverified against the live services. The P07 scheduled worker and P06
application code have not been deployed as part of this implementation.
