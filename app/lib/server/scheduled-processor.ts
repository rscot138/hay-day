import type { AlertEvaluationResult } from "./alert-types";

export type ScheduleClaim = {
  id: string;
  user_id: string;
  field_id: string;
  claim_token: string;
};

export type ScheduleContext = {
  eligible: boolean;
  nextEvaluationAt: string;
  subscriptionUpdatedAt: string | null;
  isPro: boolean;
  proUntil: string | null;
};

export interface ScheduledProcessorDependencies {
  claim(): Promise<ScheduleClaim | null>;
  context(claim: ScheduleClaim): Promise<ScheduleContext>;
  evaluate(claim: ScheduleClaim, context: ScheduleContext): Promise<AlertEvaluationResult>;
  finish(claim: ScheduleClaim, status: "deferred" | "skipped" | "failed", nextAt?: string): Promise<void>;
}

export async function processDueEvaluations(
  dependencies: ScheduledProcessorDependencies,
  limit = 12,
  concurrency = 3
) {
  const metrics = { claimed: 0, completed: 0, skipped: 0, deferred: 0, failed: 0, notifications: 0 };
  let slots = 0;
  async function worker() {
    while (slots++ < limit) {
      const claim = await dependencies.claim();
      if (!claim) return;
      metrics.claimed++;
      let completed = false;
      try {
        const context = await dependencies.context(claim);
        if (!context.eligible || new Date(context.nextEvaluationAt).getTime() > Date.now()) {
          await dependencies.finish(claim, "deferred", context.nextEvaluationAt);
          metrics.deferred++;
          continue;
        }
        const result = await dependencies.evaluate(claim, context);
        if (result.status === "skipped") {
          await dependencies.finish(claim, "skipped");
          metrics.skipped++;
        } else {
          completed = true;
          metrics.completed++;
          metrics.notifications += result.notificationCount;
        }
      } catch (error) {
        console.error("Scheduled field evaluation failed", {
          scheduleId: claim.id,
          error: error instanceof Error ? error.name : "unknown"
        });
        metrics.failed++;
        if (!completed) {
          try {
            await dependencies.finish(claim, "failed");
          } catch (finishError) {
            console.error("Unable to release scheduled evaluation claim", {
              scheduleId: claim.id,
              error: finishError instanceof Error ? finishError.name : "unknown"
            });
          }
        }
      }
    }
  }
  const outcomes = await Promise.allSettled(
    Array.from({ length: Math.min(concurrency, limit) }, () => worker())
  );
  if (outcomes.some((outcome) => outcome.status === "rejected")) {
    throw new Error("Unable to claim scheduled evaluations.");
  }
  return metrics;
}
