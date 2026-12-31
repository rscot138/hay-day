create table public.hay_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  history_id uuid not null references public.hay_alert_history(id) on delete cascade,
  channel text not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'retry_eligible', 'sent', 'permanently_failed', 'uncertain', 'cancelled')),
  attempts integer not null default 0 check (attempts between 0 and 4),
  claim_token uuid,
  lease_expires_at timestamptz,
  submission_started_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  request_payload jsonb,
  provider_message_id text,
  provider_response jsonb,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (history_id, channel),
  check ((status = 'processing') = (claim_token is not null and lease_expires_at is not null)),
  check (status <> 'sent' or provider_message_id is not null)
);

alter table public.hay_notification_deliveries enable row level security;
revoke all on public.hay_notification_deliveries from public, anon, authenticated;
grant all on public.hay_notification_deliveries to service_role;

create index hay_notification_deliveries_ready_idx
  on public.hay_notification_deliveries (channel, next_attempt_at, created_at)
  where status in ('pending', 'retry_eligible');
create index hay_notification_deliveries_lease_idx
  on public.hay_notification_deliveries (lease_expires_at)
  where status = 'processing';

create trigger hay_notification_deliveries_set_updated_at
before update on public.hay_notification_deliveries
for each row execute function public.hay_set_updated_at();

create function public.hay_claim_email_delivery()
returns setof public.hay_notification_deliveries
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.hay_notification_deliveries (history_id, channel)
  select h.id, 'email'
  from public.hay_alert_history h
  where h.delivery_status = 'pending'
    and h.alert_type in ('favorable_window_developing', 'favorable_window_deteriorating')
    and not exists (
      select 1 from public.hay_notification_deliveries d
      where d.history_id = h.id and d.channel = 'email'
    )
  order by h.created_at, h.id
  limit 100
  on conflict (history_id, channel) do nothing;

  with recovered as (
    update public.hay_notification_deliveries
    set status = case
          when submission_started_at is not null then 'uncertain'
          when attempts >= 4 then 'permanently_failed'
          else 'retry_eligible' end,
        error_code = case when submission_started_at is null then 'lease_expired' else 'submission_outcome_unknown' end,
        claim_token = null,
        lease_expires_at = null,
        next_attempt_at = pg_catalog.now()
    where channel = 'email'
      and status = 'processing'
      and lease_expires_at < pg_catalog.now()
    returning history_id, status, attempts, error_code
  )
  update public.hay_alert_history h
  set delivery_status = 'failed', attempts = r.attempts, error_details = r.error_code
  from recovered r
  where h.id = r.history_id and h.delivery_status = 'pending'
    and r.status in ('uncertain', 'permanently_failed');

  select d.id into v_id
  from public.hay_notification_deliveries d
  where d.channel = 'email'
    and d.status in ('pending', 'retry_eligible')
    and d.next_attempt_at <= pg_catalog.now()
  order by d.next_attempt_at, d.created_at, d.id
  for update skip locked
  limit 1;

  if v_id is null then return; end if;
  return query
    update public.hay_notification_deliveries d
    set status = 'processing',
        claim_token = pg_catalog.gen_random_uuid(),
        lease_expires_at = pg_catalog.now() + interval '2 minutes',
        attempts = attempts + 1,
        submission_started_at = null
    where d.id = v_id
    returning d.*;
end;
$$;

create function public.hay_begin_email_submission(
  p_id uuid, p_token uuid, p_payload jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_payload jsonb;
begin
  update public.hay_notification_deliveries
  set submission_started_at = pg_catalog.now(),
      request_payload = coalesce(request_payload, p_payload)
  where id = p_id and channel = 'email' and status = 'processing'
    and claim_token = p_token and lease_expires_at > pg_catalog.now()
    and submission_started_at is null and attempts <= 4
    and p_payload is not null
  returning request_payload into v_payload;
  if not found then raise exception 'EMAIL_CLAIM_UNAVAILABLE'; end if;
  return v_payload;
end;
$$;

create function public.hay_finish_email_delivery(
  p_id uuid, p_token uuid, p_status text, p_error_code text,
  p_provider_message_id text, p_provider_response jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_delivery public.hay_notification_deliveries%rowtype;
begin
  if p_status not in ('sent', 'retry_eligible', 'permanently_failed', 'uncertain', 'cancelled')
    or (p_status = 'sent' and (p_provider_message_id is null or pg_catalog.btrim(p_provider_message_id) = ''))
  then raise exception 'INVALID_EMAIL_RESULT'; end if;

  select * into v_delivery from public.hay_notification_deliveries
  where id = p_id and channel = 'email' and status = 'processing'
    and claim_token = p_token
  for update;
  if not found then raise exception 'EMAIL_CLAIM_UNAVAILABLE'; end if;
  if p_status = 'sent' and v_delivery.submission_started_at is null then
    raise exception 'EMAIL_SUBMISSION_NOT_STARTED';
  end if;
  if p_status = 'retry_eligible' and v_delivery.attempts >= 4 then
    p_status := 'permanently_failed';
  end if;

  update public.hay_notification_deliveries
  set status = p_status,
      claim_token = null,
      lease_expires_at = null,
      next_attempt_at = case when p_status = 'retry_eligible'
        then pg_catalog.now() + (interval '1 minute' * pg_catalog.power(2, greatest(attempts - 1, 0)))
        else next_attempt_at end,
      provider_message_id = p_provider_message_id,
      provider_response = p_provider_response,
      error_code = p_error_code
  where id = p_id;

  if p_status = 'sent' then
    update public.hay_alert_history
    set delivery_status = 'sent', provider_message_id = p_provider_message_id,
        sent_at = pg_catalog.now(), attempts = v_delivery.attempts, error_details = null
    where id = v_delivery.history_id and delivery_status = 'pending';
  elsif p_status in ('permanently_failed', 'uncertain', 'cancelled') then
    update public.hay_alert_history
    set delivery_status = 'failed', attempts = v_delivery.attempts, error_details = p_error_code
    where id = v_delivery.history_id and delivery_status = 'pending';
  else
    update public.hay_alert_history
    set attempts = v_delivery.attempts, error_details = p_error_code
    where id = v_delivery.history_id and delivery_status = 'pending';
  end if;
end;
$$;

revoke all on function public.hay_claim_email_delivery() from public, anon, authenticated;
revoke all on function public.hay_begin_email_submission(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.hay_finish_email_delivery(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.hay_claim_email_delivery() to service_role;
grant execute on function public.hay_begin_email_submission(uuid, uuid, jsonb) to service_role;
grant execute on function public.hay_finish_email_delivery(uuid, uuid, text, text, text, jsonb) to service_role;
