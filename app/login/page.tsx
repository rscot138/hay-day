import { redirect } from "next/navigation";
import { AuthShell } from "@/app/components/auth/auth-shell";
import { LoginForm } from "@/app/components/auth/auth-forms";
import { getSafeRedirectPath } from "@/app/lib/auth/redirects";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";

export default async function LoginPage({
  searchParams
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  const nextPath = getSafeRedirectPath(params.next);

  if (user) redirect(nextPath);

  const callbackMessage =
    params.error === "confirmation"
      ? "That confirmation link could not be verified. Request a new link or sign in."
      : null;

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to your Hay Days account."
    >
      {callbackMessage ? (
        <p className="mb-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {callbackMessage}
        </p>
      ) : null}
      <LoginForm nextPath={nextPath} />
    </AuthShell>
  );
}
