# P07 scheduled processing

The single Vercel Schedule invokes
`GET /api/internal/scheduled-processing` at `0 */6 * * *` (UTC), subject to
Vercel's scheduling jitter. It uses P04 forecasts and P05 alert evaluation,
then runs a bounded P06 email delivery pass. It does not call the public
forecast API.

## Setup

1. Apply `20270101000000_hay_days_scheduled_processing.sql` to the approved
   Hay Days database after the P01, P05, billing, P03, and P06 migrations.
   The P07 migration has not been applied to production.
2. Set `CRON_SECRET` to a randomly generated secret of at least 32 characters
   in the server environment. Vercel sends it in the bearer authorization
   header. Configure the Supabase service-role and P06 Resend settings too;
   never expose secrets through client environment variables.
3. Vercel Schedules are in beta and available on all plans. Hobby uses a
   15-minute jitter window; Pro and Enterprise default to one minute. Deploy
   only after approving the migration. New production schedules start active,
   even if legacy Cron Jobs were disabled. Check the schedule and its execution
   history after deployment. Neither deployment nor a hosted P07 test has been
   performed.

## Processing and operations

The scheduler bootstraps at most 100 missing schedules for enabled preferences
on active non-anonymous fields. Existing disabled schedules are preserved.
Each invocation claims at most 12 schedules, with at most three evaluations
concurrently, then attempts at most five emails. Backlogs wait for later
invocations; these fixed limits support only modest volumes and may delay
cadence under load. Monitor `hay_scheduler_runs`, schedule processing status,
and notification delivery state.

Due schedules use 1,440 minutes for Free and 360 minutes for Pro. The worker
rechecks server-side entitlement, ownership, archive state, and billing
eligibility. Only the oldest active Free field is eligible; upgrades restore
only billing-disabled schedules. Preference-disabled evaluations are skipped.
Forecast failures record a failed evaluation and schedule a retry after six
hours. Incomplete forecast data cannot create favorable alerts.
Because due times are measured from the actual evaluation, jitter or delayed
runs can make the next invocation arrive too early; that field then waits
until a later invocation.

Claims use database row locks and ten-minute leases. P05 completion, alert
events, notifications, and schedule advancement commit together only if the
claim and eligibility still match. An expired or replaced claim cannot
commit. Lease expiry permits recovery, but cannot physically stop a process
paused longer than its lease; a stale worker may overlap a replacement's
forecast request even though it cannot commit. The route's configured
five-minute maximum duration is shorter than the lease.

`npm run test:scheduling` tests the migration chain, claim and completion
fencing, entitlement changes, retries, and worker isolation in an embedded
database. It is not a substitute for hosted PostgreSQL multi-connection
concurrency testing or a real Vercel Schedule invocation. P06 ambiguous
provider submissions still require manual reconciliation as described in
[EMAIL_DELIVERY.md](./EMAIL_DELIVERY.md).
