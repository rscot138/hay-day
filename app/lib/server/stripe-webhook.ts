import "server-only";

import Stripe from "stripe";
import { createStripeClient } from "@/app/lib/server/stripe";
import { reconcileStripeSubscription } from "@/app/lib/server/stripe-reconcile";

export async function processStripeEvent(event: Stripe.Event) {
  const stripe = createStripeClient();

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const subscriptionId = getObjectId(session.subscription);
    if (!subscriptionId) throw new Error("Checkout session has no subscription.");
    const explicitUserId =
      getMetadataUserId(session.metadata) ||
      (typeof session.client_reference_id === "string"
        ? session.client_reference_id
        : null);
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    await reconcileStripeSubscription(subscription, event.id, explicitUserId ?? undefined);
    return;
  }

  if (
    event.type === "customer.subscription.created" ||
    event.type === "customer.subscription.updated"
  ) {
    const object = event.data.object as Stripe.Subscription;
    const subscription = await stripe.subscriptions.retrieve(object.id);
    await reconcileStripeSubscription(subscription, event.id);
    return;
  }

  if (event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    await reconcileStripeSubscription(subscription, event.id);
    return;
  }

  if (
    event.type === "invoice.paid" ||
    event.type === "invoice.payment_failed"
  ) {
    const invoice = event.data.object as Stripe.Invoice;
    const invoiceWithSubscription = invoice as Stripe.Invoice & {
      subscription?: string | Stripe.Subscription | null;
      parent?: {
        subscription_details?: {
          subscription?: string | Stripe.Subscription | null;
        };
      };
    };
    const subscriptionId = getObjectId(
      invoiceWithSubscription.subscription ??
        invoiceWithSubscription.parent?.subscription_details?.subscription ??
        null
    );
    if (!subscriptionId) throw new Error("Invoice has no subscription.");
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    await reconcileStripeSubscription(subscription, event.id);
    return;
  }

  // Additional event types are intentionally acknowledged without changing
  // subscription state. Reconciliation remains subscription-authoritative.
}

function getObjectId(value: string | Stripe.Subscription | null) {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

function getMetadataUserId(metadata: Stripe.Metadata | null) {
  const value = metadata?.hay_days_user_id;
  return typeof value === "string" && isUuid(value) ? value : null;
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
