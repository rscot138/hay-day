import Link from "next/link";
import type { Route } from "next";
import { AuthShell } from "@/app/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/app/components/auth/auth-forms";
import { getSafeRedirectPath } from "@/app/lib/auth/redirects";

export default async function ForgotPasswordPage({
  searchParams
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const { error, next } = await searchParams;
  const nextPath = getSafeRedirectPath(next);

  return (
    <AuthShell
      title="Reset your password"
      description="Enter your account email and we will send a recovery link if an account is eligible."
    >
      {error === "expired" ? (
        <p className="mb-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          That recovery link is invalid or expired. Request a new one below.
        </p>
      ) : null}
      <ForgotPasswordForm nextPath={nextPath} />
      <p className="mt-4 text-center text-sm text-muted-foreground">
        Need an account?{" "}
        <Link
          className="font-medium text-primary underline-offset-4 hover:underline"
          href={
            nextPath === "/account"
              ? "/register"
              : (`/register?next=${encodeURIComponent(nextPath)}` as Route)
          }
        >
          Register
        </Link>
      </p>
    </AuthShell>
  );
}
