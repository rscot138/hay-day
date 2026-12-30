import "server-only";

import Stripe from "stripe";

let stripeClient: Stripe | undefined;

export function createStripeClient() {
  if (stripeClient) return stripeClient;
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) throw new Error("STRIPE_SECRET_KEY is not configured.");
  stripeClient = new Stripe(secretKey);
  return stripeClient;
}

export type { SupportedBillingInterval } from "@/app/lib/billing-config";
export { getSupportedPriceId } from "@/app/lib/billing-config";

export function getSiteOrigin(requestUrl?: string) {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  const origin = configured || (requestUrl ? new URL(requestUrl).origin : "");
  if (!origin) throw new Error("A Hay Days site origin is not configured.");
  const url = new URL(origin);
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    (process.env.NODE_ENV === "production" && url.protocol !== "https:")
  ) {
    throw new Error("The Hay Days site origin is invalid.");
  }
  return url.origin;
}
