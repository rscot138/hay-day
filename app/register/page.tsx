import { redirect } from "next/navigation";
import { AuthShell } from "@/app/components/auth/auth-shell";
import { RegisterForm } from "@/app/components/auth/auth-forms";
import { getSafeRedirectPath } from "@/app/lib/auth/redirects";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";

export default async function RegisterPage({
  searchParams
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  const nextPath = getSafeRedirectPath(next);

  if (user) redirect(nextPath);

  return (
    <AuthShell
      title="Create your account"
      description="Start with a Hay Days account. Forecasts remain available without signing in."
    >
      <RegisterForm nextPath={nextPath} />
    </AuthShell>
  );
}
