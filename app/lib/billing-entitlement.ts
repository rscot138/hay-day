export type HaySubscriptionStatus =
  | "incomplete"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "paused"
  | "incomplete_expired";

export type SubscriptionRow = {
  status: string;
  billing_interval: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  price_id: string | null;
  provider_customer_id: string | null;
  provider_subscription_id: string | null;
  last_synced_at: string | null;
  last_stripe_event_id: string | null;
};

export type HayEntitlementResult = {
  status: "pro" | "free" | "unavailable";
  tier: "pro" | "free";
  hasPro: boolean;
  entitlements: string[];
  evaluationIntervalMinutes: 360 | 1440;
  subscriptionStatus: HaySubscriptionStatus | null;
  billingInterval: "monthly" | "annual" | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  priceId: string | null;
  providerCustomerId: string | null;
  providerSubscriptionId: string | null;
  lastSyncedAt: string | null;
  lastStripeEventId: string | null;
  reason:
    | "no_subscription"
    | "active"
    | "trialing"
    | "past_due_within_period"
    | "canceled_at_period_end"
    | "free"
    | "unavailable";
};

export function deriveEntitlement(
  row: SubscriptionRow | null,
  now = new Date()
): HayEntitlementResult {
  if (!row) return free("no_subscription");
  const status = row.status as HaySubscriptionStatus;
  const periodEnd = row.current_period_end
    ? new Date(row.current_period_end)
    : null;
  const periodEndValid =
    periodEnd !== null && Number.isFinite(periodEnd.getTime());
  const hasSuccessfulSync = Boolean(row.last_synced_at);

  if (
    status === "active" ||
    status === "trialing" ||
    status === "past_due" ||
    (status === "canceled" &&
      row.cancel_at_period_end &&
      periodEndValid &&
      periodEnd.getTime() > now.getTime())
  ) {
    if (!hasSuccessfulSync || !periodEndValid) {
      return unavailableEntitlement();
    }
    if (status === "active" && periodEnd.getTime() <= now.getTime()) {
      return unavailableEntitlement();
    }
    if (status === "trialing") {
      if (process.env.STRIPE_TRIAL_PRO_ENABLED !== "true") {
        return free("free", row);
      }
      if (periodEnd.getTime() <= now.getTime()) {
        return unavailableEntitlement();
      }
      return pro("trialing", row, periodEnd);
    }
    if (status === "past_due") {
      if (periodEnd.getTime() <= now.getTime()) return free("free", row);
      return pro("past_due_within_period", row, periodEnd);
    }
    if (status === "canceled") {
      return pro("canceled_at_period_end", row, periodEnd);
    }
    return pro("active", row, periodEnd);
  }

  if (
    status === "incomplete" ||
    status === "incomplete_expired" ||
    status === "unpaid" ||
    status === "paused" ||
    status === "canceled"
  ) {
    return free("free", row);
  }
  return unavailableEntitlement();
}

function pro(
  reason: HayEntitlementResult["reason"],
  row: SubscriptionRow,
  periodEnd: Date
): HayEntitlementResult {
  return {
    status: "pro",
    tier: "pro",
    hasPro: true,
    entitlements: ["pro"],
    evaluationIntervalMinutes: 360,
    subscriptionStatus: row.status as HaySubscriptionStatus,
    billingInterval:
      row.billing_interval === "monthly" || row.billing_interval === "annual"
        ? row.billing_interval
        : null,
    currentPeriodEnd: periodEnd.toISOString(),
    cancelAtPeriodEnd: row.cancel_at_period_end,
    priceId: row.price_id,
    providerCustomerId: row.provider_customer_id,
    providerSubscriptionId: row.provider_subscription_id,
    lastSyncedAt: row.last_synced_at,
    lastStripeEventId: row.last_stripe_event_id,
    reason
  };
}

function free(
  reason: HayEntitlementResult["reason"],
  row?: SubscriptionRow
): HayEntitlementResult {
  return {
    status: "free",
    tier: "free",
    hasPro: false,
    entitlements: [],
    evaluationIntervalMinutes: 1440,
    subscriptionStatus: row
      ? (row.status as HaySubscriptionStatus)
      : null,
    billingInterval:
      row?.billing_interval === "monthly" || row?.billing_interval === "annual"
        ? row.billing_interval
        : null,
    currentPeriodEnd: row?.current_period_end ?? null,
    cancelAtPeriodEnd: row?.cancel_at_period_end ?? false,
    priceId: row?.price_id ?? null,
    providerCustomerId: row?.provider_customer_id ?? null,
    providerSubscriptionId: row?.provider_subscription_id ?? null,
    lastSyncedAt: row?.last_synced_at ?? null,
    lastStripeEventId: row?.last_stripe_event_id ?? null,
    reason
  };
}

export function unavailableEntitlement(): HayEntitlementResult {
  return {
    status: "unavailable",
    tier: "free",
    hasPro: false,
    entitlements: [],
    evaluationIntervalMinutes: 1440,
    subscriptionStatus: null,
    billingInterval: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    priceId: null,
    providerCustomerId: null,
    providerSubscriptionId: null,
    lastSyncedAt: null,
    lastStripeEventId: null,
    reason: "unavailable"
  };
}
