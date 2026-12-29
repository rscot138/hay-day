import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/app/components/auth/auth-shell";
import { LogoutForm } from "@/app/components/auth/auth-forms";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";

export default async function AccountPage({
  searchParams
}: {
  searchParams: Promise<{ password?: string }>;
}) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=%2Faccount");

  const { data: profile, error: profileError } = await supabase
    .from("hay_profiles")
    .select("display_name")
    .eq("id", user.id)
    .maybeSingle();
  const { password } = await searchParams;

  return (
    <AuthShell
      title="Your account"
      description="You are signed in to Hay Days."
    >
      {password === "updated" ? (
        <p className="mb-4 rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground" role="status">
          Your password has been updated.
        </p>
      ) : null}
      <dl className="space-y-3 rounded-xl border bg-muted/30 p-4">
        {profile?.display_name ? (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Name
            </dt>
            <dd className="mt-1 text-sm font-medium">{profile.display_name}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Account email
          </dt>
          <dd className="mt-1 break-all text-sm font-medium">
            {user.email || "Email unavailable"}
          </dd>
        </div>
      </dl>
      {profileError ? (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          Profile details are temporarily unavailable. Your signed-in account is ready to use.
        </p>
      ) : !profile ? (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          Your profile details are still being prepared. Your signed-in account is ready to use.
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <Link
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          href="/decision"
        >
          Open the public forecast
        </Link>
        <LogoutForm />
      </div>
    </AuthShell>
  );
}
