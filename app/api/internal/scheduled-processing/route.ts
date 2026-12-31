import { timingSafeEqual } from "node:crypto";
import { createSupabaseAdminClient } from "@/app/lib/server/supabase-admin";
import { createScheduledProcessorDependencies } from "@/app/lib/server/scheduled-repository";
import { processDueEvaluations } from "@/app/lib/server/scheduled-processor";
import { runEmailDeliveries } from "@/app/lib/server/email-delivery-service";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) {
    console.error("CRON_SECRET must contain at least 32 characters.");
    return Response.json({ error: "Scheduled processing is not configured." }, { status: 503 });
  }
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  const started = Date.now();
  let runId: string | null = null;
  let client: ReturnType<typeof createSupabaseAdminClient> | undefined;
  try {
    client = createSupabaseAdminClient();
    const now = new Date();
    const { error: recoveryError } = await client.from("hay_scheduler_runs").update({
      status: "interrupted",
      completed_at: now.toISOString(),
      error_code: "INVOCATION_EXPIRED"
    }).eq("status", "running").lt("started_at", new Date(now.getTime() - 15 * 60_000).toISOString());
    if (recoveryError) throw new Error("Unable to recover interrupted scheduler runs.");

    const { data: run, error: runError } = await client.from("hay_scheduler_runs")
      .insert({ status: "running" }).select("id").single();
    if (runError || !run) throw new Error("Unable to start scheduler run.");
    runId = run.id;

    const { data: prepared, error: prepareError } = await client.rpc("hay_prepare_evaluation_schedules", { p_limit: 100 });
    if (prepareError) throw new Error("Unable to prepare evaluation schedules.");
    const evaluations = await processDueEvaluations(createScheduledProcessorDependencies());
    let email: Awaited<ReturnType<typeof runEmailDeliveries>> | null = null;
    let emailError: string | null = null;
    try {
      email = await runEmailDeliveries(5);
    } catch (error) {
      console.error("Scheduled email delivery failed", error instanceof Error ? error.name : "unknown");
      emailError = "EMAIL_DELIVERY_FAILED";
    }

    const metrics = { prepared, evaluations, email, emailError };
    const duration = Date.now() - started;
    const { error: finishError } = await client.from("hay_scheduler_runs").update({
      status: "completed", completed_at: new Date().toISOString(), duration_ms: duration, metrics
    }).eq("id", runId).eq("status", "running");
    if (finishError) throw new Error("Unable to persist scheduler metrics.");
    return Response.json({ runId, durationMs: duration, ...metrics }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error("Scheduled processing failed", error instanceof Error ? error.name : "unknown");
    if (runId && client) {
      const { error: finishError } = await client.from("hay_scheduler_runs").update({
        status: "failed", completed_at: new Date().toISOString(),
        duration_ms: Date.now() - started, error_code: "SCHEDULER_FAILED"
      }).eq("id", runId).eq("status", "running");
      if (finishError) console.error("Unable to persist scheduler failure.");
    }
    return Response.json({ error: "Scheduled processing failed." }, { status: 500 });
  }
}
