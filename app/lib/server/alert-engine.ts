import { HayForecastServiceResult, runHayForecast } from "@/app/lib/server/hay-forecast";
import {
  AlertEvaluationDependencies,
  CompleteAlertEvaluationInput
} from "@/app/lib/server/alert-persistence";
import {
  AlertEvaluationOutcome,
  AlertEvaluationResult,
  AlertStateSnapshot,
  HAY_ALERT_TYPES
} from "@/app/lib/server/alert-types";
import {
  IncompleteAlertForecastError,
  planAlertTransitions
} from "@/app/lib/server/alert-rules";
import { HayForecastServiceError } from "@/app/lib/server/hay-forecast";

const IMPLEMENTED_ALERT_TYPES = Object.values(HAY_ALERT_TYPES);

export type TrustedAlertEvaluationRequest = {
  userId: string;
  fieldId: string;
};

export type AlertEvaluationErrorCode =
  | "FIELD_NOT_FOUND"
  | "INVALID_EVALUATION_CONTEXT"
  | "INVALID_COORDINATES"
  | "INCOMPLETE_FORECAST"
  | "WEATHER_UNAVAILABLE"
  | "CALCULATION_FAILED"
  | "ALERT_EVALUATION_FAILED";

export class AlertEvaluationError extends Error {
  constructor(
    public readonly code: AlertEvaluationErrorCode,
    message: string,
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = "AlertEvaluationError";
  }
}

export function createAlertEvaluationEngine(dependencies: AlertEvaluationDependencies) {
  const { repository } = dependencies;
  const forecast = dependencies.forecast ?? runHayForecast;

  return async function evaluateFieldAlerts(
    request: TrustedAlertEvaluationRequest
  ): Promise<AlertEvaluationResult> {
    if (!isUuid(request.userId) || !isUuid(request.fieldId)) {
      throw new AlertEvaluationError(
        "INVALID_EVALUATION_CONTEXT",
        "A trusted user and field identifier are required."
      );
    }

    const field = await repository.getOwnedField(request.userId, request.fieldId);
    if (!field) {
      throw new AlertEvaluationError(
        "FIELD_NOT_FOUND",
        "The field was not found for this user."
      );
    }

    const runId = await repository.createRun(request.userId, request.fieldId);
    try {
      const preference = await repository.getPreference(request.userId, request.fieldId);
      if (!preference?.enabled) {
        await repository.skipRun(runId, "alerts_disabled");
        return skipped(runId, "alerts_disabled");
      }

      const enabledCatalogTypes = new Set(await repository.getEnabledCatalogTypes());
      const supportedTypes = IMPLEMENTED_ALERT_TYPES.filter((type) =>
        enabledCatalogTypes.has(type)
      );
      if (supportedTypes.length === 0) {
        await repository.skipRun(runId, "no_supported_alert_types");
        return skipped(runId, "no_supported_alert_types");
      }

      if (
        typeof field.latitude !== "number" ||
        typeof field.longitude !== "number" ||
        !Number.isFinite(field.latitude) ||
        !Number.isFinite(field.longitude)
      ) {
        await repository.skipRun(runId, "missing_coordinates");
        return skipped(runId, "missing_coordinates");
      }

      const preferredNotificationTypes = new Set(
        Array.isArray(preference.alert_types) &&
          Array.isArray(preference.delivery_channels) &&
          preference.delivery_channels.includes("email")
          ? preference.alert_types.filter(
              (type) => supportedTypes.includes(type as (typeof supportedTypes)[number])
            )
          : []
      );
      const forecastResult = await forecast({
        latitude: field.latitude,
        longitude: field.longitude,
        field
      });
      assertUsableForecast(forecastResult);

      const [previousRun, activeEvaluations] = await Promise.all([
        repository.getLatestCompletedRun(request.userId, request.fieldId),
        repository.getActiveEvaluations(request.userId, request.fieldId)
      ]);
      const plan = planAlertTransitions({
        fieldId: request.fieldId,
        timezone: forecastResult.timezone,
        evaluatedAt: forecastResult.generatedAt,
        forecastReference: forecastResult.forecastReference,
        decision: forecastResult.decision,
        previousState: previousRun?.state_snapshot ?? null,
        activeEvaluations,
        enabledCatalogTypes: new Set(supportedTypes),
        preferredNotificationTypes
      });

      const completed = await repository.completeRun({
        runId,
        userId: request.userId,
        fieldId: request.fieldId,
        evaluatedAt: forecastResult.generatedAt,
        forecastReference: forecastResult.forecastReference,
        weatherSnapshot: compactWeatherSnapshot(forecastResult.weather),
        decisionSnapshot: compactDecisionSnapshot(forecastResult.decision),
        stateSnapshot: plan.stateSnapshot,
        resolveEventIds: plan.resolveEventIds,
        activeEvents: plan.activeEvents
      } satisfies CompleteAlertEvaluationInput);

      return {
        runId,
        status: "completed",
        outcome: completed.outcome,
        forecastReference: forecastResult.forecastReference,
        stale: completed.stale,
        events: completed.events,
        notificationCount: completed.notificationCount
      };
    } catch (error) {
      const detail = sanitizeFailure(error);
      try {
        await repository.failRun(runId, detail);
      } catch {
        throw new AlertEvaluationError(
          "ALERT_EVALUATION_FAILED",
          "Alert evaluation failed and its failure status could not be persisted."
        );
      }
      if (error instanceof AlertEvaluationError) throw error;
      if (error instanceof IncompleteAlertForecastError) {
        throw new AlertEvaluationError("INCOMPLETE_FORECAST", error.message, error);
      }
      if (error instanceof HayForecastServiceError) {
        throw new AlertEvaluationError(error.code, error.message, error);
      }
      throw new AlertEvaluationError(
        "ALERT_EVALUATION_FAILED",
        "The alert evaluation could not be completed.",
        error
      );
    }
  };
}

function assertUsableForecast(
  result: Pick<
    HayForecastServiceResult,
    "decision" | "weather" | "timezone" | "generatedAt" | "forecastReference"
  >
) {
  const generatedAt = new Date(result.generatedAt);
  const weather = result.weather;
  if (
    !Number.isFinite(generatedAt.getTime()) ||
    !result.timezone ||
    !result.forecastReference ||
    result.timezone !== weather.timezone ||
    !Number.isFinite(weather.latitude) ||
    !Number.isFinite(weather.longitude) ||
    !Array.isArray(weather.hourly) ||
    weather.hourly.length < 24 ||
    !Number.isFinite(weather.recent.precipitationLast24h) ||
    !Number.isFinite(result.decision.score) ||
    result.decision.score < 0 ||
    result.decision.score > 100 ||
    !Number.isFinite(result.decision.breakdown?.rain?.maxProbability) ||
    result.decision.breakdown.rain.maxProbability < 0 ||
    result.decision.breakdown.rain.maxProbability > 100 ||
    (result.decision.harvestMethod !== "dry_hay" &&
      result.decision.harvestMethod !== "baleage") ||
    typeof result.decision.bestWindow?.exists !== "boolean"
  ) {
    throw new IncompleteAlertForecastError("Forecast response is incomplete.");
  }
  if (
    result.decision.bestWindow.exists &&
    (
      !["high", "medium", "low"].includes(result.decision.bestWindow.confidence) ||
      typeof result.decision.bestWindow.start !== "string" ||
      typeof result.decision.bestWindow.end !== "string" ||
      !Number.isFinite(new Date(result.decision.bestWindow.start).getTime()) ||
      !Number.isFinite(new Date(result.decision.bestWindow.end).getTime()) ||
      new Date(result.decision.bestWindow.end) <= new Date(result.decision.bestWindow.start)
    )
  ) {
    throw new IncompleteAlertForecastError("Forecast best-window details are incomplete.");
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: result.timezone }).format(generatedAt);
  } catch {
    throw new IncompleteAlertForecastError("Forecast timezone is invalid.");
  }

  const usableTimes = weather.hourly.filter((hour) => {
    if (!hour || typeof hour !== "object") return false;
    const time = new Date(hour.time).getTime();
    return Number.isFinite(time) && time >= generatedAt.getTime() - 18 * 3_600_000;
  }).length;
  if (usableTimes < 24) {
    throw new IncompleteAlertForecastError("Forecast has fewer than 24 usable hourly entries.");
  }

  if (
    weather.hourly.some(
      (hour) =>
        !hour ||
        typeof hour !== "object" ||
        !Number.isFinite(hour.precipitationProbability) ||
        !Number.isFinite(hour.precipitationAmount) ||
        !Number.isFinite(hour.temperature) ||
        !Number.isFinite(hour.relativeHumidity) ||
        !Number.isFinite(hour.windSpeed) ||
        !Number.isFinite(hour.cloudCover)
    )
  ) {
    throw new IncompleteAlertForecastError("Forecast contains invalid hourly values.");
  }
}

function sanitizeFailure(error: unknown) {
  if (error instanceof HayForecastServiceError) return `${error.code}: ${error.message}`;
  if (error instanceof IncompleteAlertForecastError) return `INCOMPLETE_FORECAST: ${error.message}`;
  if (error instanceof AlertEvaluationError) return `${error.code}: ${error.message}`;
  return "ALERT_EVALUATION_FAILED: Unexpected alert evaluation failure.";
}

function compactWeatherSnapshot(weather: HayForecastServiceResult["weather"]) {
  return {
    latitude: weather.latitude,
    longitude: weather.longitude,
    timezone: weather.timezone,
    fetchedAt: weather.fetchedAt,
    hourlyCount: weather.hourly.length,
    recent: weather.recent
  };
}

function compactDecisionSnapshot(decision: HayForecastServiceResult["decision"]) {
  return {
    score: decision.score,
    recommendation: decision.recommendation,
    harvestMethod: decision.harvestMethod,
    dryingHours: decision.dryingHours,
    bestWindow: {
      exists: decision.bestWindow.exists,
      start: decision.bestWindow.start,
      end: decision.bestWindow.end,
      confidence: decision.bestWindow.confidence
    },
    breakdown: {
      drying: decision.breakdown.drying,
      rain: decision.breakdown.rain,
      field: decision.breakdown.field
    }
  };
}

function skipped(
  runId: string,
  outcome: Exclude<AlertEvaluationOutcome, "no_event" | "event_detected" | "failed">
): AlertEvaluationResult {
  return {
    runId,
    status: "skipped",
    outcome,
    events: [],
    notificationCount: 0
  };
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
