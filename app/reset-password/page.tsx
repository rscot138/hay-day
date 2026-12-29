import { redirect } from "next/navigation";
import { AuthShell } from "@/app/components/auth/auth-shell";
import { ResetPasswordForm } from "@/app/components/auth/auth-forms";
import { getSafeRedirectPath } from "@/app/lib/auth/redirects";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";

export default async function ResetPasswordPage({
  searchParams
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();

  if (!user) redirect("/forgot-password?error=expired");

  return (
    <AuthShell
      title="Choose a new password"
      description="Use at least 8 characters. Your new password will replace the old one."
    >
      <ResetPasswordForm nextPath={getSafeRedirectPath(next)} />
    </AuthShell>
  );
}
