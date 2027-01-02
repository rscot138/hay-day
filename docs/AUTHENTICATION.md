# Hay Days authentication

## Implementation boundary

Hay Days uses `@supabase/ssr` with the dedicated Hay Days project's public URL
and anon/publishable key. The browser client is in
`app/lib/supabase/browser.ts`; request-bound server access is in
`app/lib/supabase/server.ts`. `middleware.ts` refreshes auth cookies and checks
account routes. It excludes `/api/*`, Next static assets, and image assets from
the matcher, so the public forecast and geocoding APIs remain unauthenticated.

The server-rendered `/account` page calls `auth.getUser()` and reads only the
current user's `hay_profiles` row under RLS. Ownership comes from the verified
Supabase user ID, not browser input. The app does not update profile identity
or entitlement fields. P01's Auth trigger creates `hay_profiles`; no competing
profile creation logic or migration was added. If the trigger-created row is
not yet visible, the account page still works and reports that profile details
are pending.

The service-role key is not used by browser or account authentication. No
authentication tokens, passwords, recovery URLs, or raw provider errors are
logged.

## Routes

- `/register`: email/password registration and confirmation-pending message.
- `/login`: password login and safe local `next` destination.
- `/forgot-password`: enumeration-safe recovery request.
- `/auth/callback`: exchanges Supabase PKCE email links for a session.
- `/reset-password`: validates the recovery session and securely updates the
  password.
- `/account`: server-protected minimal account page and sign-out.

Registration and password reset require matching passwords of 8–128 characters.
Existing registration attempts receive a generic confirmation message to avoid
revealing whether an email is already registered. Login errors do not reveal
whether the email exists. The `next` parameter accepts only local destinations
and rejects auth loops and API paths. When present, it is retained across
registration and password recovery and used after the credential flow completes.

## Supabase Auth dashboard setup

Configure these only in the dedicated Hay Days Supabase project:

1. Enable the Email provider.
2. Set the password minimum to at least 8 characters to match app validation.
3. Enable email confirmation if users should verify registration before
   signing in. The app supports either confirmation-required or immediate
   session behavior.
4. In **Authentication → URL Configuration**, set the Site URL to
   `https://haydays.app`.
5. Add allowed redirect URLs for each environment, including:
   - `http://localhost:3000/auth/callback`
   - `https://haydays.app/auth/callback`
   - Any specifically approved preview origin callback URLs.
6. Keep the Supabase confirmation and recovery templates compatible with the
   default PKCE flow so links return a `code` to `/auth/callback`.

Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to values
from the Hay Days project. Registration callbacks from Vercel Production always
use `https://haydays.app`, even if `NEXT_PUBLIC_SITE_URL` is misconfigured.
Vercel Preview callbacks use that deployment's `VERCEL_URL`; local development
may use `http://localhost:3000`. Set `NEXT_PUBLIC_SITE_URL` to the canonical
site origin in production for other integrations such as Stripe. These values
are public configuration, not secrets.
Never set Cut Sheets credentials here. Never expose
`SUPABASE_SERVICE_ROLE_KEY` to a browser.

The P01 migrations must already be present in the Hay Days project for profile
trigger and RLS behavior. This package adds no migration and does not apply or
change hosted infrastructure.

## Verification

Run `npm run test:auth` for safe-redirect and route-gating unit coverage. These
tests do not contact Supabase and are not an end-to-end authentication test.

Against a dedicated, approved Supabase test project with the callback URLs
configured, manually verify:

1. Register a new email with mismatched and matching passwords. Mismatches
   should be rejected; valid registration should show the pending-confirmation
   message or establish a session when confirmations are disabled.
2. When confirmation is enabled, follow the email link and verify the callback
   reaches `/account`; check that the corresponding `hay_profiles` row exists.
3. Register the same email again and verify the UI does not disclose account
   existence.
4. Sign in with valid credentials, then try invalid credentials and verify the
   generic error. Refresh `/account` and navigate between pages to verify the
   session persists.
5. Open `/account` while signed out; it should send the browser to `/login` and
   preserve `/account` as the safe destination after sign-in.
6. While signed out, load `/` and `/decision`, send a valid POST with
   coordinates to `/api/hay-decision`, and request
   `/api/weather?lat=<latitude>&lon=<longitude>`; they must remain accessible
   without authentication.
7. Request a password recovery email, use its link, set a matching new
   password, then sign in with the new password. Verify expired links return to
   recovery instead of opening the protected form.
8. Sign out and confirm `/account` is protected again.

No Supabase end-to-end auth test has been performed as part of this change.
Do not use the linked production-designated project for test registrations
unless separately approved.
