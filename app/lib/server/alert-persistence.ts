import { FieldSettings, HayDecision, WeatherSummary } from "@/app/types/hay";
import {
  ActiveAlertEvaluation,
  AlertEventUpsert,
  AlertEvaluationOutcome,
  AlertEvaluationResult,
  AlertStateSnapshot
} from "@/app/lib/server/alert-types";

export type AlertField = FieldSettings & {
  id: string;
};

export type AlertPreference = {
  enabled: boolean;
  alert_types: string[];
  delivery_channels: string[];
};

export type PreviousAlertRun = {
  state_snapshot: unknown;
};

export type CompleteAlertEvaluationInput = {
  runId: string;
  userId: string;
  fieldId: string;
  evaluatedAt: string;
  forecastReference: string;
  weatherSnapshot: Record<string, unknown>;
  decisionSnapshot: Record<string, unknown>;
  stateSnapshot: AlertStateSnapshot;
  resolveEventIds: string[];
  activeEvents: AlertEventUpsert[];
};

export type PersistedAlertEvent = {
  evaluationId: string;
  occurrenceId: string;
  alertType: string;
  eventIdentifier: string;
  notificationPending: boolean;
};

export type CompleteAlertEvaluationResult = {
  outcome: "no_event" | "event_detected";
  stale: boolean;
  events: PersistedAlertEvent[];
  notificationCount: number;
};

export interface AlertEvaluationRepository {
  getOwnedField(userId: string, fieldId: string): Promise<AlertField | null>;
  getPreference(userId: string, fieldId: string): Promise<AlertPreference | null>;
  getEnabledCatalogTypes(): Promise<string[]>;
  createRun(userId: string, fieldId: string): Promise<string>;
  skipRun(runId: string, outcome: Exclude<AlertEvaluationOutcome, "no_event" | "event_detected" | "failed">): Promise<void>;
  failRun(runId: string, errorDetails: string): Promise<void>;
  getLatestCompletedRun(userId: string, fieldId: string): Promise<PreviousAlertRun | null>;
  getActiveEvaluations(userId: string, fieldId: string): Promise<ActiveAlertEvaluation[]>;
  completeRun(input: CompleteAlertEvaluationInput): Promise<CompleteAlertEvaluationResult>;
}

export type AlertEvaluationDependencies = {
  repository: AlertEvaluationRepository;
  forecast?: (input: {
    latitude: number;
    longitude: number;
    field: FieldSettings;
  }) => Promise<{
    decision: HayDecision;
    weather: WeatherSummary;
    timezone: string;
    generatedAt: string;
    forecastReference: string;
  }>;
};

