export type SupportedBillingInterval = "monthly" | "annual";

export function getSupportedPriceId(interval: SupportedBillingInterval) {
  const priceId =
    interval === "monthly"
      ? process.env.STRIPE_MONTHLY_PRICE_ID
      : process.env.STRIPE_ANNUAL_PRICE_ID;
  if (!priceId) {
    throw new Error(`The ${interval} Stripe Price ID is not configured.`);
  }
  return priceId;
}
