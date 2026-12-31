import assert from "node:assert/strict";
import test from "node:test";
import { renderAlertEmail } from "../app/lib/server/notification-email";
import { getEmailIneligibility } from "../app/lib/server/notification-eligibility";
import { classifyResendResponse } from "../app/lib/server/resend-response";
import { processEmailDeliveries } from "../app/lib/server/notification-worker";
import type { DeliveryClaim, DeliveryRepository, DeliveryResult } from "../app/lib/server/notification-worker";

const developing = "favorable_window_developing";
const deteriorating = "favorable_window_deteriorating";
const conditions = {
  timezone: "America/Chicago",
  opportunity: {
    windowStart: "2027-01-03T14:00:00Z",
    windowEnd: "2027-01-03T20:00:00Z",
    confidence: "high",
    rainProbability: 15
  },
  detail: {
    reason: "material_deterioration",
    before: { score: 80, rainProbability: 15 },
    after: { score: 58, rainProbability: 45 }
  }
};

test("both emails include forecast evidence, safe field link, location and disclaimer", () => {
  for (const alertType of [developing, deteriorating] as const) {
    const email = renderAlertEmail({
      alertType, conditions, fieldId: "field-123", fieldName: "<North & East>",
      latitude: 41.5, longitude: -93.6, recipient: "test@example.invalid",
      siteOrigin: "https://haydays.app"
    });
    assert.match(email.subject, alertType === developing ? /developing/ : /deteriorating/);
    assert.match(email.text, /41\.5000, -93\.6000/);
    assert.match(email.text, /Jan 3, 2027/);
    assert.match(email.text, /Weather forecasts can change/);
    assert.match(email.text, /https:\/\/haydays\.app\/decision\?field=field-123/);
    assert.match(email.html, /&lt;North &amp; East&gt;/);
    assert.doesNotMatch(email.html, /<North/);
    assert.match(email.text, alertType === developing ? /15%/ : /15% to 45%/);
  }
});

test("email eligibility enforces archived fields, Free limits, and preferences", () => {
  const base = {
    fieldId: "second", fields: [{ id: "first", archived_at: null }, { id: "second", archived_at: null }],
    entitlement: "free" as const, alertType: developing, catalogEnabled: true,
    preference: { enabled: true, alert_types: [developing], delivery_channels: ["email"] }
  };
  assert.equal(getEmailIneligibility(base), "field_ineligible");
  assert.equal(getEmailIneligibility({ ...base, entitlement: "pro" }), null);
  assert.equal(getEmailIneligibility({ ...base, entitlement: "pro", fields: [{ id: "second", archived_at: "2027-01-01" }] }), "field_ineligible");
  assert.equal(getEmailIneligibility({ ...base, entitlement: "pro", preference: { ...base.preference, enabled: false } }), "preference_disabled");
  assert.equal(getEmailIneligibility({ ...base, entitlement: "pro", preference: { ...base.preference, delivery_channels: [] } }), "preference_disabled");
  assert.equal(getEmailIneligibility({ ...base, entitlement: "pro", catalogEnabled: false }), "preference_disabled");
});

test("provider outcomes distinguish acceptance, bounded retry, rejection, and ambiguity", () => {
  assert.equal(classifyResendResponse(200, { id: "resend-id" }).status, "sent");
  assert.equal(classifyResendResponse(429, { name: "rate_limit_exceeded" }).status, "retry_eligible");
  assert.equal(classifyResendResponse(403, {}).status, "permanently_failed");
  for (const status of [200, 409, 500]) {
    assert.equal(classifyResendResponse(status, {}).status, "uncertain");
  }
});

test("cancelled ineligible notifications never reach the provider", async () => {
  const claims: DeliveryClaim[] = [{ id: "one", history_id: "one", claim_token: "one", attempts: 1, request_payload: null }];
  const results: DeliveryResult[] = [];
  const repository: DeliveryRepository = {
    async claim() { return claims.shift() ?? null; },
    async prepare() { return { cancel: "field_ineligible" }; },
    async begin() { throw new Error("must not begin"); },
    async finish(_claim, result) { results.push(result); }
  };
  await processEmailDeliveries(repository, async () => { throw new Error("must not send"); });
  assert.deepEqual(results, [{ status: "cancelled", errorCode: "field_ineligible" }]);
});

test("one failed notification does not block the next and errors after submission are uncertain", async () => {
  const claims: DeliveryClaim[] = ["one", "two"].map((id) => ({
    id, history_id: id, claim_token: id, attempts: 1, request_payload: null
  }));
  const results: DeliveryResult[] = [];
  const payload = renderAlertEmail({
    alertType: developing, conditions, fieldId: "field", fieldName: "Field",
    latitude: 41, longitude: -93, recipient: "test@example.invalid", siteOrigin: "https://haydays.app"
  });
  const repository: DeliveryRepository = {
    async claim() { return claims.shift() ?? null; },
    async prepare() { return { payload }; },
    async begin(_claim, value) { return value; },
    async finish(_claim, result) { results.push(result); }
  };
  let calls = 0;
  const originalError = console.error;
  console.error = () => {};
  try {
    const summary = await processEmailDeliveries(repository, async () => {
      if (++calls === 1) throw new Error("interrupted");
      return { status: "sent", providerMessageId: "message-2" };
    });
    assert.deepEqual(summary, { processed: 2, sent: 1, failed: 1 });
    assert.deepEqual(results.map((result) => result.status), ["uncertain", "sent"]);
  } finally {
    console.error = originalError;
  }
});
