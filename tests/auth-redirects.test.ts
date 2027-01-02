import assert from "node:assert/strict";
import test from "node:test";
import {
  getAuthCallbackOrigin,
  getAuthRedirect,
  getSafeRedirectPath
} from "../app/lib/auth/redirects";

test("production auth callbacks always use the Hay Days domain", () => {
  assert.equal(
    getAuthCallbackOrigin(
      "production",
      "http://localhost:3000",
      "http://localhost:3000",
      "hay-days-preview.vercel.app"
    ),
    "https://haydays.app"
  );
});

test("preview and local auth callbacks use their own origins", () => {
  assert.equal(
    getAuthCallbackOrigin(
      "preview",
      "https://haydays.app",
      "http://localhost:3000",
      "hay-days-preview.vercel.app"
    ),
    "https://hay-days-preview.vercel.app"
  );
  assert.equal(
    getAuthCallbackOrigin(undefined, undefined, "http://localhost:3000", undefined),
    "http://localhost:3000"
  );
});

test("safe redirects allow local destinations with query parameters", () => {
  assert.equal(
    getSafeRedirectPath("/decision?field=west"),
    "/decision?field=west"
  );
  assert.equal(
    getSafeRedirectPath("/reset-password?next=%2Fdecision"),
    "/reset-password?next=%2Fdecision"
  );
});

test("safe redirects reject external, protocol-relative, and auth-loop targets", () => {
  assert.equal(getSafeRedirectPath("https://example.com"), "/account");
  assert.equal(getSafeRedirectPath("//example.com"), "/account");
  assert.equal(getSafeRedirectPath("/login"), "/account");
  assert.equal(getSafeRedirectPath("/api/hay-decision"), "/account");
  assert.equal(getSafeRedirectPath("/reset-password"), "/reset-password");
});

test("unauthenticated account access redirects to login with a safe destination", () => {
  assert.equal(
    getAuthRedirect("/account", "?tab=profile", false),
    "/login?next=%2Faccount%3Ftab%3Dprofile"
  );
});

test("auth entry routes send authenticated users to a safe destination", () => {
  assert.equal(
    getAuthRedirect("/login", "?next=%2Fdecision", true),
    "/decision"
  );
  assert.equal(getAuthRedirect("/register", "?next=https%3A%2F%2Fexample.com", true), "/account");
});

test("public forecast routes have no auth redirect", () => {
  assert.equal(getAuthRedirect("/decision", "", false), null);
  assert.equal(getAuthRedirect("/api/hay-decision", "", false), null);
  assert.equal(getAuthRedirect("/api/weather", "", false), null);
  assert.equal(getAuthRedirect("/accounting", "", false), null);
});
