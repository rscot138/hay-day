import { calculateHayDecision } from "@/app/lib/hay-decision";
import { fetchWeather } from "@/app/lib/weather";
import { FieldSettings, HayDecision, WeatherSummary } from "@/app/types/hay";

export type HayForecastServiceInput = {
  latitude: number;
  longitude: number;
  field: FieldSettings;
};

export type HayForecastServiceResult = {
  decision: HayDecision;
  weather: WeatherSummary;
  location: {
    latitude: number;
    longitude: number;
  };
  timezone: string;
  generatedAt: string;
  forecastReference: string;
};

export type ForecastWeatherFetcher = (
  latitude: number,
  longitude: number
) => Promise<WeatherSummary>;

export type HayForecastServiceErrorCode =
  | "INVALID_COORDINATES"
  | "WEATHER_UNAVAILABLE"
  | "INCOMPLETE_FORECAST"
  | "CALCULATION_FAILED";

export class HayForecastServiceError extends Error {
  constructor(
    public readonly code: HayForecastServiceErrorCode,
    message: string,
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = "HayForecastServiceError";
  }
}

export function createHayForecastService(
  weatherFetcher: ForecastWeatherFetcher = fetchWeather
) {
  return async function runHayForecast(
    input: HayForecastServiceInput
  ): Promise<HayForecastServiceResult> {
    if (
      !Number.isFinite(input.latitude) ||
      !Number.isFinite(input.longitude) ||
      input.latitude < -90 ||
      input.latitude > 90 ||
      input.longitude < -180 ||
      input.longitude > 180
    ) {
      throw new HayForecastServiceError(
        "INVALID_COORDINATES",
        "A valid latitude and longitude are required."
      );
    }

    let weather: WeatherSummary;
    try {
      weather = await weatherFetcher(input.latitude, input.longitude);
    } catch (error) {
      throw new HayForecastServiceError(
        "WEATHER_UNAVAILABLE",
        "Weather data is temporarily unavailable.",
        error
      );
    }

    if (
      !weather ||
      !weather.timezone ||
      !Array.isArray(weather.hourly) ||
      weather.hourly.length === 0
    ) {
      throw new HayForecastServiceError(
        "INCOMPLETE_FORECAST",
        "Weather data did not include a usable forecast."
      );
    }

    const generatedAt = new Date().toISOString();
    let decision: HayDecision;
    try {
      decision = calculateHayDecision({
        field: {
          ...input.field,
          latitude: weather.latitude,
          longitude: weather.longitude
        },
        weather
      });
    } catch (error) {
      throw new HayForecastServiceError(
        "CALCULATION_FAILED",
        "The hay forecast could not be calculated.",
        error
      );
    }

    return {
      decision,
      weather,
      location: {
        latitude: weather.latitude,
        longitude: weather.longitude
      },
      timezone: weather.timezone,
      generatedAt,
      forecastReference: `${weather.latitude},${weather.longitude}:${weather.fetchedAt}`
    };
  };
}

export const runHayForecast = createHayForecastService();
