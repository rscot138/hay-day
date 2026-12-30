"use client";

import Link from "next/link";
import type { Route } from "next";
import { useActionState } from "react";
import {
  forgotPasswordAction,
  loginAction,
  logoutAction,
  registerAction,
  resetPasswordAction
} from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const initialAuthActionState = {
  error: null,
  message: null
};

export function LoginForm({ nextPath }: { nextPath: string }) {
  const [state, action, pending] = useActionState(
    loginAction,
    initialAuthActionState
  );
  const nextQuery =
    nextPath === "/account" ? "" : `?next=${encodeURIComponent(nextPath)}`;

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={nextPath} />
      <EmailField />
      <PasswordField
        id="login-password"
        label="Password"
        name="password"
        autoComplete="current-password"
      />
      <ActionFeedback error={state.error} message={state.message} />
      <Button className="w-full rounded-xl" type="submit" disabled={pending}>
        {pending ? "Signing in..." : "Sign in"}
      </Button>
      <div className="flex flex-wrap justify-between gap-3 text-sm">
        <Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/register${nextQuery}` as Route}>
          Create account
        </Link>
        <Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/forgot-password${nextQuery}` as Route}>
          Forgot password?
        </Link>
      </div>
    </form>
  );
}

export function RegisterForm({ nextPath }: { nextPath: string }) {
  const [state, action, pending] = useActionState(
    registerAction,
    initialAuthActionState
  );
  const nextQuery =
    nextPath === "/account" ? "" : `?next=${encodeURIComponent(nextPath)}`;

  if (state.message) {
    return (
      <div className="space-y-4" role="status" aria-live="polite">
        <p className="rounded-lg bg-accent px-3 py-3 text-sm leading-relaxed text-accent-foreground">
          {state.message}
        </p>
        <div className="flex flex-wrap gap-4 text-sm">
          <Link
            className="font-medium text-primary underline-offset-4 hover:underline"
            href={`/login${nextQuery}` as Route}
          >
            Sign in
          </Link>
          <Link
            className="font-medium text-primary underline-offset-4 hover:underline"
            href={`/forgot-password${nextQuery}` as Route}
          >
            Reset password
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={nextPath} />
      <fieldset disabled={pending} className="space-y-4 disabled:opacity-60">
        <EmailField />
        <PasswordField
          id="register-password"
          label="Password"
          name="password"
          autoComplete="new-password"
        />
        <PasswordField
          id="register-password-confirmation"
          label="Confirm password"
          name="password_confirmation"
          autoComplete="new-password"
        />
        <ActionFeedback error={state.error} message={state.message} />
        <Button className="w-full rounded-xl" type="submit" disabled={pending}>
          {pending ? "Creating account..." : "Create account"}
        </Button>
        <p className="text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/login${nextQuery}` as Route}>
            Sign in
          </Link>
        </p>
      </fieldset>
    </form>
  );
}

export function ForgotPasswordForm({ nextPath }: { nextPath: string }) {
  const [state, action, pending] = useActionState(
    forgotPasswordAction,
    initialAuthActionState
  );

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={nextPath} />
      <EmailField />
      <ActionFeedback error={state.error} message={state.message} />
      <Button className="w-full rounded-xl" type="submit" disabled={pending}>
        {pending ? "Sending..." : "Send recovery link"}
      </Button>
      <Link
        className="block text-center text-sm font-medium text-primary underline-offset-4 hover:underline"
        href={
          nextPath === "/account"
            ? "/login"
            : (`/login?next=${encodeURIComponent(nextPath)}` as Route)
        }
      >
        Back to sign in
      </Link>
    </form>
  );
}

export function ResetPasswordForm({ nextPath }: { nextPath: string }) {
  const [state, action, pending] = useActionState(
    resetPasswordAction,
    initialAuthActionState
  );

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={nextPath} />
      <PasswordField
        id="reset-password"
        label="New password"
        name="password"
        autoComplete="new-password"
      />
      <PasswordField
        id="reset-password-confirmation"
        label="Confirm new password"
        name="password_confirmation"
        autoComplete="new-password"
      />
      <ActionFeedback error={state.error} message={state.message} />
      <Button className="w-full rounded-xl" type="submit" disabled={pending}>
        {pending ? "Updating password..." : "Update password"}
      </Button>
    </form>
  );
}

export function LogoutForm() {
  const [state, action, pending] = useActionState(
    logoutAction,
    initialAuthActionState
  );

  return (
    <form action={action} className="space-y-3">
      <ActionFeedback error={state.error} message={state.message} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Signing out..." : "Sign out"}
      </Button>
    </form>
  );
}

function EmailField() {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium" htmlFor="auth-email">
        Email
      </label>
      <Input
        autoComplete="email"
        autoCapitalize="none"
        id="auth-email"
        name="email"
        type="email"
        required
        maxLength={254}
        placeholder="you@example.com"
      />
    </div>
  );
}

function PasswordField({
  id,
  label,
  name,
  autoComplete
}: {
  id: string;
  label: string;
  name: string;
  autoComplete: string;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <Input
        autoComplete={autoComplete}
        id={id}
        name={name}
        type="password"
        required
        minLength={8}
        maxLength={128}
      />
    </div>
  );
}

function ActionFeedback({
  error,
  message
}: {
  error: string | null;
  message: string | null;
}) {
  if (!error && !message) return null;
  return (
    <p
      aria-live="polite"
      className={`rounded-lg px-3 py-2 text-sm ${
        error
          ? "bg-destructive/10 text-destructive"
          : "bg-accent text-accent-foreground"
      }`}
      role={error ? "alert" : "status"}
    >
      {error || message}
    </p>
  );
}
