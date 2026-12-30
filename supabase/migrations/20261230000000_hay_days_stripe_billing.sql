alter type public.hay_subscription_status
  add value if not exists 'incomplete_expired' before 'paused';

alter table public.hay_subscriptions
  add column if not exists billing_interval text,
  add column if not exists last_synced_at timestamptz,
  add column if not exists last_stripe_event_id text;

alter table public.hay_subscriptions
  add constraint hay_subscriptions_billing_interval_check
    check (billing_interval is null or billing_interval in ('monthly', 'annual')),
  add constraint hay_subscriptions_price_id_nonblank_check
    check (price_id is null or btrim(price_id) <> ''),
  add constraint hay_subscriptions_last_stripe_event_id_nonblank_check
    check (
      last_stripe_event_id is null
      or btrim(last_stripe_event_id) <> ''
    ),
  add constraint hay_subscriptions_last_stripe_event_id_fkey
    foreign key (last_stripe_event_id)
    references public.hay_stripe_events(stripe_event_id)
    on delete restrict;

comment on column public.hay_subscriptions.billing_interval is
  'Server-synchronized Stripe recurring interval: monthly or annual.';
comment on column public.hay_subscriptions.last_synced_at is
  'Timestamp of the latest successful trusted Stripe subscription reconciliation.';
comment on column public.hay_subscriptions.last_stripe_event_id is
  'Latest Stripe event ID that successfully reconciled this subscription.';

create index hay_subscriptions_last_synced_at_idx
  on public.hay_subscriptions(last_synced_at desc);

alter table public.hay_stripe_events
  add column if not exists processing_started_at timestamptz,
  add column if not exists processing_token text;

alter table public.hay_stripe_events
  add constraint hay_stripe_events_processing_token_nonblank_check
    check (
      processing_token is null
      or btrim(processing_token) <> ''
    );

comment on column public.hay_stripe_events.processing_started_at is
  'Lease start for a currently processing Stripe event. Stale processing leases can be retried.';
comment on column public.hay_stripe_events.processing_token is
  'Opaque claim token preventing an expired worker from completing a retried event.';

create index hay_stripe_events_stale_processing_idx
  on public.hay_stripe_events(processing_started_at)
  where processing_status = 'processing';
