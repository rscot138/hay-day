create type public.hay_stripe_event_processing_status as enum (
  'received',
  'processing',
  'processed',
  'failed'
);

create table public.hay_stripe_events (
  id uuid primary key default gen_random_uuid(),
  stripe_event_id text not null,
  event_type text not null,
  processing_status public.hay_stripe_event_processing_status not null default 'received',
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error_details text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hay_stripe_events_event_id_unique unique (stripe_event_id),
  constraint hay_stripe_events_event_id_nonblank
    check (btrim(stripe_event_id) <> ''),
  constraint hay_stripe_events_type_nonblank
    check (btrim(event_type) <> ''),
  constraint hay_stripe_events_processing_check
    check (
      (processing_status = 'received' and processed_at is null)
      or (processing_status = 'processing' and processed_at is null)
      or (processing_status = 'processed' and processed_at is not null)
      or (
        processing_status = 'failed'
        and processed_at is not null
        and error_details is not null
      )
    )
);

comment on table public.hay_stripe_events is
  'Hay Days Stripe webhook ingestion ledger. stripe_event_id uniqueness makes webhook retries safe.';
comment on column public.hay_stripe_events.processed_at is
  'Terminal completion timestamp for processed or failed Stripe events; it is null while received or processing.';
comment on column public.hay_stripe_events.error_details is
  'Sanitized operator-safe error detail for failed events; must not contain secrets or raw credentials.';

alter table public.hay_stripe_events enable row level security;

create trigger hay_stripe_events_set_updated_at
before update on public.hay_stripe_events
for each row execute function public.hay_set_updated_at();

create index hay_stripe_events_status_received_at_idx
  on public.hay_stripe_events(processing_status, received_at);
create index hay_stripe_events_event_type_received_at_idx
  on public.hay_stripe_events(event_type, received_at desc);
