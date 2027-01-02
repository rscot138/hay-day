"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  getAuthCallbackOrigin,
  getSafeRedirectPath
} from "@/app/lib/auth/redirects";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";

export type AuthActionState = {
  error: string | null;
  message: string | null;
};

const REGISTRATION_MESSAGE =
  "If this email can be registered, check your inbox for next steps. If you already have an account, sign in or reset your password.";

export async function loginAction(
  _previousState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const email = getEmail(formData);
  const password = getText(formData, "password");
  const nextPath = getNextPath(formData);

  if (!isValidEmail(email) || !password) {
    return { error: "Enter a valid email address and password.", message: null };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      return { error: getLoginError(error), message: null };
    }
  } catch {
    return {
      error: "Sign in is temporarily unavailable. Please try again.",
      message: null
    };
  }

  redirect(nextPath);
}

export async function registerAction(
  _previousState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const email = getEmail(formData);
  const password = getText(formData, "password");
  const confirmation = getText(formData, "password_confirmation");
  const nextPath = getNextPath(formData);

  if (!isValidEmail(email)) {
    return { error: "Enter a valid email address.", message: null };
  }
  const passwordError = validatePassword(password, confirmation);
  if (passwordError) return { error: passwordError, message: null };

  let hasSession = false;
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: await getCallbackUrl(nextPath)
      }
    });

    if (error) {
      if (isExistingAccountError(error)) {
        return { error: null, message: REGISTRATION_MESSAGE };
      }
      return {
        error: "We could not create your account right now. Please try again.",
        message: null
      };
    }

    hasSession = Boolean(data.session);
  } catch {
    return {
      error: "Registration is temporarily unavailable. Please try again.",
      message: null
    };
  }

  if (hasSession) redirect(nextPath);
  return { error: null, message: REGISTRATION_MESSAGE };
}

export async function forgotPasswordAction(
  _previousState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const email = getEmail(formData);
  const nextPath = getNextPath(formData);
  if (!isValidEmail(email)) {
    return { error: "Enter a valid email address.", message: null };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: await getCallbackUrl(
        `/reset-password?next=${encodeURIComponent(nextPath)}`
      )
    });
    if (error) {
      return {
        error: "We could not send a recovery email right now. Please try again.",
        message: null
      };
    }
    return {
      error: null,
      message:
        "If an account exists for that email, a password recovery link will arrive shortly."
    };
  } catch {
    return {
      error: "Password recovery is temporarily unavailable. Please try again.",
      message: null
    };
  }
}

export async function resetPasswordAction(
  _previousState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const password = getText(formData, "password");
  const confirmation = getText(formData, "password_confirmation");
  const nextPath = getNextPath(formData);
  const passwordError = validatePassword(password, confirmation);
  if (passwordError) return { error: passwordError, message: null };

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: userError
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return {
        error: "This recovery link is invalid or has expired. Request a new one.",
        message: null
      };
    }

    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      return {
        error:
          "The password could not be updated. Check the password requirements and try again.",
        message: null
      };
    }
  } catch {
    return {
      error: "Password reset is temporarily unavailable. Please try again.",
      message: null
    };
  }

  const destination = new URL(nextPath, "https://hay-days.invalid");
  destination.searchParams.set("password", "updated");
  redirect(
    getSafeRedirectPath(
      `${destination.pathname}${destination.search}${destination.hash}`
    )
  );
}

export async function logoutAction(
  _previousState: AuthActionState,
  _formData: FormData
): Promise<AuthActionState> {
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      return {
        error: "Sign out could not be completed. Please try again.",
        message: null
      };
    }
  } catch {
    return {
      error: "Sign out is temporarily unavailable. Please try again.",
      message: null
    };
  }

  redirect("/");
}

async function getCallbackUrl(nextPath: string) {
  const requestOrigin = (await headers()).get("origin");
  const origin = getAuthCallbackOrigin(
    process.env.VERCEL_ENV,
    process.env.NEXT_PUBLIC_SITE_URL,
    requestOrigin,
    process.env.VERCEL_URL
  );

  if (!origin) {
    throw new Error("Set NEXT_PUBLIC_SITE_URL or send a valid request Origin.");
  }

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error("The Hay Days site origin is invalid.");
  }

  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    (process.env.NODE_ENV === "production" && url.protocol !== "https:")
  ) {
    throw new Error("The Hay Days site origin must use HTTPS in production.");
  }

  const callback = new URL("/auth/callback", url.origin);
  callback.searchParams.set("next", getSafeRedirectPath(nextPath));
  return callback.toString();
}

function getEmail(formData: FormData) {
  return getText(formData, "email").trim().toLowerCase();
}

function getNextPath(formData: FormData) {
  return getSafeRedirectPath(getText(formData, "next"));
}

function getText(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePassword(password: string, confirmation: string) {
  if (password.length < 8) return "Use a password with at least 8 characters.";
  if (password.length > 128) return "Use a password with no more than 128 characters.";
  if (password !== confirmation) return "The passwords do not match.";
  return null;
}

function isExistingAccountError(error: { code?: string; message: string }) {
  return (
    error.code === "user_already_exists" ||
    /already (registered|exists)/i.test(error.message)
  );
}

function getLoginError(error: { code?: string; message: string }) {
  if (error.code === "email_not_confirmed") {
    return "Confirm your email address before signing in.";
  }
  if (error.code === "invalid_credentials") {
    return "Email or password is incorrect.";
  }
  if (error.code === "over_request_rate_limit") {
    return "Too many attempts. Wait a little while, then try again.";
  }
  return "We could not sign you in. Check your details and try again.";
}
