import "server-only";

import { getEvaluationScheduleUpdate } from "@/app/lib/evaluation-cadence-rules";
import { createSupabaseAdminClient } from "@/app/lib/server/supabase-admin";

export async function syncEvaluationCadence(
  userId: string,
  intervalMinutes: 360 | 1440
) {
  const client = createSupabaseAdminClient();
  const { data: fields, error: fieldsError } = await client
    .from("hay_fields")
    .select("id,created_at,archived_at")
    .eq("user_id", userId)
    .is("archived_at", null)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (fieldsError) {
    throw new Error(`Unable to load fields for evaluation schedules: ${fieldsError.message}`);
  }

  const isPro = intervalMinutes === 360;
  const eligibleFieldIds = new Set(
    isPro ? (fields ?? []).map((field) => field.id) : (fields ?? []).slice(0, 1).map((field) => field.id)
  );
  const activeFieldIds = new Set((fields ?? []).map((field) => field.id));
  const { data, error } = await client
    .from("hay_evaluation_schedules")
    .select("id,field_id,interval_minutes,last_evaluated_at,enabled,billing_disabled,updated_at")
    .eq("user_id", userId);
  if (error) throw new Error(`Unable to load evaluation schedules: ${error.message}`);

  const now = new Date();
  for (const schedule of data ?? []) {
    const active = activeFieldIds.has(schedule.field_id);
    const eligible = active && eligibleFieldIds.has(schedule.field_id);
    const update = getEvaluationScheduleUpdate(
      {
        intervalMinutes: schedule.interval_minutes,
        lastEvaluatedAt: schedule.last_evaluated_at,
        enabled: schedule.enabled,
        billingDisabled: schedule.billing_disabled
      },
      active,
      eligible,
      intervalMinutes,
      now
    );
    const changes = {
      interval_minutes: update.intervalMinutes,
      last_entitlement_checked_at: update.lastEntitlementCheckedAt,
      ...(update.nextEvaluationAt
        ? { next_evaluation_at: update.nextEvaluationAt }
        : {}),
      ...(update.enabled !== undefined ? { enabled: update.enabled } : {}),
      ...(update.billingDisabled !== undefined
        ? { billing_disabled: update.billingDisabled }
        : {})
    };
    const { data: updated, error: updateError } = await client
      .from("hay_evaluation_schedules")
      .update(changes)
      .eq("id", schedule.id)
      .eq("user_id", userId)
      .eq("updated_at", schedule.updated_at)
      .select("id")
      .maybeSingle();
    if (updateError) {
      throw new Error(`Unable to update evaluation schedule: ${updateError.message}`);
    }
    if (!updated) throw new Error("Evaluation schedule changed during cadence synchronization.");
  }
}
