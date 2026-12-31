import assert from "node:assert/strict";
import test from "node:test";
import { calculateHayDecision } from "../app/lib/hay-decision";
import {
  createHayForecastService,
  HayForecastServiceError
} from "../app/lib/server/hay-forecast";
import { FieldSettings, WeatherSummary } from "../app/types/hay";
import { fetchWeather } from "../app/lib/weather";

const field: FieldSettings = {
  name: "Test field",
  cropType: "mixed",
  swathDensity: "medium",
  conditioning: "roller",
  harvestMethod: "dry_hay",
  lastCutTiming: "unknown",
  latitude: 41.5,
  longitude: -93.6
};

const weather: WeatherSummary = {
  latitude: 41.5,
  longitude: -93.6,
  timezone: "America/Chicago",
  fetchedAt: "2027-06-01T12:00:00.000Z",
  recent: {
    precipitationLast24h: 0,
    lastRainAt: null,
    hoursSinceLastRain: null
  },
  hourly: Array.from({ length: 336 }, (_, index) => ({
    time: new Date(Date.UTC(2027, 5, 1, 12 + index)).toISOString(),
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

test("weather provider rejects incomplete hourly values before normalization", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    latitude: 41.5,
    longitude: -93.6,
    timezone: "America/Chicago",
    hourly: {
      time: ["2027-06-01T12:00"],
      precipitation_probability: [null],
      precipitation: [0],
      temperature_2m: [72],
      relative_humidity_2m: [55],
      wind_speed_10m: [8],
      cloud_cover: [20]
    }
  }), { status: 200 });
  try {
    await assert.rejects(() => fetchWeather(41.5001, -93.6001), /incomplete hourly forecast/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("service decision matches the authoritative engine", async () => {
  const service = createHayForecastService(async () => weather);
  const result = await service({ latitude: 41.5, longitude: -93.6, field });
  const direct = calculateHayDecision({ field: { ...field, latitude: 41.5, longitude: -93.6 }, weather });

  const { debug: resultDebug, ...resultDecision } = result.decision;
  const { debug: directDebug, ...directDecision } = direct;
  assert.deepEqual(resultDecision, directDecision);
  assert.ok(resultDebug);
  assert.ok(directDebug);
  assert.equal(result.timezone, "America/Chicago");
  assert.deepEqual(result.location, { latitude: 41.5, longitude: -93.6 });
  assert.match(result.forecastReference, /^41\.5,-93\.6:/);
});

test("service rejects invalid coordinates", async () => {
  const service = createHayForecastService(async () => weather);
  await assert.rejects(
    service({ latitude: 91, longitude: 0, field }),
    (error: unknown) =>
      error instanceof HayForecastServiceError &&
      error.code === "INVALID_COORDINATES"
  );
});

test("service maps provider failures", async () => {
  const service = createHayForecastService(async () => {
    throw new Error("provider unavailable");
  });
  await assert.rejects(
    service({ latitude: 41.5, longitude: -93.6, field }),
    (error: unknown) =>
      error instanceof HayForecastServiceError &&
      error.code === "WEATHER_UNAVAILABLE"
  );
});

test("service rejects incomplete forecasts", async () => {
  const service = createHayForecastService(async () => ({
    ...weather,
    hourly: []
  }));
  await assert.rejects(
    service({ latitude: 41.5, longitude: -93.6, field }),
    (error: unknown) =>
      error instanceof HayForecastServiceError &&
      error.code === "INCOMPLETE_FORECAST"
  );
});

test("service does not require browser globals", async () => {
  const service = createHayForecastService(async () => weather);
  const result = await service({ latitude: 41.5, longitude: -93.6, field });
  assert.ok(result.generatedAt);
});
