# Hay Decision Engine

Mobile-first Next.js App Router application for deciding when to cut, ted, and bale hay using live Open-Meteo weather data.

## What It Does

- Uses browser geolocation or saved field coordinates.
- Fetches real hourly weather from Open-Meteo through `/api/weather`.
- Calculates a field-specific hay decision through `/api/hay-decision`.
- Produces a Hay Score, cut recommendation, best future cut window, action timeline, tedding option, drying estimate, bale window, and with/without tedding comparison.
- Saves field profile locally in the browser.

## Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Deploy

This app is Vercel-ready. Push the repository and import it as a Next.js project. No API keys are required for Open-Meteo.

## Supabase

Hay Days uses a dedicated Supabase project. See [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md)
for project creation, local setup, migrations, RLS, environment variables,
Stripe boundary guidance, and approval requirements. The documented setup must
not be applied to the Cut Sheets or another Homestead Commerce project.

For the P04 shared forecast service and P05 server-side alert engine, see
[docs/FORECAST_SERVICE.md](docs/FORECAST_SERVICE.md) and
[docs/ALERT_EVALUATION.md](docs/ALERT_EVALUATION.md). The P05 migration is
separate and must be applied to an approved target before invoking the engine.

For account routes, Supabase Auth configuration, and repeatable auth checks, see
[docs/AUTHENTICATION.md](docs/AUTHENTICATION.md).

For Stripe Checkout, Customer Portal, webhooks, entitlements, and test-mode
setup, see [docs/STRIPE_INTEGRATION.md](docs/STRIPE_INTEGRATION.md).

## Notes

The app does not use mock weather. If location permission is denied, enter latitude and longitude in Field Setup so the API can fetch live data before making a recommendation.
