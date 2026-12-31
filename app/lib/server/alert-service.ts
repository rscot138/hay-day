import "server-only";

import { createAlertEvaluationEngine, TrustedAlertEvaluationRequest } from "@/app/lib/server/alert-engine";
import { createSupabaseAlertRepository } from "@/app/lib/server/supabase-alert-repository";

export function evaluateHayFieldAlerts(request: TrustedAlertEvaluationRequest) {
  const evaluate = createAlertEvaluationEngine({
    repository: createSupabaseAlertRepository()
  });
  return evaluate(request);
}

export function evaluateScheduledHayFieldAlerts(
  request: TrustedAlertEvaluationRequest,
  claim: {
    scheduleId: string;
    token: string;
    subscriptionUpdatedAt: string | null;
    isPro: boolean;
    proUntil: string | null;
  }
) {
  const evaluate = createAlertEvaluationEngine({
    repository: createSupabaseAlertRepository(undefined, undefined, claim)
  });
  return evaluate(request);
}
