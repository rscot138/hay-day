import "server-only";

import { createSupabaseAdminClient } from "@/app/lib/server/supabase-admin";
import {
  deriveEntitlement,
  unavailableEntitlement
} from "@/app/lib/billing-entitlement";
import type {
  HayEntitlementResult,
  SubscriptionRow
} from "@/app/lib/billing-entitlement";

export { deriveEntitlement } from "@/app/lib/billing-entitlement";
export type {
  HayEntitlementResult,
  HaySubscriptionStatus
} from "@/app/lib/billing-entitlement";

export async function getHayDaysEntitlement(
  userId: string,
  now = new Date()
): Promise<HayEntitlementResult> {
  return (await getHayDaysEntitlementSnapshot(userId, now)).entitlement;
}

export async function getHayDaysEntitlementSnapshot(
  userId: string,
  now = new Date()
): Promise<{ entitlement: HayEntitlementResult; subscriptionUpdatedAt: string | null }> {
  if (!isUuid(userId)) {
    return { entitlement: unavailableEntitlement(), subscriptionUpdatedAt: null };
  }
  try {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from("hay_subscriptions")
      .select(
        "status,billing_interval,current_period_end,cancel_at_period_end,price_id,provider_customer_id,provider_subscription_id,last_synced_at,last_stripe_event_id,updated_at"
      )
      .eq("user_id", userId)
      .maybeSingle();
    if (error) return { entitlement: unavailableEntitlement(), subscriptionUpdatedAt: null };
    return {
      entitlement: deriveEntitlement(data as SubscriptionRow | null, now),
      subscriptionUpdatedAt: data?.updated_at ?? null
    };
  } catch {
    return { entitlement: unavailableEntitlement(), subscriptionUpdatedAt: null };
  }
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
