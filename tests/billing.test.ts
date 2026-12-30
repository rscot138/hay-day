import assert from "node:assert/strict";
import test from "node:test";
import {
  deriveEntitlement,
  HaySubscriptionStatus
} from "../app/lib/billing-entitlement";
import { getSupportedPriceId } from "../app/lib/billing-config";

const now = new Date("2027-01-15T12:00:00.000Z");
const future = "2027-02-15T12:00:00.000Z";
const past = "2027-01-01T12:00:00.000Z";

function row(
  status: HaySubscriptionStatus,
  overrides: Record<string, unknown> = {}
) {
  return {
    status,
    billing_interval: "monthly",
    current_period_end: future,
    cancel_at_period_end: false,
    price_id: "price_monthly",
    provider_customer_id: "cus_test",
    provider_subscription_id: "sub_test",
    last_synced_at: "2027-01-15T11:00:00.000Z",
    last_stripe_event_id: "evt_test",
    ...overrides
  };
}

test("active and trialing entitlement mapping", () => {
  assert.equal(deriveEntitlement(row("active"), now).hasPro, true);
  process.env.STRIPE_TRIAL_PRO_ENABLED = "true";
  assert.equal(deriveEntitlement(row("trialing"), now).hasPro, true);
  process.env.STRIPE_TRIAL_PRO_ENABLED = "false";
  assert.equal(deriveEntitlement(row("trialing"), now).hasPro, false);
});

test("past_due keeps Pro only through the paid-through period", () => {
  assert.equal(
    deriveEntitlement(row("past_due"), now).evaluationIntervalMinutes,
    360
  );
  assert.equal(
    deriveEntitlement(row("past_due", { current_period_end: past }), now)
      .hasPro,
    false
  );
});

test("canceled at period end preserves Pro until period end", () => {
  assert.equal(
    deriveEntitlement(
      row("canceled", {
        cancel_at_period_end: true,
        current_period_end: future
      }),
      now
    ).hasPro,
    true
  );
  assert.equal(
    deriveEntitlement(
      row("canceled", {
        cancel_at_period_end: false,
        current_period_end: future
      }),
      now
    ).hasPro,
    false
  );
});

test("inactive statuses fail closed to Free", () => {
  for (const status of [
    "incomplete",
    "incomplete_expired",
    "unpaid",
    "paused",
    "canceled"
  ] as HaySubscriptionStatus[]) {
    assert.equal(deriveEntitlement(row(status), now).hasPro, false);
  }
});

test("missing sync or period state fails closed", () => {
  assert.equal(
    deriveEntitlement(row("active", { last_synced_at: null }), now).status,
    "unavailable"
  );
  assert.equal(
    deriveEntitlement(row("active", { current_period_end: null }), now).status,
    "unavailable"
  );
});

test("no subscription is Free and unknown status is unavailable", () => {
  assert.equal(deriveEntitlement(null, now).tier, "free");
  assert.equal(
    deriveEntitlement(null, now).evaluationIntervalMinutes,
    1440
  );
  assert.equal(
    deriveEntitlement(row("active", { status: "unknown" }), now).status,
    "unavailable"
  );
});

test("supported Price IDs are environment-configured", () => {
  process.env.STRIPE_MONTHLY_PRICE_ID = "price_monthly";
  process.env.STRIPE_ANNUAL_PRICE_ID = "price_annual";
  assert.equal(getSupportedPriceId("monthly"), "price_monthly");
  assert.equal(getSupportedPriceId("annual"), "price_annual");
});
