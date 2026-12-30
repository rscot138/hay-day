import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";
import { createSupabaseAdminClient } from "@/app/lib/server/supabase-admin";
import { createStripeClient, getSiteOrigin } from "@/app/lib/server/stripe";

export async function POST(request: Request) {
  try {
    const authClient = await createSupabaseServerClient();
    const {
      data: { user }
    } = await authClient.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sign in to manage your subscription." }, { status: 401 });

    const admin = createSupabaseAdminClient();
    const { data: row, error } = await admin
      .from("hay_subscriptions")
      .select("provider_customer_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw new Error(`Unable to load subscription: ${error.message}`);
    if (!row?.provider_customer_id) {
      return NextResponse.json(
        { error: "No Stripe customer is associated with this account." },
        { status: 400 }
      );
    }

    const stripe = createStripeClient();
    const session = await stripe.billingPortal.sessions.create({
      customer: row.provider_customer_id,
      return_url: `${getSiteOrigin(request.url)}/account`
    });
    return NextResponse.json({ url: session.url });
  } catch {
    return NextResponse.json(
      { error: "Unable to open the billing portal." },
      { status: 500 }
    );
  }
}
