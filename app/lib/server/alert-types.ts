import { Confidence, HarvestMethod } from "@/app/types/hay";

export const HAY_ALERT_TYPES = {
  developing: "favorable_window_developing",
  deteriorating: "favorable_window_deteriorating"
} as const;

export type HayAlertType = (typeof HAY_ALERT_TYPES)[keyof typeof HAY_ALERT_TYPES];
export type OpportunityCondition = "favorable" | "deteriorated";

export type OpportunityBaseline = {
  score: number;
  rainProbability: number;
};

export type TrackedOpportunity = {
  eventIdentifier: string;
  harvestMethod: HarvestMethod;
  windowStart: string;
  windowEnd: string;
  confidence: Exclude<Confidence, "low">;
  score: number;
  rainProbability: number;
  condition: OpportunityCondition;
  baseline: OpportunityBaseline;
};

export type AlertStateSnapshot = {
  version: 1;
  evaluatedAt: string;
  opportunity: TrackedOpportunity | null;
};

export type ActiveAlertEvaluation = {
  id: string;
  alert_type: string;
  event_identifier: string;
  conditions: Record<string, unknown> | null;
};

export type AlertEventUpsert = {
  alertType: HayAlertType;
  eventIdentifier: string;
  conditions: Record<string, unknown>;
  notify: boolean;
};

export type AlertTransitionPlan = {
  stateSnapshot: AlertStateSnapshot;
  activeEvents: AlertEventUpsert[];
  resolveEventIds: string[];
  detectedTransitions: Array<{
    alertType: HayAlertType;
    eventIdentifier: string;
  }>;
};

export type AlertEvaluationOutcome =
  | "no_event"
  | "event_detected"
  | "alerts_disabled"
  | "no_supported_alert_types"
  | "missing_coordinates"
  | "failed";

export type AlertEvaluationResult = {
  runId: string;
  status: "completed" | "skipped";
  outcome: Exclude<AlertEvaluationOutcome, "failed">;
  forecastReference?: string;
  stale?: boolean;
  events: Array<{
    evaluationId: string;
    occurrenceId: string;
    alertType: string;
    eventIdentifier: string;
    notificationPending: boolean;
  }>;
  notificationCount: number;
};
