import { Confidence, HayDecision } from "@/app/types/hay";
import {
  ActiveAlertEvaluation,
  AlertEventUpsert,
  AlertTransitionPlan,
  HAY_ALERT_TYPES,
  HayAlertType,
  OpportunityBaseline,
  TrackedOpportunity
} from "@/app/lib/server/alert-types";

export const ALERT_RULE_THRESHOLDS = {
  minimumConfidence: "medium",
  materialScoreDrop: 15,
  materialRainProbabilityIncrease: 20,
  relatedWindowDistanceHours: 30
} as const;

export class IncompleteAlertForecastError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IncompleteAlertForecastError";
  }
}

export type AlertRulesInput = {
  fieldId: string;
  timezone: string;
  evaluatedAt: string;
  forecastReference: string;
  decision: HayDecision;
  previousState: unknown;
  activeEvaluations: ActiveAlertEvaluation[];
  enabledCatalogTypes: ReadonlySet<string>;
  preferredNotificationTypes: ReadonlySet<string>;
};

export function planAlertTransitions(input: AlertRulesInput): AlertTransitionPlan {
  const previous = parsePreviousState(input.previousState);
  const current = getFavorableOpportunity(input.decision);
  const sameOpportunity = !!(
    previous &&
    current &&
    isSameOpportunity(previous, current)
  );
  const events: AlertEventUpsert[] = [];
  const detectedTransitions: AlertTransitionPlan["detectedTransitions"] = [];
  let nextOpportunity: TrackedOpportunity | null = null;

  if (current && sameOpportunity && previous) {
    const baseline = previous.baseline;
    if (previous.condition === "deteriorated") {
      if (hasRecovered(current, baseline)) {
        nextOpportunity = { ...current, eventIdentifier: previous.eventIdentifier, baseline, condition: "favorable" };
        addEvent(
          events,
          detectedTransitions,
          input,
          HAY_ALERT_TYPES.developing,
          nextOpportunity,
          true,
          { before: previous, after: current, reason: "recovered" }
        );
      } else {
        nextOpportunity = { ...current, eventIdentifier: previous.eventIdentifier, baseline, condition: "deteriorated" };
        addEvent(
          events,
          detectedTransitions,
          input,
          HAY_ALERT_TYPES.deteriorating,
          nextOpportunity,
          false,
          { before: previous, after: current, reason: "still_deteriorated" }
        );
      }
    } else if (isMateriallyWorse(current, previous)) {
      nextOpportunity = { ...current, eventIdentifier: previous.eventIdentifier, baseline, condition: "deteriorated" };
      addEvent(
        events,
        detectedTransitions,
        input,
        HAY_ALERT_TYPES.deteriorating,
        nextOpportunity,
        true,
        { before: previous, after: current, reason: "material_deterioration" }
      );
    } else {
      nextOpportunity = { ...current, eventIdentifier: previous.eventIdentifier, baseline, condition: "favorable" };
      addEvent(
        events,
        detectedTransitions,
        input,
        HAY_ALERT_TYPES.developing,
        nextOpportunity,
        false,
        { before: previous, after: current, reason: "ongoing" }
      );
    }
  } else if (current) {
    if (previous?.condition === "favorable") {
      const oldOpportunity: TrackedOpportunity = {
        ...previous,
        condition: "deteriorated"
      };
      addEvent(
        events,
        detectedTransitions,
        input,
        HAY_ALERT_TYPES.deteriorating,
        oldOpportunity,
        true,
        { before: previous, after: current, reason: "opportunity_shifted" }
      );
    }

    nextOpportunity = {
      ...current,
      eventIdentifier: getStableEventIdentifier(input, current),
      baseline: baselineFrom(current),
      condition: "favorable"
    };
    addEvent(
      events,
      detectedTransitions,
      input,
      HAY_ALERT_TYPES.developing,
      nextOpportunity,
      true,
      { before: previous, after: current, reason: previous ? "new_opportunity" : "first_detection" }
    );
  } else if (previous) {
    nextOpportunity = { ...previous, condition: "deteriorated" };
    addEvent(
      events,
      detectedTransitions,
      input,
      HAY_ALERT_TYPES.deteriorating,
      nextOpportunity,
      previous.condition === "favorable",
      { before: previous, after: null, reason: "no_qualified_window" }
    );
  }

  const desiredKeys = new Set(
    events.map((event) => `${event.alertType}\u0000${event.eventIdentifier}`)
  );
  const supportedEngineTypes = new Set<string>(Object.values(HAY_ALERT_TYPES));
  const resolveEventIds = input.activeEvaluations
    .filter(
      (evaluation) =>
        supportedEngineTypes.has(evaluation.alert_type) &&
        !desiredKeys.has(`${evaluation.alert_type}\u0000${evaluation.event_identifier}`)
    )
    .map((evaluation) => evaluation.id);

  return {
    stateSnapshot: {
      version: 1,
      evaluatedAt: input.evaluatedAt,
      opportunity: nextOpportunity
    },
    activeEvents: events,
    resolveEventIds,
    detectedTransitions
  };
}

function getFavorableOpportunity(decision: HayDecision): Omit<TrackedOpportunity, "eventIdentifier" | "baseline" | "condition"> | null {
  const window = decision.bestWindow;
  if (!window.exists || window.confidence === "low") return null;
  const confidence = window.confidence;
  if (
    confidenceRank(confidence) < confidenceRank(ALERT_RULE_THRESHOLDS.minimumConfidence)
  ) {
    return null;
  }

  const windowStart = new Date(window.start);
  const windowEnd = new Date(window.end);
  const score = decision.score;
  const rainProbability = decision.breakdown.rain.maxProbability;

  if (
    !Number.isFinite(windowStart.getTime()) ||
    !Number.isFinite(windowEnd.getTime()) ||
    windowEnd <= windowStart ||
    !Number.isFinite(score) ||
    !Number.isFinite(rainProbability)
  ) {
    return null;
  }

  return {
    harvestMethod: decision.harvestMethod,
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    confidence,
    score,
    rainProbability
  };
}

function getStableEventIdentifier(input: AlertRulesInput, opportunity: Pick<TrackedOpportunity, "harvestMethod" | "windowStart">) {
  const start = new Date(opportunity.windowStart);
  const priorActive = input.activeEvaluations.find((evaluation) => {
    if (
      evaluation.alert_type !== HAY_ALERT_TYPES.developing &&
      evaluation.alert_type !== HAY_ALERT_TYPES.deteriorating
    ) {
      return false;
    }
    const previousWindowStart = getConditionWindowStart(evaluation.conditions);
    return (
      previousWindowStart !== null &&
      Math.abs(hoursBetween(start, previousWindowStart)) <= ALERT_RULE_THRESHOLDS.relatedWindowDistanceHours &&
      getConditionHarvestMethod(evaluation.conditions) === opportunity.harvestMethod
    );
  });
  if (priorActive) return priorActive.event_identifier;

  const localDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: input.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(start);
  return `${input.fieldId}:${opportunity.harvestMethod}:${localDay}`;
}

function isSameOpportunity(
  previous: TrackedOpportunity,
  current: Pick<TrackedOpportunity, "harvestMethod" | "windowStart">
) {
  return (
    previous.harvestMethod === current.harvestMethod &&
    Math.abs(hoursBetween(new Date(previous.windowStart), new Date(current.windowStart))) <=
      ALERT_RULE_THRESHOLDS.relatedWindowDistanceHours
  );
}

function isMateriallyWorse(
  current: Pick<TrackedOpportunity, "score" | "rainProbability">,
  previous: Pick<TrackedOpportunity, "score" | "rainProbability">
) {
  return (
    previous.score - current.score >= ALERT_RULE_THRESHOLDS.materialScoreDrop ||
    current.rainProbability - previous.rainProbability >= ALERT_RULE_THRESHOLDS.materialRainProbabilityIncrease
  );
}

function hasRecovered(
  current: Pick<TrackedOpportunity, "score" | "rainProbability">,
  baseline: OpportunityBaseline
) {
  return (
    baseline.score - current.score < ALERT_RULE_THRESHOLDS.materialScoreDrop &&
    current.rainProbability - baseline.rainProbability <
      ALERT_RULE_THRESHOLDS.materialRainProbabilityIncrease
  );
}

function addEvent(
  events: AlertEventUpsert[],
  transitions: AlertTransitionPlan["detectedTransitions"],
  input: AlertRulesInput,
  alertType: HayAlertType,
  opportunity: TrackedOpportunity,
  transitioned: boolean,
  detail: Record<string, unknown>
) {
  if (!input.enabledCatalogTypes.has(alertType)) return;
  const existing = events.find(
    (event) => event.alertType === alertType && event.eventIdentifier === opportunity.eventIdentifier
  );
  const event: AlertEventUpsert = {
    alertType,
    eventIdentifier: opportunity.eventIdentifier,
    conditions: {
      evaluatedAt: input.evaluatedAt,
      forecastReference: input.forecastReference,
      timezone: input.timezone,
      opportunity,
      detail
    },
    notify: transitioned && input.preferredNotificationTypes.has(alertType)
  };

  if (existing) {
    existing.conditions = event.conditions;
    existing.notify ||= event.notify;
    return;
  }
  events.push(event);
  if (transitioned) transitions.push({ alertType, eventIdentifier: opportunity.eventIdentifier });
}

function parsePreviousState(value: unknown): TrackedOpportunity | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || value === null || !("version" in value) || !("opportunity" in value)) {
    throw new IncompleteAlertForecastError("Previous alert state is malformed.");
  }
  const snapshot = value as { version: unknown; opportunity: unknown };
  if (snapshot.version !== 1) throw new IncompleteAlertForecastError("Previous alert state version is unsupported.");
  if (snapshot.opportunity === null) return null;

  const opportunity = snapshot.opportunity as Partial<TrackedOpportunity>;
  if (
    typeof opportunity.eventIdentifier !== "string" ||
    typeof opportunity.windowStart !== "string" ||
    typeof opportunity.windowEnd !== "string" ||
    typeof opportunity.harvestMethod !== "string" ||
    typeof opportunity.score !== "number" ||
    typeof opportunity.rainProbability !== "number" ||
    (opportunity.condition !== "favorable" && opportunity.condition !== "deteriorated") ||
    !opportunity.baseline ||
    typeof opportunity.baseline.score !== "number" ||
    typeof opportunity.baseline.rainProbability !== "number"
  ) {
    throw new IncompleteAlertForecastError("Previous opportunity state is malformed.");
  }
  return opportunity as TrackedOpportunity;
}

function baselineFrom(opportunity: Pick<TrackedOpportunity, "score" | "rainProbability">): OpportunityBaseline {
  return { score: opportunity.score, rainProbability: opportunity.rainProbability };
}

function confidenceRank(confidence: Confidence) {
  return confidence === "high" ? 2 : confidence === "medium" ? 1 : 0;
}

function hoursBetween(left: Date, right: Date) {
  return (left.getTime() - right.getTime()) / 3_600_000;
}

function getConditionWindowStart(conditions: Record<string, unknown> | null) {
  if (!conditions || typeof conditions.opportunity !== "object" || conditions.opportunity === null) return null;
  const start = (conditions.opportunity as { windowStart?: unknown }).windowStart;
  if (typeof start !== "string" || !Number.isFinite(new Date(start).getTime())) return null;
  return new Date(start);
}

function getConditionHarvestMethod(conditions: Record<string, unknown> | null) {
  if (!conditions || typeof conditions.opportunity !== "object" || conditions.opportunity === null) return null;
  const method = (conditions.opportunity as { harvestMethod?: unknown }).harvestMethod;
  return method === "dry_hay" || method === "baleage" ? method : null;
}
