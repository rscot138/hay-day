import assert from "node:assert/strict";
import test from "node:test";
import {
  getFreeEligibleFieldId,
  parseFieldSettings,
  SavedField
} from "../app/lib/field-management";
import { rankFieldDecisions } from "../app/lib/field-priority";
import { getEvaluationScheduleUpdate } from "../app/lib/evaluation-cadence-rules";
import type { HayDecision } from "../app/types/hay";

const validInput = {
  name: "  North 40  ",
  cropType: "alfalfa",
  swathDensity: "medium",
  conditioning: "roller",
  harvestMethod: "dry_hay",
  lastCutTiming: "unknown",
  latitude: 41.5,
  longitude: -93.6,
  timezone: "America/Chicago"
};

test("field settings validation normalizes names and accepts valid coordinates", () => {
  const parsed = parseFieldSettings(validInput, true);
  assert.equal(parsed?.name, "North 40");
  assert.equal(parsed?.latitude, 41.5);
  assert.equal(parsed?.longitude, -93.6);
  assert.equal(parsed?.timezone, "America/Chicago");
});

test("field settings validation rejects incomplete or invalid data", () => {
  assert.equal(
    parseFieldSettings({ ...validInput, longitude: undefined }),
    null
  );
  assert.equal(parseFieldSettings({ ...validInput, latitude: 91 }), null);
  assert.equal(parseFieldSettings({ ...validInput, timezone: "Not/A_Timezone" }), null);
  assert.equal(parseFieldSettings({ ...validInput, cropType: "corn" }), null);
  assert.equal(parseFieldSettings({ ...validInput, name: " " }, true), null);
  assert.equal(parseFieldSettings({ ...validInput, name: "x".repeat(81) }), null);
});

test("Free field eligibility keeps the oldest active field and ignores archived fields", () => {
  const fields = [
    savedField("later", "Later", "2027-01-02T00:00:00.000Z"),
    savedField("archived", "Archived", "2027-01-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"),
    savedField("earlier", "Earlier", "2027-01-01T00:00:00.000Z")
  ];
  assert.equal(getFreeEligibleFieldId(fields), "earlier");
  assert.equal(getFreeEligibleFieldId([]), null);
});

test("field ranking uses recommendations, window confidence, and rain evidence", () => {
  const ranked = rankFieldDecisions([
    {
      id: "rainy",
      name: "Rainy",
      decision: decision("Proceed With Caution", true, "high", 80, 2)
    },
    {
      id: "good",
      name: "Good",
      decision: decision("Cut Now", true, "medium", 5, 0)
    },
    {
      id: "clear",
      name: "Clear",
      decision: decision("Proceed With Caution", true, "high", 10, 0)
    },
    {
      id: "wait",
      name: "Wait",
      decision: decision("Do Not Cut", false, "low", 0, 0)
    }
  ]);
  assert.deepEqual(ranked.map((field) => field.id), ["good", "clear", "rainy", "wait"]);
});

test("Free downgrade disables excess schedules and Pro upgrade restores billing-disabled schedules", () => {
  const now = new Date("2027-01-01T00:00:00.000Z");
  const downgraded = getEvaluationScheduleUpdate(
    {
      intervalMinutes: 360,
      lastEvaluatedAt: "2026-12-31T23:00:00.000Z",
      enabled: true,
      billingDisabled: false
    },
    true,
    false,
    1440,
    now
  );
  assert.equal(downgraded.enabled, false);
  assert.equal(downgraded.billingDisabled, true);
  assert.equal(downgraded.intervalMinutes, 1440);

  const upgraded = getEvaluationScheduleUpdate(
    {
      intervalMinutes: 1440,
      lastEvaluatedAt: "2026-12-31T23:00:00.000Z",
      enabled: false,
      billingDisabled: true
    },
    true,
    true,
    360,
    now
  );
  assert.equal(upgraded.enabled, true);
  assert.equal(upgraded.billingDisabled, false);
  assert.equal(upgraded.nextEvaluationAt, "2027-01-01T05:00:00.000Z");
});

test("schedule sync preserves user-disabled and archived schedules", () => {
  const now = new Date("2027-01-01T00:00:00.000Z");
  const userDisabled = getEvaluationScheduleUpdate(
    {
      intervalMinutes: 1440,
      lastEvaluatedAt: null,
      enabled: false,
      billingDisabled: false
    },
    true,
    true,
    1440,
    now
  );
  assert.equal(userDisabled.enabled, undefined);
  assert.equal(userDisabled.billingDisabled, undefined);

  const archived = getEvaluationScheduleUpdate(
    {
      intervalMinutes: 360,
      lastEvaluatedAt: null,
      enabled: true,
      billingDisabled: false
    },
    false,
    false,
    360,
    now
  );
  assert.equal(archived.enabled, false);
  assert.equal(archived.billingDisabled, undefined);
});

function savedField(
  id: string,
  name: string,
  createdAt: string,
  archivedAt: string | null = null
): SavedField {
  return {
    id,
    name,
    cropType: "alfalfa",
    swathDensity: "medium",
    conditioning: "roller",
    harvestMethod: "dry_hay",
    lastCutTiming: "unknown",
    timezone: null,
    createdAt,
    updatedAt: createdAt,
    archivedAt,
    isLocked: false,
    alertsEligible: true
  };
}

function decision(
  recommendation: string,
  hasWindow: boolean,
  confidence: "high" | "medium" | "low",
  rainProbability: number,
  rainAmount: number
): HayDecision {
  return {
    score: 50,
    recommendation,
    reasons: [],
    dryingHours: 0,
    bestWindow: {
      exists: hasWindow,
      start: "",
      end: "",
      startLabel: "",
      endLabel: "",
      dayLabel: "",
      confidence,
      message: "",
      reasons: []
    },
    tedding: { recommended: false, window: "", savedDays: 0, message: "" },
    timeline: { cut: "", rake: "", bale: "" },
    comparison: {
      withTedding: { baleTime: "", risk: "Low" },
      withoutTedding: { baleTime: "", risk: "Low" }
    },
    breakdown: {
      drying: {
        summary: "",
        sunHours: 0,
        dryingHours: 0,
        averageWind: 0,
        averageHumidity: 0
      },
      rain: {
        summary: "",
        nextRainAt: null,
        maxProbability: rainProbability,
        amountDuringCuring: rainAmount
      },
      field: {
        summary: "",
        residualPenalty: 0,
        dewPenalty: 0,
        baseDryingHours: 0
      }
    },
    harvestMethod: "dry_hay"
  };
}
