import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/app/components/auth/auth-shell";
import { LogoutForm } from "@/app/components/auth/auth-forms";
import { SubscriptionActions } from "@/app/components/account/subscription-actions";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";
import { getHayDaysEntitlement } from "@/app/lib/server/entitlement";

export default async function AccountPage({
  searchParams
}: {
  searchParams: Promise<{ password?: string; billing?: string }>;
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
  const entitlement = await getHayDaysEntitlement(user.id);
  const { password, billing } = await searchParams;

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
      {billing === "success" ? (
        <p className="mb-4 rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground" role="status">
          Checkout completed. Your subscription status will update after Stripe confirmation.
        </p>
      ) : billing === "canceled" ? (
        <p className="mb-4 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground" role="status">
          Checkout was canceled. No subscription was started.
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
        <section className="mt-5 space-y-3 rounded-xl border bg-muted/30 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Current plan
              </p>
              <p className="mt-1 text-lg font-bold">
                {entitlement.status === "unavailable"
                  ? "Unavailable"
                  : entitlement.hasPro
                    ? "Pro"
                    : "Free"}
              </p>
            </div>
            <span className="rounded-full border px-3 py-1 text-xs font-semibold">
              {formatStatus(entitlement.subscriptionStatus, entitlement.reason)}
            </span>
          </div>
          {entitlement.billingInterval ? (
            <p className="text-sm text-muted-foreground">
              Billing interval: {entitlement.billingInterval === "monthly" ? "Monthly" : "Annual"}
            </p>
          ) : null}
          {entitlement.currentPeriodEnd ? (
            <p className="text-sm text-muted-foreground">
              {entitlement.cancelAtPeriodEnd ? "Paid through" : "Next renewal"}:{" "}
              {new Date(entitlement.currentPeriodEnd).toLocaleDateString()}
            </p>
          ) : null}
          {entitlement.cancelAtPeriodEnd ? (
            <p className="text-sm text-muted-foreground">
              Cancellation is scheduled at the end of the paid period.
            </p>
          ) : null}
          {entitlement.status === "unavailable" ? (
            <p className="text-sm text-destructive" role="alert">
              Subscription status could not be verified. Pro access is unavailable until it can be confirmed.
            </p>
          ) : (
            <SubscriptionActions
              hasPro={entitlement.hasPro}
              subscriptionStatus={entitlement.subscriptionStatus}
            />
          )}
        </section>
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

function formatStatus(
  status: string | null,
  reason: string
) {
  if (reason === "unavailable") return "Unavailable";
  if (reason === "no_subscription") return "Free";
  if (reason === "past_due_within_period") return "Past due";
  if (reason === "canceled_at_period_end") return "Canceled at period end";
  if (status === "active") return "Active";
  if (status === "trialing") return "Trialing";
  if (status === "past_due") return "Past due";
  if (status === "canceled") return "Canceled";
  if (status === "unpaid") return "Unpaid";
  if (status === "paused") return "Paused";
  if (status === "incomplete") return "Incomplete";
  if (status === "incomplete_expired") return "Incomplete / expired";
  return "Free";
}
