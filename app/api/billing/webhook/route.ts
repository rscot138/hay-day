import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createStripeClient } from "@/app/lib/server/stripe";
import { createSupabaseAdminClient } from "@/app/lib/server/supabase-admin";
import { processStripeEvent } from "@/app/lib/server/stripe-webhook";

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !webhookSecret) {
    return NextResponse.json({ error: "Webhook signature is unavailable." }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    const rawBody = await request.text();
    event = createStripeClient().webhooks.constructEvent(
      rawBody,
      signature,
      webhookSecret
    );
  } catch {
    return NextResponse.json({ error: "Invalid Stripe webhook signature." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { error: receiptError } = await admin
    .from("hay_stripe_events")
    .upsert(
      { stripe_event_id: event.id, event_type: event.type },
      { onConflict: "stripe_event_id", ignoreDuplicates: true }
    );
  if (receiptError) {
    return NextResponse.json({ error: "Unable to record Stripe event." }, { status: 500 });
  }

  const { data: ledger, error: ledgerError } = await admin
    .from("hay_stripe_events")
    .select("id,event_type,processing_status,processing_started_at")
    .eq("stripe_event_id", event.id)
    .single();
  if (ledgerError) {
    return NextResponse.json({ error: "Unable to load Stripe event." }, { status: 500 });
  }
  if (ledger.event_type !== event.type) {
    return NextResponse.json({ error: "Stripe event ID/type conflict." }, { status: 400 });
  }
  if (ledger.processing_status === "processed") {
    return NextResponse.json({ received: true });
  }

  const claimToken = crypto.randomUUID();
  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 15 * 60_000);
  let claimQuery = admin
    .from("hay_stripe_events")
    .update({
      processing_status: "processing",
      processed_at: null,
      error_details: null,
      processing_started_at: now.toISOString(),
      processing_token: claimToken
    })
    .eq("id", ledger.id);

  if (
    ledger.processing_status === "received" ||
    ledger.processing_status === "failed"
  ) {
    claimQuery = claimQuery.in("processing_status", ["received", "failed"]);
  } else if (ledger.processing_status === "processing") {
    if (
      ledger.processing_started_at &&
      new Date(ledger.processing_started_at).getTime() > staleCutoff.getTime()
    ) {
      return NextResponse.json({ received: true });
    }
    if (ledger.processing_started_at) {
      claimQuery = claimQuery
        .eq("processing_status", "processing")
        .lt("processing_started_at", staleCutoff.toISOString());
    } else {
      claimQuery = claimQuery
        .eq("processing_status", "processing")
        .is("processing_started_at", null);
    }
  } else {
    return NextResponse.json({ received: true });
  }

  const { data: claimed, error: claimError } = await claimQuery
    .select("id")
    .maybeSingle();
  if (claimError || !claimed) {
    return NextResponse.json({ received: true });
  }

  try {
    await processStripeEvent(event);
    const { error } = await admin
      .from("hay_stripe_events")
      .update({
        processing_status: "processed",
        processed_at: new Date().toISOString(),
        error_details: null,
        processing_started_at: null,
        processing_token: null
      })
      .eq("id", ledger.id)
      .eq("processing_token", claimToken);
    if (error) throw new Error(`Unable to mark event processed: ${error.message}`);
    return NextResponse.json({ received: true });
  } catch (error) {
    const detail = sanitizeWebhookError(error);
    await admin
      .from("hay_stripe_events")
      .update({
        processing_status: "failed",
        processed_at: new Date().toISOString(),
        error_details: detail,
        processing_started_at: null,
        processing_token: null
      })
      .eq("id", ledger.id)
      .eq("processing_token", claimToken);
    return NextResponse.json({ error: "Stripe event processing failed." }, { status: 500 });
  }
}

function sanitizeWebhookError(error: unknown) {
  if (error instanceof Stripe.errors.StripeError) {
    return `STRIPE_${error.code || error.type || "ERROR"}`.slice(0, 500);
  }
  if (error instanceof Error) {
    return `APPLICATION_${error.name || "ERROR"}`.slice(0, 500);
  }
  return "STRIPE_EVENT_PROCESSING_FAILED";
}
