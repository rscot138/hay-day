import Link from "next/link";
import { redirect } from "next/navigation";
import FieldOverview from "@/components/FieldOverview";
import { AuthShell } from "@/app/components/auth/auth-shell";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";
import { getHayDaysEntitlement } from "@/app/lib/server/entitlement";

export default async function FieldOverviewPage() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=%2Faccount%2Ffields%2Foverview");
  const entitlement = await getHayDaysEntitlement(user.id);

  return (
    <AuthShell
      title="Field overview"
      description="Compare your saved fields using independent Hay Days forecasts."
    >
      {entitlement.status === "unavailable" ? (
        <p className="mb-4 text-sm text-destructive" role="alert">
          Subscription status could not be verified. Pro field comparisons are unavailable until it can be confirmed.
        </p>
      ) : null}
      <FieldOverview hasPro={entitlement.status === "pro"} />
      <Link href="/account" className="mt-5 inline-block text-sm font-medium text-primary underline">
        Back to account
      </Link>
    </AuthShell>
  );
}
