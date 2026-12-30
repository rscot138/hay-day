import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";
import { createSupabaseAdminClient } from "@/app/lib/server/supabase-admin";
import {
  createStripeClient,
  getSiteOrigin,
  getSupportedPriceId,
  SupportedBillingInterval
} from "@/app/lib/server/stripe";

export async function POST(request: Request) {
  try {
    const authClient = await createSupabaseServerClient();
    const {
      data: { user }
    } = await authClient.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sign in to start a subscription." }, { status: 401 });

    const body = (await request.json()) as { interval?: unknown };
    if (body.interval !== "monthly" && body.interval !== "annual") {
      return NextResponse.json({ error: "Choose a supported billing interval." }, { status: 400 });
    }
    const interval = body.interval as SupportedBillingInterval;
    const priceId = getSupportedPriceId(interval);
    const stripe = createStripeClient();
    const admin = createSupabaseAdminClient();
    const { data: row, error } = await admin
      .from("hay_subscriptions")
      .select(
        "status,provider_customer_id,provider_subscription_id,current_period_end,cancel_at_period_end"
      )
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw new Error(`Unable to load subscription: ${error.message}`);

    if (
      row &&
      (row.status === "active" ||
        row.status === "trialing" ||
        row.status === "past_due" ||
        (row.status === "canceled" &&
          row.cancel_at_period_end &&
          row.current_period_end &&
          new Date(row.current_period_end).getTime() > Date.now()))
    ) {
      return NextResponse.json(
        { error: "This account already has a subscription. Use Manage Subscription." },
        { status: 409 }
      );
    }

    let customerId = row?.provider_customer_id ?? null;
    if (customerId) {
      try {
        const customer = await stripe.customers.retrieve(customerId);
        if (customer.deleted) customerId = null;
      } catch {
        customerId = null;
      }
    }

    if (!customerId) {
      const search = await stripe.customers.search({
        query: `metadata['hay_days_user_id']:'${user.id}'`
      });
      if (search.data.length > 1) {
        throw new Error("Multiple Stripe customers are associated with this Hay Days user.");
      }
      customerId = search.data[0]?.id ?? null;
    }

    if (!customerId) {
      const customer = await stripe.customers.create({
        metadata: {
          hay_days_user_id: user.id,
          source: "hay_days"
        }
      });
      customerId = customer.id;
    }

    if (row) {
      const { error: updateError } = await admin
        .from("hay_subscriptions")
        .update({ provider_customer_id: customerId, provider: "stripe" })
        .eq("user_id", user.id);
      if (updateError) throw new Error(`Unable to save Stripe customer: ${updateError.message}`);
    } else {
      const { error: insertError } = await admin
        .from("hay_subscriptions")
        .insert({
          user_id: user.id,
          provider: "stripe",
          provider_customer_id: customerId,
          status: "incomplete"
        });
      if (insertError) throw new Error(`Unable to save Stripe customer: ${insertError.message}`);
    }

    const origin = getSiteOrigin(request.url);
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      client_reference_id: user.id,
      metadata: { hay_days_user_id: user.id },
      subscription_data: {
        metadata: { hay_days_user_id: user.id }
      },
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      success_url: `${origin}/account?billing=success`,
      cancel_url: `${origin}/account?billing=canceled`
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    const missingConfig =
      error instanceof Error && error.message.includes("not configured");
    return NextResponse.json(
      {
        error: missingConfig
          ? "Stripe billing is not configured."
          : "Unable to start Stripe Checkout."
      },
      { status: missingConfig ? 503 : 500 }
    );
  }
}
