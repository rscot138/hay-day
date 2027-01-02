import type { Route } from "next";

const AUTH_ONLY_PATHS = new Set([
  "/login",
  "/register",
  "/forgot-password",
  "/auth/callback"
]);

const PRODUCTION_SITE_ORIGIN = "https://haydays.app";

export function getAuthCallbackOrigin(
  environment: string | undefined,
  configuredOrigin: string | undefined,
  requestOrigin: string | null,
  vercelUrl: string | undefined
) {
  if (environment === "production") return PRODUCTION_SITE_ORIGIN;
  if (environment === "preview" && vercelUrl) return `https://${vercelUrl}`;
  return configuredOrigin || requestOrigin;
}

export function getSafeRedirectPath(
  candidate: string | null | undefined,
  fallback: Route = "/account"
): Route {
  if (
    !candidate ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.includes("\\")
  ) {
    return fallback;
  }

  try {
    const target = new URL(candidate, "https://hay-days.invalid");
    if (
      target.origin !== "https://hay-days.invalid" ||
      AUTH_ONLY_PATHS.has(target.pathname) ||
      target.pathname.startsWith("/api/")
    ) {
      return fallback;
    }
    return `${target.pathname}${target.search}${target.hash}` as Route;
  } catch {
    return fallback;
  }
}

export function getAuthRedirect(
  pathname: string,
  search: string,
  isAuthenticated: boolean
): Route | null {
  const isProtectedAccountRoute =
    pathname === "/account" || pathname.startsWith("/account/");
  const isAuthEntryRoute = pathname === "/login" || pathname === "/register";

  if (isProtectedAccountRoute && !isAuthenticated) {
    const destination = getSafeRedirectPath(`${pathname}${search}`);
    return `/login?next=${encodeURIComponent(destination)}` as Route;
  }

  if (isAuthEntryRoute && isAuthenticated) {
    const params = new URLSearchParams(search);
    return getSafeRedirectPath(params.get("next"));
  }

  return null;
}
