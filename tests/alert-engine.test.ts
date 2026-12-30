import assert from "node:assert/strict";
import test from "node:test";
import { calculateHayDecision } from "../app/lib/hay-decision";
import { createAlertEvaluationEngine } from "../app/lib/server/alert-engine";
import { planAlertTransitions } from "../app/lib/server/alert-rules";
import {
  ActiveAlertEvaluation,
  AlertEvaluationOutcome,
  AlertStateSnapshot,
  HAY_ALERT_TYPES
} from "../app/lib/server/alert-types";
import {
  AlertEvaluationRepository,
  AlertField,
  AlertPreference,
  CompleteAlertEvaluationInput,
  CompleteAlertEvaluationResult
} from "../app/lib/server/alert-persistence";
import {
  FieldSettings,
  HayDecision,
  WeatherSummary
} from "../app/types/hay";
import { HayForecastServiceResult } from "../app/lib/server/hay-forecast";

const userId = "2e0cd35a-e302-47a1-a89c-b0eb5c99b836";
const otherUserId = "eaf47231-790f-448e-8e2c-8f1c115ffcd7";
const fieldId = "bc856747-2b9c-417d-a028-479b35ed8aab";
const baseTime = new Date("2027-06-01T12:00:00.000Z");
const field: AlertField = {
  id: fieldId,
  name: "North field",
  cropType: "mixed",
  swathDensity: "medium",
  conditioning: "roller",
  harvestMethod: "dry_hay",
  lastCutTiming: "unknown",
  latitude: 41.5,
  longitude: -93.6
};
const weather = makeWeather(baseTime);
const supportedTypes = Object.values(HAY_ALERT_TYPES);

function makeWeather(now: Date, count = 360): WeatherSummary {
  return {
    latitude: 41.5,
    longitude: -93.6,
    timezone: "America/Chicago",
    fetchedAt: now.toISOString(),
    recent: {
      precipitationLast24h: 0,
      lastRainAt: null,
      hoursSinceLastRain: null
    },
    hourly: Array.from({ length: count }, (_, index) => ({
      time: new Date(now.getTime() + index * 3_600_000).toISOString(),
      precipitationProbability: 10,
      precipitationAmount: 0,
      temperature: 72,
      relativeHumidity: 55,
      windSpeed: 8,
      cloudCover: 20,
      sunFactor: 0.8,
      dryingHour: true,
      dewRisk: false
    }))
  };
}

function makeDecision(input: {
  windowExists?: boolean;
  start?: string;
  confidence?: "high" | "medium" | "low";
  score?: number;
  rainProbability?: number;
} = {}): HayDecision {
  const generated = calculateHayDecision({
    field,
    weather,
    now: baseTime.toISOString()
  });
  return {
    ...generated,
    score: input.score ?? 80,
    bestWindow: {
      ...generated.bestWindow,
      exists: input.windowExists ?? true,
      start: input.start ?? "2027-06-02T11:00:00.000Z",
      end: input.start
        ? new Date(new Date(input.start).getTime() + 4 * 3_600_000).toISOString()
        : "2027-06-02T15:00:00.000Z",
      confidence: input.confidence ?? "high"
    },
    breakdown: {
      ...generated.breakdown,
      rain: {
        ...generated.breakdown.rain,
        maxProbability: input.rainProbability ?? 10
      }
    }
  };
}

function makeForecast(
  decision: HayDecision,
  opts: { generatedAt?: string; weather?: WeatherSummary } = {}
): HayForecastServiceResult {
  return {
    decision,
    weather: opts.weather ?? weather,
    location: { latitude: 41.5, longitude: -93.6 },
    timezone: "America/Chicago",
    generatedAt: opts.generatedAt ?? baseTime.toISOString(),
    forecastReference: `fixture:${opts.generatedAt ?? baseTime.toISOString()}`
  };
}

function planInput(
  decision: HayDecision,
  previousState: unknown = null,
  activeEvaluations: ActiveAlertEvaluation[] = [],
  evaluatedAt = baseTime.toISOString()
) {
  return {
    fieldId,
    timezone: "America/Chicago",
    evaluatedAt,
    forecastReference: `fixture:${evaluatedAt}`,
    decision,
    previousState,
    activeEvaluations,
    enabledCatalogTypes: new Set<string>(supportedTypes),
    preferredNotificationTypes: new Set<string>(supportedTypes)
  };
}

class MemoryAlertRepository implements AlertEvaluationRepository {
  field: AlertField | null = field;
  preference: AlertPreference | null = {
    enabled: true,
    alert_types: [...supportedTypes],
    delivery_channels: ["email"]
  };
  catalogTypes: string[] = [...supportedTypes];
  latestState: unknown = null;
  active: ActiveAlertEvaluation[] = [];
  runs: Array<{ id: string; status: string; outcome?: string; state?: unknown }> = [];
  notificationKeys = new Set<string>();
  forecastCalls = 0;
  completionError: Error | null = null;
  private nextId = 0;

  async getOwnedField(requestUserId: string): Promise<AlertField | null> {
    return this.field?.id === fieldId && requestUserId === userId ? this.field : null;
  }

  async getPreference(): Promise<AlertPreference | null> {
    return this.preference;
  }

  async getEnabledCatalogTypes() {
    return this.catalogTypes;
  }

  async createRun() {
    const id = `run-${++this.nextId}`;
    this.runs.push({ id, status: "running" });
    return id;
  }

  async skipRun(runId: string, outcome: AlertEvaluationOutcome) {
    const run = this.runs.find((candidate) => candidate.id === runId)!;
    run.status = "skipped";
    run.outcome = outcome;
  }

  async failRun(runId: string) {
    const run = this.runs.find((candidate) => candidate.id === runId)!;
    run.status = "failed";
    run.outcome = "failed";
  }

  async getLatestCompletedRun() {
    return this.latestState === null ? null : { state_snapshot: this.latestState };
  }

  async getActiveEvaluations() {
    return [...this.active];
  }

  async completeRun(input: CompleteAlertEvaluationInput): Promise<CompleteAlertEvaluationResult> {
    if (this.completionError) throw this.completionError;
    const run = this.runs.find((candidate) => candidate.id === input.runId)!;
    const stale = this.latestState !== null &&
      new Date((this.latestState as AlertStateSnapshot).evaluatedAt).getTime() >
        new Date(input.evaluatedAt).getTime();

    if (stale) {
      run.status = "completed";
      run.outcome = "no_event";
      return { outcome: "no_event", stale: true, events: [], notificationCount: 0 };
    }

    this.active = this.active.filter(
      (event) => !input.resolveEventIds.includes(event.id)
    );
    const events: CompleteAlertEvaluationResult["events"] = [];
    let notificationCount = 0;
    for (const proposed of input.activeEvents) {
      const activeEvent = this.active.find(
        (event) =>
          event.alert_type === proposed.alertType &&
          event.event_identifier === proposed.eventIdentifier
      );
      if (activeEvent) continue;

      const evaluationId = `evaluation-${++this.nextId}`;
      const occurrenceId = `occurrence-${this.nextId}`;
      this.active.push({
        id: evaluationId,
        alert_type: proposed.alertType,
        event_identifier: proposed.eventIdentifier,
        conditions: proposed.conditions
      });
      const notificationPending = proposed.notify;
      if (notificationPending) {
        this.notificationKeys.add(`hay-alert:${occurrenceId}`);
        notificationCount += 1;
      }
      events.push({
        evaluationId,
        occurrenceId,
        alertType: proposed.alertType,
        eventIdentifier: proposed.eventIdentifier,
        notificationPending
      });
    }

    this.latestState = input.stateSnapshot;
    run.status = "completed";
    run.outcome = events.length > 0 ? "event_detected" : "no_event";
    run.state = input.stateSnapshot;
    return {
      outcome: events.length > 0 ? "event_detected" : "no_event",
      stale: false,
      events,
      notificationCount
    };
  }
}

function makeEngine(
  repository: MemoryAlertRepository,
  forecast: (input: {
    latitude: number;
    longitude: number;
    field: FieldSettings;
  }) => Promise<HayForecastServiceResult>
) {
  return createAlertEvaluationEngine({ repository, forecast });
}

test("first qualified window creates a developing event", () => {
  const plan = planAlertTransitions(planInput(makeDecision()));
  assert.equal(plan.activeEvents.length, 1);
  assert.equal(plan.activeEvents[0].alertType, HAY_ALERT_TYPES.developing);
  assert.equal(plan.activeEvents[0].notify, true);
  assert.match(plan.activeEvents[0].eventIdentifier, /dry_hay:2027-06-02$/);
});

test("repeated evaluation of the same opportunity is not a new transition", () => {
  const first = planAlertTransitions(planInput(makeDecision()));
  const active = [{
    id: "evaluation-dev",
    alert_type: HAY_ALERT_TYPES.developing,
    event_identifier: first.activeEvents[0].eventIdentifier,
    conditions: first.activeEvents[0].conditions
  }];
  const nextAt = new Date(baseTime.getTime() + 6 * 3_600_000).toISOString();
  const repeated = planAlertTransitions(
    planInput(makeDecision(), first.stateSnapshot, active, nextAt)
  );
  assert.equal(repeated.detectedTransitions.length, 0);
  assert.equal(repeated.activeEvents[0].notify, false);
  assert.equal(repeated.activeEvents[0].eventIdentifier, first.activeEvents[0].eventIdentifier);
  assert.deepEqual(repeated.resolveEventIds, []);
});

test("material deterioration emits one deterioration transition", () => {
  const first = planAlertTransitions(planInput(makeDecision()));
  const active = [{
    id: "evaluation-dev",
    alert_type: HAY_ALERT_TYPES.developing,
    event_identifier: first.activeEvents[0].eventIdentifier,
    conditions: first.activeEvents[0].conditions
  }];
  const deteriorated = planAlertTransitions(
    planInput(
      makeDecision({ score: 60, rainProbability: 35 }),
      first.stateSnapshot,
      active,
      new Date(baseTime.getTime() + 6 * 3_600_000).toISOString()
    )
  );
  assert.equal(deteriorated.activeEvents[0].alertType, HAY_ALERT_TYPES.deteriorating);
  assert.equal(deteriorated.activeEvents[0].notify, true);
  assert.deepEqual(deteriorated.resolveEventIds, ["evaluation-dev"]);
});

test("minor forecast fluctuation does not alert", () => {
  const first = planAlertTransitions(planInput(makeDecision()));
  const repeated = planAlertTransitions(
    planInput(
      makeDecision({ score: 74, rainProbability: 15 }),
      first.stateSnapshot,
      [],
      new Date(baseTime.getTime() + 6 * 3_600_000).toISOString()
    )
  );
  assert.equal(repeated.detectedTransitions.length, 0);
  assert.equal(repeated.activeEvents[0].notify, false);
});

test("low confidence window is not favorable and deteriorates prior opportunity", () => {
  const first = planAlertTransitions(planInput(makeDecision()));
  const plan = planAlertTransitions(
    planInput(
      makeDecision({ confidence: "low" }),
      first.stateSnapshot,
      [],
      new Date(baseTime.getTime() + 6 * 3_600_000).toISOString()
    )
  );
  assert.equal(plan.activeEvents[0].alertType, HAY_ALERT_TYPES.deteriorating);
  assert.equal(plan.activeEvents[0].notify, true);
});

test("recovery and a genuinely new window create new developing occurrences", () => {
  const first = planAlertTransitions(planInput(makeDecision()));
  const deteriorated = planAlertTransitions(
    planInput(
      makeDecision({ windowExists: false }),
      first.stateSnapshot,
      [],
      new Date(baseTime.getTime() + 6 * 3_600_000).toISOString()
    )
  );
  const recoveredAt = new Date(baseTime.getTime() + 12 * 3_600_000).toISOString();
  const recovered = planAlertTransitions(
    planInput(makeDecision(), deteriorated.stateSnapshot, [], recoveredAt)
  );
  assert.equal(recovered.activeEvents[0].alertType, HAY_ALERT_TYPES.developing);
  assert.equal(recovered.activeEvents[0].notify, true);

  const newWindow = planAlertTransitions(
    planInput(
      makeDecision({ start: "2027-06-04T11:00:00.000Z" }),
      first.stateSnapshot,
      [],
      new Date(baseTime.getTime() + 12 * 3_600_000).toISOString()
    )
  );
  assert.equal(newWindow.activeEvents.length, 2);
  assert.equal(newWindow.activeEvents[0].alertType, HAY_ALERT_TYPES.deteriorating);
  assert.equal(newWindow.activeEvents[1].alertType, HAY_ALERT_TYPES.developing);
});

test("adjacent opportunity windows retain the stable event identifier", () => {
  const first = planAlertTransitions(planInput(makeDecision()));
  const shifted = planAlertTransitions(
    planInput(
      makeDecision({ start: "2027-06-03T11:00:00.000Z" }),
      first.stateSnapshot,
      [],
      new Date(baseTime.getTime() + 6 * 3_600_000).toISOString()
    )
  );
  assert.equal(shifted.activeEvents.length, 1);
  assert.equal(
    shifted.activeEvents[0].eventIdentifier,
    first.activeEvents[0].eventIdentifier
  );
  assert.equal(shifted.activeEvents[0].notify, false);
});

test("evaluation engine skips disabled alerts and does not fetch weather", async () => {
  const repository = new MemoryAlertRepository();
  repository.preference = { enabled: false, alert_types: [], delivery_channels: [] };
  const evaluate = makeEngine(repository, async () => {
    repository.forecastCalls += 1;
    return makeForecast(makeDecision());
  });
  const result = await evaluate({ userId, fieldId });
  assert.equal(result.outcome, "alerts_disabled");
  assert.equal(repository.forecastCalls, 0);
  assert.equal(repository.runs[0].status, "skipped");
});

test("disabled individual alert types create no notification records", async () => {
  const repository = new MemoryAlertRepository();
  repository.preference = { enabled: true, alert_types: [], delivery_channels: ["email"] };
  const evaluate = makeEngine(repository, async () => makeForecast(makeDecision()));
  const result = await evaluate({ userId, fieldId });
  assert.equal(result.outcome, "event_detected");
  assert.equal(result.notificationCount, 0);
  assert.equal(result.events.every((event) => !event.notificationPending), true);
  assert.equal(repository.notificationKeys.size, 0);
});

test("only persisted selected alert types can create notifications", async () => {
  const repository = new MemoryAlertRepository();
  repository.preference = {
    enabled: true,
    alert_types: [HAY_ALERT_TYPES.deteriorating],
    delivery_channels: ["email"]
  };
  const evaluate = makeEngine(repository, async () => makeForecast(makeDecision()));
  const result = await evaluate({ userId, fieldId });
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].alertType, HAY_ALERT_TYPES.developing);
  assert.equal(result.notificationCount, 0);
});

test("evaluation engine rejects another user's field", async () => {
  const repository = new MemoryAlertRepository();
  const evaluate = makeEngine(repository, async () => makeForecast(makeDecision()));
  await assert.rejects(
    evaluate({ userId: otherUserId, fieldId }),
    (error: unknown) =>
      error instanceof Error && error.name === "AlertEvaluationError" &&
      "code" in error && error.code === "FIELD_NOT_FOUND"
  );
  assert.equal(repository.runs.length, 0);
});

test("deleted field is unavailable and cannot be evaluated", async () => {
  const repository = new MemoryAlertRepository();
  repository.field = null;
  const evaluate = makeEngine(repository, async () => makeForecast(makeDecision()));
  await assert.rejects(evaluate({ userId, fieldId }));
  assert.equal(repository.runs.length, 0);
});

test("unsupported catalog types skip evaluation", async () => {
  const repository = new MemoryAlertRepository();
  repository.catalogTypes = ["cut_window"];
  const evaluate = makeEngine(repository, async () => makeForecast(makeDecision()));
  const result = await evaluate({ userId, fieldId });
  assert.equal(result.outcome, "no_supported_alert_types");
  assert.equal(repository.forecastCalls, 0);
});

test("incomplete forecasts fail safely without replacing previous state", async () => {
  const repository = new MemoryAlertRepository();
  const oldState = planAlertTransitions(planInput(makeDecision())).stateSnapshot;
  repository.latestState = oldState;
  const evaluate = makeEngine(repository, async () =>
    makeForecast(makeDecision(), { weather: makeWeather(baseTime, 12) })
  );
  await assert.rejects(evaluate({ userId, fieldId }));
  assert.equal(repository.latestState, oldState);
  assert.equal(repository.runs[0].status, "failed");
  assert.equal(repository.active.length, 0);
});

test("provider failures are recorded as failed and preserve prior state", async () => {
  const repository = new MemoryAlertRepository();
  const oldState = planAlertTransitions(planInput(makeDecision())).stateSnapshot;
  repository.latestState = oldState;
  const evaluate = makeEngine(repository, async () => {
    throw new Error("provider offline");
  });
  await assert.rejects(evaluate({ userId, fieldId }));
  assert.equal(repository.latestState, oldState);
  assert.equal(repository.runs[0].outcome, "failed");
  assert.equal(repository.active.length, 0);
});

test("persistence failure marks the run failed without replacing prior state", async () => {
  const repository = new MemoryAlertRepository();
  const oldState = planAlertTransitions(planInput(makeDecision())).stateSnapshot;
  repository.latestState = oldState;
  repository.completionError = new Error("database unavailable");
  const evaluate = makeEngine(repository, async () => makeForecast(makeDecision()));
  await assert.rejects(evaluate({ userId, fieldId }));
  assert.equal(repository.latestState, oldState);
  assert.equal(repository.runs[0].outcome, "failed");
  assert.equal(repository.active.length, 0);
});

test("no-event evaluations are persisted as completed runs", async () => {
  const repository = new MemoryAlertRepository();
  const evaluate = makeEngine(
    repository,
    async () => makeForecast(makeDecision({ windowExists: false }))
  );
  const result = await evaluate({ userId, fieldId });
  assert.equal(result.status, "completed");
  assert.equal(result.outcome, "no_event");
  assert.equal(repository.runs[0].status, "completed");
  assert.equal(repository.runs[0].outcome, "no_event");
});

test("repeated concurrent evaluations persist one event and one notification", async () => {
  const repository = new MemoryAlertRepository();
  const evaluate = makeEngine(repository, async () => makeForecast(makeDecision()));
  const results = await Promise.all([
    evaluate({ userId, fieldId }),
    evaluate({ userId, fieldId })
  ]);
  assert.equal(repository.active.length, 1);
  assert.equal(repository.notificationKeys.size, 1);
  assert.equal(results.reduce((sum, result) => sum + result.notificationCount, 0), 1);
});
