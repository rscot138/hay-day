import "server-only";

import { createSupabaseAdminClient } from "./supabase-admin";
import { getHayDaysEntitlementSnapshot } from "./entitlement";
import { syncEvaluationCadence } from "./evaluation-cadence";
import { evaluateScheduledHayFieldAlerts } from "./alert-service";
import type { ScheduleClaim, ScheduledProcessorDependencies } from "./scheduled-processor";

export function createScheduledProcessorDependencies(): ScheduledProcessorDependencies {
  const client = createSupabaseAdminClient();
  return {
    async claim() {
      const { data, error } = await client.rpc("hay_claim_due_evaluation");
      if (error) throw new Error(`Unable to claim evaluation schedule: ${error.message}`);
      return (data?.[0] ?? null) as ScheduleClaim | null;
    },
    async context(claim) {
      const snapshot = await getHayDaysEntitlementSnapshot(claim.user_id);
      const entitlement = snapshot.entitlement;
      if (entitlement.status === "unavailable") throw new Error("Schedule entitlement unavailable.");

      async function load() {
        const [scheduleResult, fieldsResult] = await Promise.all([
          client.from("hay_evaluation_schedules")
            .select("enabled,billing_disabled,interval_minutes,last_evaluated_at,next_evaluation_at,claim_token,claim_expires_at")
            .eq("id", claim.id).eq("user_id", claim.user_id).eq("field_id", claim.field_id).maybeSingle(),
          client.from("hay_fields").select("id")
            .eq("user_id", claim.user_id).is("archived_at", null)
            .order("created_at", { ascending: true }).order("id", { ascending: true })
        ]);
        if (scheduleResult.error || fieldsResult.error) throw new Error("Unable to verify scheduled field.");
        if (!scheduleResult.data || scheduleResult.data.claim_token !== claim.claim_token ||
            Date.parse(scheduleResult.data.claim_expires_at) <= Date.now()) {
          throw new Error("Schedule claim is no longer available.");
        }
        return { schedule: scheduleResult.data, fields: fieldsResult.data ?? [] };
      }

      let current = await load();
      let eligible = current.fields.some((field) => field.id === claim.field_id) &&
        (entitlement.hasPro || current.fields[0]?.id === claim.field_id);
      if (current.schedule.billing_disabled ||
          current.schedule.interval_minutes !== entitlement.evaluationIntervalMinutes ||
          (!eligible && current.schedule.enabled)) {
        await syncEvaluationCadence(claim.user_id, entitlement.evaluationIntervalMinutes);
        current = await load();
        eligible = current.fields.some((field) => field.id === claim.field_id) &&
          (entitlement.hasPro || current.fields[0]?.id === claim.field_id);
      }
      eligible = eligible && current.schedule.enabled && !current.schedule.billing_disabled;
      const next = Date.parse(current.schedule.next_evaluation_at);
      const last = current.schedule.last_evaluated_at
        ? Date.parse(current.schedule.last_evaluated_at)
        : null;
      if (!Number.isFinite(next) || (last !== null && !Number.isFinite(last))) {
        throw new Error("Schedule timestamps are invalid.");
      }
      const minimum = last === null ? next : Math.max(next, last + entitlement.evaluationIntervalMinutes * 60_000);
      return {
        eligible,
        nextEvaluationAt: new Date(eligible ? minimum : Date.now() + 6 * 60 * 60_000).toISOString(),
        subscriptionUpdatedAt: snapshot.subscriptionUpdatedAt,
        isPro: entitlement.hasPro,
        proUntil: entitlement.hasPro ? entitlement.currentPeriodEnd : null
      };
    },
    async evaluate(claim, context) {
      return evaluateScheduledHayFieldAlerts(
        { userId: claim.user_id, fieldId: claim.field_id },
        {
          scheduleId: claim.id,
          token: claim.claim_token,
          subscriptionUpdatedAt: context.subscriptionUpdatedAt,
          isPro: context.isPro,
          proUntil: context.proUntil
        }
      );
    },
    async finish(claim, status, nextAt) {
      const { error } = await client.rpc("hay_finish_scheduled_evaluation", {
        p_schedule_id: claim.id,
        p_token: claim.claim_token,
        p_status: status,
        p_error: status === "failed" ? "SCHEDULED_EVALUATION_FAILED" : null,
        p_next_at: nextAt ?? null
      });
      if (error) throw new Error(`Unable to finish scheduled evaluation: ${error.message}`);
    }
  };
}
