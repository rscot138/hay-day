# Hay Days anonymous `/decision` performance audit

Audit date: 2026-12-29
Branch/commit: `feat/auth` / `ee91405f9657b45cb33b32ab5b3c5d6f31051e6d`
Build: Next.js 16.5.3, Turbopack production build

This report is read-only. No application code or dependencies were changed as
part of the audit. The current branch and worktree were already modified before
the audit; those changes were preserved.

## Executive summary

The anonymous `/decision` experience is usable on a cold slow-3G profile, but
the initial client payload is larger than necessary for the forecast
experience. A cold browser downloaded approximately 269 KB of compressed
JavaScript, 9.2 KB of CSS, and 9.1 KB of HTML before the observed 15-second
slow-3G check. The browser decoded approximately 861 KB of JavaScript.

The largest avoidable initial-cost candidates are:

1. PostHog is initialized from the root layout and contributes a large
   initial client chunk plus third-party scripts.
2. `HaydayShareCard` and `html-to-image` are statically imported by the
   decision page even though sharing is only used after a result and a user
   action.
3. The public `/decision` route is dynamic in the Next 16 build because the
   session-refresh proxy matches it. This prevents static public-route caching
   and adds server-side Supabase/SSR work to each public forecast request.
4. The decision page has a 900 ms artificial minimum initial loader. It does
   not add network bytes, but it can make a weak-network page feel slower
   because it deliberately waits for the minimum period.
5. The public forecast has no explicit stale-data state. On a refresh failure,
   the old decision remains visible while the error banner says "Decision
   unavailable"; the timestamp can remain "Updated just now."

No remediation was implemented. "After" measurements are therefore N/A.
Projected reductions are estimates and require a follow-up measurement after
any narrowly scoped implementation.

## Production build baseline

`npm run build` completed with Next.js 16.5.3 and Turbopack.

Build route output:

- `/decision`: dynamic (`ƒ`)
- `/`: static (`○`)
- `/account`, auth pages, APIs: dynamic (`ƒ`)
- `ƒ Proxy (Middleware)` is the Next 16 name for the session-refresh proxy.

The Next 15-era build previously reported `/decision` static, but the current
Next 16 build reports it dynamic. The current `proxy.ts` matcher covers
`/decision`, and the proxy calls `supabase.auth.getUser()` for request
interception. With no auth cookie, this normally has no external auth request,
but the proxy still adds server-side client creation and request processing.
The route also cannot be statically cached as a public forecast page.

## Initial client payload

Cold-browser slow-3G measurement used:

- 400 ms latency
- 50 KB/s download
- 20 KB/s upload
- cache disabled
- `waitUntil: "domcontentloaded"`
- 15-second observation after DOM content loaded

The browser page was a new blank page, then navigated to
`http://127.0.0.1:3000/decision`.

### Initial `/decision` request

| Resource | Transferred | Encoded | Decoded |
| --- | ---: | ---: | ---: |
| HTML document | 9.066 KB | 9.066 KB | N/A |
| CSS | 9.236 KB | 8.936 KB | 43.524 KB |
| Initial JavaScript | 269.283 KB | 266.283 KB | 861.204 KB |
| Initial JavaScript + CSS + HTML | 287.585 KB | 284.285 KB | 904.728 KB JS/CSS decoded |

Initial JavaScript was the sum of the resources observed before the
15-second observation ended:

- `0d5-zwjgwmyyy.js`: 4.041 KB transferred / 3.741 KB encoded / 13.459 KB decoded
- `31r1mlm7oxtix.js`: 8.682 KB / 8.382 KB / 30.523 KB
- `2btxms5gobs6a.js`: 45.474 KB / 45.174 KB / 161.227 KB
- `12g4414_g8sw9.js`: 72.490 KB / 72.190 KB / 229.321 KB
- `turbopack-2lihmh2pdnr2x.js`: 4.465 KB / 4.165 KB / 10.548 KB
- `12zzghlqdi8c5.js`: 3.815 KB / 3.515 KB / 13.756 KB
- `38rwn9z4vgndd.js`: 83.155 KB / 82.855 KB / 253.819 KB
- `1chc2b06qbrna.js`: 8.990 KB / 8.690 KB / 23.073 KB
- `00op1ijtkbrrm.js`: 29.452 KB / 29.152 KB / 101.418 KB
- `2gq5s6dhzdpc7.js`: 8.719 KB / 8.419 KB / 24.060 KB

The browser's `performance` API reported `transferSize` 0 for cross-origin
PostHog resources, so third-party sizes below use CDP `encodedDataLength`,
which includes response bytes observed by the browser.

### Slow-3G timing

- DOM content loaded: 1.948 seconds
- Observation window: 15 seconds after DOM content loaded
- Total observed measurement: 16.969 seconds
- After the observation window, the browser snapshot showed a live decision,
  `Updated just now`, and the normal public forecast UI.
- `/api/hay-decision` duration observed by the browser: 752 ms
- `/api/hay-decision` transfer: 7.951 KB
- `/api/hay-decision` decoded response: 94.901 KB

The exact first-contentful-paint, largest-contentful-paint, and
time-to-interactive values were not instrumented. Do not interpret the
1.948-second DOM-content-loaded result as full forecast readiness. The
browser was observed to have a live decision by the end of the 15-second
window, but exact readiness time was not recorded.

## Chunk attribution and bottlenecks

### PostHog

`app/layout.tsx` wraps every route in `PostHogProvider`. The provider imports
`posthog-js`, initializes it in a client effect, captures pageviews, and
exports `track`.

The initial decision chunk `38rwn9z4vgndd.js` contains:

- `PostHogProvider`
- the configured PostHog project key
- `t.haydays.app`
- PostHog module code
- `web-vitals`, `dead-clicks`, and `config.js` references

The chunk is 253.819 KB decoded / 82.855 KB encoded.

Cold slow-3G third-party script payloads observed:

- `web-vitals.js`: 2.903 KB
- `dead-clicks-autocapture.js`: 7.051 KB
- `surveys.js`: 33.611 KB
- `config.js`: 0.694 KB
- `flags` response: 0.319 KB

The three script files totaled 43.565 KB. The config and flags responses
added 1.013 KB. PostHog therefore added approximately 44.578 KB of
third-party script/config bytes in the cold measurement, in addition to the
initial `posthog-js` code in `38r`.

`surveys.js` was loaded even though the public forecast does not display a
survey. This is a current PostHog behavior/configuration candidate for
investigation.

### Share card and image export

`app/decision/page.tsx` statically imports `HaydayShareCard`. The share-card
component statically imports `html-to-image`.

The share card is only used after a forecast result and the user chooses
"Share this result." It is not needed to calculate or display the initial
anonymous decision.

Production chunk `00op1ijtkbrrm.js` contains share-card code:

- `toBlob`
- `"Share this result"` text
- share-card module behavior

The chunk is 101.418 KB decoded / 29.152 KB encoded. It also contains other
module code, so the entire 101 KB cannot be attributed only to the share card.
The share-card module is nevertheless present in the initial client payload
because of the static import.

`html-to-image` package source is present in `node_modules`; exact module
attribution requires source-map or bundle analyzer output. The current
production chunks do not contain source maps, and the package strings are
minified away.

### Map picker

The map picker is already lazy-loaded using `next/dynamic`:

```ts
dynamic(() => import("@/components/MapPicker"), {
  ssr: false,
  loading: ...
})
```

The map chunk `15pawqr6iq24l.js` is 153.624 KB decoded. It is not in the
initial slow-3G resource list. It is loaded only when the dynamic map module
is requested, such as Field Setup map rendering.

The map chunk contains Leaflet and map code. Existing lazy loading is
working and should be preserved.

### Other initial chunks

The initial chunk set includes Next/Turbopack runtime, React/Next common
modules, the decision page, UI components, icons, analytics, and share-card
code. Source-map analysis was unavailable because production chunks did not
have source maps.

The 229.321 KB decoded `12g4414_g8sw9.js` root chunk and 161.227 KB decoded
`2btxms5gobs6a.js` common chunk are large. Exact module ownership requires a
bundle analyzer or source-map build. This audit did not add a dependency.

## Images and visual payload

Anonymous `/decision` initial resources contained no image payload:

- Round Bale and other graphics are inline SVG or Lucide icons.
- The current public forecast snapshot did not show the presenting-partner
  logo.
- The 6.542 KB New Holland logo is only relevant if the presenting-partner
  flag enables that UI.

The landing page `/` has a 2.692 MB `public/hero-bg.jpg`. It is outside the
anonymous `/decision` scope but is a major low-bandwidth payload for a user
who enters through the landing page.

The public forecast does not currently request map tiles until the map picker
is used. Map tiles are a separate on-demand network payload.

## Authentication, Supabase, Stripe, fields, and alerts

### Public client bundle

The public `/decision` client bundle does not import:

- `@supabase/ssr`
- `@supabase/supabase-js`
- Stripe
- alert management
- saved-field server APIs

`app/lib/supabase/browser.ts` and server account/auth modules are only
imported by account/auth routes. The alert repository is server-only. Stripe
has no application runtime import in the current app.

Saved fields currently use localStorage in the decision page and do not add
server API or Supabase client code to the initial bundle.

### Server proxy

`proxy.ts` imports `createServerClient` from `@supabase/ssr` and calls
`auth.getUser()` on matched public routes. This server-side Supabase SSR code
does not increase the initial browser JavaScript bundle, but it does add
server-side work to every public `/decision` request.

The current proxy matcher excludes APIs/static/image assets but matches
`/decision`. It is the likely reason `/decision` is dynamic in the Next 16
production build.

## Interrupted requests and stale forecast data

### Interrupted refresh

A browser test aborted `POST /api/hay-decision` during a refresh.

Observed behavior:

- The request failed with `net::ERR_INTERNET_DISCONNECTED`.
- The UI showed `Decision unavailable`.
- The error text was `Failed to fetch`.
- The old decision remained visible.
- The timestamp remained `Updated just now`.

The old decision is not cleared on failed refresh. This is graceful in the
sense that it retains the last usable result, but it is not explicit stale
data behavior. A weak-network user can see an old forecast with a current
timestamp and a generic unavailable banner.

### Initial interrupted request

If the initial request fails before a result exists, `loadDecision` catches
the error, sets `state.status = "error"`, and the UI shows the error card plus
the field-location setup card. No favorable result is fabricated.

### Retry behavior

The current forecast fetch has no `AbortController`, timeout, retry, or
backoff. A failed request is not retried automatically. The user can click
Refresh.

The existing API response cache header is:

```text
Cache-Control: s-maxage=900, stale-while-revalidate=900
```

The weather fetch also uses a 15-minute process-local cache and Next fetch
revalidation. Process-local memory is not shared across serverless instances.
The public API response can be CDN-cached, but a browser refresh failure does
not consult a stale browser cache.

### Forecast freshness

`updatedAt` is set to the browser's current time after a successful response.
It is not the provider forecast timestamp. The UI label is calculated from
the browser current time, but the `useMemo` dependency is only `updatedAt`,
not a clock. It does not automatically advance from "Updated just now" to
"Updated 1 min ago" without another render.

The UI does not persist a successful forecast result in localStorage. A
page reload requires a new forecast request.

## Recommended optimizations

Priority 1: narrow or redesign session-refresh proxy behavior

- Evaluate a proxy matcher that only covers account/auth routes while
  preserving the requirement for session refresh across public navigation.
- A browser-side Supabase client with auto-refresh may be appropriate for
  public navigation, but the current browser client is unused and would need
  a reviewed session-state integration.
- If public `/decision` can remain static without losing session refresh,
  restore static public route caching and reduce server work for anonymous
  forecast requests.
- Measure `/decision` response time with and without proxy matching.

Priority 1: lazy-load the share card and image exporter

- Dynamically import `HaydayShareCard` only when the share UI is opened.
- Dynamically import `html-to-image` inside the share/download/copy action.
- Preserve the existing share behavior and loading/error states.
- After implementation, measure initial JS transfer and the share action
  chunk.

Priority 1: explicit stale-data and interrupted-request state

- Preserve the last successful result, but label it "Stale forecast" with its
  actual successful timestamp.
- Show the error banner separately from the stale result.
- Do not leave "Updated just now" when the last successful response is old.
- Keep the old result available only as clearly stale data.
- Consider an explicit retry button and retry state.

Priority 2: defer nonessential analytics

- Initialize PostHog after the public forecast is interactive or on a
  requestIdleCallback/setTimeout boundary.
- Confirm that pageview and event tracking remain accurate.
- Evaluate disabling surveys and dead-click autocapture for the public
  forecast if product requirements permit.
- Measure PostHog's initial chunk and third-party script payload before and
  after.

Priority 2: add request timeout/retry without artificial delays

- Use `AbortController` with a reasonable timeout for `/api/hay-decision`.
- Retry only safe, transient failures, with bounded backoff.
- Do not retry validation errors or non-transient 4xx responses.
- Keep the last successful result as clearly stale.
- Do not add artificial loading delays.

Priority 2: landing-page image optimization

- Resize and compress `hero-bg.jpg` for mobile.
- Generate responsive AVIF/WebP variants and use `next/image`.
- The 2.692 MB landing hero is outside `/decision`, but it is the largest
  initial payload for users entering through `/`.

Priority 3: bundle analyzer/source-map follow-up

- Use a temporary, justified bundle analyzer or a source-map build to
  attribute exact modules in `12g`, `2btx`, `38r`, and `00op`.
- Do not add a permanent dependency unless the analysis workflow is reused.
- Confirm whether React/Next common chunks are already shared across routes.

## Before/after status

Before: current production build baseline above.

After: N/A. No remediation was implemented.

Projected after changes:

- Lazy share-card/image-export: initial JS should decrease, but exact bytes
  require a follow-up build. The entire 29.152 KB encoded `00op` chunk cannot
  be removed because it also contains other modules.
- Deferred PostHog: initial JavaScript and third-party scripts should decrease,
  but exact bytes depend on initialization timing and PostHog config.
- Narrowed proxy/static route: public `/decision` response should be cacheable
  again if session refresh requirements permit. Exact TTFB improvement
  requires repeat slow-3G/production measurement.
- Explicit stale state: no payload reduction; reliability improvement.
- Request timeout/retry: no payload reduction; interrupted-request reliability
  improvement.

## Validation limitations

- Browser measurement used a local production server, not a Vercel production
  deployment or real rural cellular network.
- Slow-3G was an emulated 400 ms/50 KB/s profile, not carrier variability.
- Cold cache was enforced through CDP cache disabling.
- Exact LCP, TTI, and real-device performance were not measured.
- Production source maps were unavailable.
- The browser's cross-origin transfer size was zero in the performance API,
  so CDP encodedDataLength was used for PostHog resources.
- No real authentication, Stripe, saved-field server, or alert-management
  flow was exercised. Static import inspection confirms those features do not
  currently enter the anonymous `/decision` client bundle.
