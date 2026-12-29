import { NextResponse, type NextRequest } from "next/server";
import { getSafeRedirectPath } from "@/app/lib/auth/redirects";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const nextPath = getSafeRedirectPath(params.get("next"));
  const code = params.get("code");

  if (!code) {
    return redirectForCallbackError(request, nextPath);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return redirectForCallbackError(request, nextPath);
  } catch {
    return redirectForCallbackError(request, nextPath);
  }

  return NextResponse.redirect(new URL(nextPath, request.url));
}

function redirectForCallbackError(request: NextRequest, nextPath: string) {
  const callbackTarget = new URL(nextPath, "https://hay-days.invalid");
  const isRecovery = callbackTarget.pathname === "/reset-password";
  const destination = isRecovery
    ? `/forgot-password?error=expired&next=${encodeURIComponent(
        getSafeRedirectPath(callbackTarget.searchParams.get("next"))
      )}`
    : "/login?error=confirmation";
  return NextResponse.redirect(new URL(destination, request.url));
}
