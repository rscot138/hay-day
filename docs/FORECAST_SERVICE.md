# Hay Days server-side forecast service

## Existing implementation

The authoritative forecast behavior remains in:

- `app/lib/weather.ts`: Open-Meteo retrieval and normalized `WeatherSummary`
  construction.
- `app/lib/hay-decision.ts`: Hay decision scoring, windows, timelines,
  comparisons, and all recommendation thresholds.
- `app/api/hay-decision/route.ts`: existing public forecast request/response
  adapter.
- `app/api/weather/route.ts`: existing public normalized-weather adapter.

The public hay-decision request accepts top-level or field nested latitude and
longitude plus a `FieldSettings` object. Missing field settings are defaulted
by the route. Coordinates are rounded to four decimals by weather retrieval.

The public hay-decision response remains `{ weather, decision }`. The shared
service has additional metadata, but that metadata is not added to the public
response.

## Weather and forecast inputs

The existing application fields are:

- crop type
- swath density
- conditioning
- harvest method
- last-cut timing
- field name
- latitude and longitude

Open-Meteo supplies precipitation probability and amount, temperature, relative
humidity, wind, and cloud cover hourly for one past day and 14 forecast days.
The normalized weather includes provider timezone, fetch timestamp, recent rain
metrics, and derived hourly sun/drying/dew fields.

Forecast calculations currently use the process current time. The engine's
timezone handling is provider/time-string based; the service preserves the
provider timezone in its result rather than introducing a separate timezone
conversion policy.

## Shared service

`app/lib/server/hay-forecast.ts` exposes `runHayForecast` and
`createHayForecastService` for injected weather retrieval in tests. It:

1. validates finite coordinate ranges;
2. calls `fetchWeather`;
3. verifies the normalized forecast is usable;
4. invokes `calculateHayDecision`; and
5. returns decision, weather, location, provider timezone, generation time,
   and a practical forecast reference based on location/fetch timestamp.

The forecast reference is not a provider-issued stable ID. It is a deterministic
consumer hint derived from normalized location and `fetchedAt`.

## Runtime compatibility

The shared module and the current weather/decision modules do not require
browser globals. It can run in Node.js and is used by the existing Edge API.
The weather module's `fetch` `next.revalidate` option is Next.js-specific
fetch metadata; Node/other runtimes should tolerate/ignore unsupported fetch
options, while Next.js supplies 900-second revalidation behavior.

Future Node scheduled processing can call the same `runHayForecast` service.
Browser-only dependencies must not be introduced into this service boundary.

## Caching

The existing process-local `Map` cache is preserved for 15 minutes, and Next
fetch revalidation is requested for 900 seconds. A process-local cache is not
shared across Vercel instances or reliably retained across invocations.
Scheduled processing should therefore treat cache hits as optimization only,
and future durable/shared caching or forecast snapshot storage should be
explicit rather than assumed.

## Error handling

The service distinguishes invalid coordinates, weather-provider failures,
incomplete forecasts, and calculation failures. Failures are typed
`HayForecastServiceError` and do not produce a favorable fallback decision.
The public route keeps its existing broad API response shape and should avoid
returning internal stack traces or credentials.

## Public API compatibility

`POST /api/hay-decision` still invokes the shared service and returns only
`weather` and `decision`. Valid requests should produce the same authoritative
decision and normalized weather as direct engine/weather usage.

## Scheduled processing

Future alert code should call `runHayForecast` with server-side field settings
and coordinates. It must not duplicate `calculateHayDecision` or normalize
provider data independently. Scheduling code should store the returned forecast
metadata/snapshot according to P01 and P06 data requirements, with failure
handling based on typed forecast errors.

## Validation

Focused tests exercise authoritative-engine equivalence, invalid coordinates,
provider failure mapping, incomplete forecasts, timezone metadata, and absence
of browser-global requirements. The Next.js build validated Edge route
integration.
