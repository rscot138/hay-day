import assert from "node:assert/strict";
import test from "node:test";
import { processDueEvaluations, type ScheduleClaim } from "../app/lib/server/scheduled-processor";

test("bounded workers isolate failures and defer ineligible or not-yet-due fields", async () => {
  const claims: ScheduleClaim[] = Array.from({ length: 6 }, (_, index) => ({
    id: String(index), user_id: "user", field_id: String(index), claim_token: "token"
  }));
  const finished: string[] = [];
  let running = 0;
  let peak = 0;
  const result = await processDueEvaluations({
    async claim() { return claims.shift() ?? null; },
    async context(claim) {
      return {
        eligible: claim.id !== "0",
        nextEvaluationAt: claim.id === "1" ? "2999-01-01T00:00:00Z" : "2000-01-01T00:00:00Z",
        subscriptionUpdatedAt: null, isPro: false, proUntil: null
      };
    },
    async evaluate(claim) {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      if (claim.id === "2") throw new Error("weather failure");
      return { runId: claim.id, status: "completed", outcome: "no_event", events: [], notificationCount: 0 };
    },
    async finish(claim, status) { finished.push(`${claim.id}:${status}`); }
  }, 6, 2);
  assert.deepEqual(result, { claimed: 6, completed: 3, skipped: 0, deferred: 2, failed: 1, notifications: 0 });
  assert.equal(peak, 2);
  assert.deepEqual(finished.sort(), ["0:deferred", "1:deferred", "2:failed"]);
});

test("claim errors are surfaced instead of reporting a successful run", async () => {
  await assert.rejects(() => processDueEvaluations({
    async claim() { throw new Error("database unavailable"); },
    async context() { throw new Error("unexpected context"); },
    async evaluate() { throw new Error("unexpected evaluation"); },
    async finish() { throw new Error("unexpected completion"); }
  }), /Unable to claim/);
});
