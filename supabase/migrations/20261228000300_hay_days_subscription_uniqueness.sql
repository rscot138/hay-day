alter table public.hay_subscriptions
  add constraint hay_subscriptions_provider_customer_id_nonblank_check
    check (provider_customer_id is null or btrim(provider_customer_id) <> ''),
  add constraint hay_subscriptions_provider_subscription_id_nonblank_check
    check (provider_subscription_id is null or btrim(provider_subscription_id) <> '');

drop index if exists public.hay_subscriptions_provider_customer_id_idx;
drop index if exists public.hay_subscriptions_provider_subscription_id_idx;

create unique index hay_subscriptions_provider_customer_id_unique_idx
  on public.hay_subscriptions(provider_customer_id)
  where provider_customer_id is not null;

create unique index hay_subscriptions_provider_subscription_id_unique_idx
  on public.hay_subscriptions(provider_subscription_id)
  where provider_subscription_id is not null;
