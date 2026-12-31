import "server-only";

import Stripe from "stripe";
import { createStripeClient } from "@/app/lib/server/stripe";
import { createSupabaseAdminClient } from "@/app/lib/server/supabase-admin";
import { getHayDaysEntitlement } from "@/app/lib/server/entitlement";
import { syncEvaluationCadence } from "@/app/lib/server/evaluation-cadence";

type SubscriptionRow = {
  user_id: string;
  provider_customer_id: string | null;
  provider_subscription_id: string | null;
};

const SUPPORTED_STATUSES = new Set([
  "incomplete",
  "trialing",
  "active",
  "past_due",
  "canceled",
  "unpaid",
  "paused",
  "incomplete_expired"
]);

export async function reconcileStripeSubscription(
  subscription: Stripe.Subscription,
  eventId: string,
  explicitUserId?: string
) {
  const stripe = createStripeClient();
  const client = createSupabaseAdminClient();
  const subscriptionId = subscription.id;
  const customerId = getCustomerId(subscription.customer);
  if (!customerId) throw new Error("Stripe subscription has no customer.");

  const existingByUser = explicitUserId
    ? await getSubscriptionByUser(client, explicitUserId)
    : null;
  const existingBySubscription =
    await getSubscriptionByProvider(client, "provider_subscription_id", subscriptionId);
  const existingByCustomer =
    await getSubscriptionByProvider(client, "provider_customer_id", customerId);

  const userId =
    explicitUserId ||
    getMetadataUserId(subscription.metadata) ||
    await getCustomerMetadataUserId(stripe, customerId) ||
    existingBySubscription?.user_id ||
    existingByCustomer?.user_id ||
    existingByUser?.user_id ||
    null;

  if (!userId || !isUuid(userId)) {
    throw new Error("Unable to resolve the Hay Days user for this Stripe subscription.");
  }

  const rows = [existingByUser, existingBySubscription, existingByCustomer].filter(
    Boolean
  ) as SubscriptionRow[];
  for (const row of rows) {
    if (row.user_id !== userId) {
      throw new Error("Stripe customer or subscription belongs to another Hay Days user.");
    }
    if (
      row.provider_customer_id &&
      row.provider_customer_id !== customerId
    ) {
      throw new Error("Stripe customer ownership conflict.");
    }
  }

  const status = subscription.status;
  if (!SUPPORTED_STATUSES.has(status)) {
    throw new Error(`Unsupported Stripe subscription status: ${status}`);
  }
  const item = subscription.items.data[0];
  if (!item) throw new Error("Stripe subscription has no price item.");
  const price = item.price;
  const priceId = price.id;
  const interval = price.recurring?.interval;
  if (interval !== "month" && interval !== "year") {
    throw new Error("Stripe subscription price has no supported recurring interval.");
  }
  const billingInterval = interval === "month" ? "monthly" : "annual";
  const itemPeriod = item as Stripe.SubscriptionItem & {
    current_period_start?: number;
    current_period_end?: number;
  };
  const fallbackPeriod = subscription as Stripe.Subscription & {
    current_period_start?: number;
    current_period_end?: number;
  };
  const periodStart = itemPeriod.current_period_start ?? fallbackPeriod.current_period_start;
  const periodEnd = itemPeriod.current_period_end ?? fallbackPeriod.current_period_end;
  if (!periodStart || !periodEnd) {
    throw new Error("Stripe subscription period dates are unavailable.");
  }

  const { error } = await client
    .from("hay_subscriptions")
    .upsert(
      {
        user_id: userId,
        provider: "stripe",
        provider_customer_id: customerId,
        provider_subscription_id: subscriptionId,
        status,
        price_id: priceId,
        billing_interval: billingInterval,
        current_period_start: toIso(periodStart),
        current_period_end: toIso(periodEnd),
        cancel_at_period_end: subscription.cancel_at_period_end,
        canceled_at: subscription.canceled_at ? toIso(subscription.canceled_at) : null,
        last_synced_at: new Date().toISOString(),
        last_stripe_event_id: eventId
      },
      { onConflict: "user_id" }
    );
  if (error) throw new Error(`Unable to persist Stripe subscription: ${error.message}`);

  const entitlement = await getHayDaysEntitlement(userId);
  if (entitlement.status === "unavailable") throw new Error("Unable to verify billing entitlement.");
  await syncEvaluationCadence(userId, entitlement.evaluationIntervalMinutes);
  return { userId, entitlement };
}

async function getSubscriptionByUser(
  client: ReturnType<typeof createSupabaseAdminClient>,
  userId: string
) {
  const { data, error } = await client
    .from("hay_subscriptions")
    .select("user_id,provider_customer_id,provider_subscription_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Unable to load user subscription: ${error.message}`);
  return data as SubscriptionRow | null;
}

async function getSubscriptionByProvider(
  client: ReturnType<typeof createSupabaseAdminClient>,
  column: "provider_customer_id" | "provider_subscription_id",
  value: string
) {
  const { data, error } = await client
    .from("hay_subscriptions")
    .select("user_id,provider_customer_id,provider_subscription_id")
    .eq(column, value)
    .maybeSingle();
  if (error) throw new Error(`Unable to load Stripe ownership: ${error.message}`);
  return data as SubscriptionRow | null;
}

async function getCustomerMetadataUserId(
  stripe: Stripe,
  customerId: string
) {
  try {
    const customer = await stripe.customers.retrieve(customerId);
    if (customer.deleted) return null;
    return getMetadataUserId(customer.metadata);
  } catch {
    return null;
  }
}

function getMetadataUserId(metadata: Stripe.Metadata) {
  const value = metadata.hay_days_user_id;
  return typeof value === "string" && isUuid(value) ? value : null;
}

function getCustomerId(customer: string | Stripe.Customer | Stripe.DeletedCustomer) {
  return typeof customer === "string" ? customer : customer.id;
}

function toIso(timestamp: number) {
  return new Date(timestamp * 1000).toISOString();
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
