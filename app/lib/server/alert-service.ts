import "server-only";

import { createAlertEvaluationEngine, TrustedAlertEvaluationRequest } from "@/app/lib/server/alert-engine";
import { createSupabaseAlertRepository } from "@/app/lib/server/supabase-alert-repository";

export function evaluateHayFieldAlerts(request: TrustedAlertEvaluationRequest) {
  const evaluate = createAlertEvaluationEngine({
    repository: createSupabaseAlertRepository()
  });
  return evaluate(request);
}
