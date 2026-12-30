import "server-only";

import { createSupabaseAdminClient } from "@/app/lib/server/supabase-admin";

export async function syncEvaluationCadence(
  userId: string,
  intervalMinutes: 360 | 1440
) {
  const client = createSupabaseAdminClient();
  const { data, error } = await client
    .from("hay_evaluation_schedules")
    .select("id,interval_minutes,last_evaluated_at")
    .eq("user_id", userId);
  if (error) throw new Error(`Unable to load evaluation schedules: ${error.message}`);

  const now = new Date();
  for (const schedule of data ?? []) {
    const changed = schedule.interval_minutes !== intervalMinutes;
    const changes: {
      interval_minutes: 360 | 1440;
      last_entitlement_checked_at: string;
      next_evaluation_at?: string;
    } = {
      interval_minutes: intervalMinutes,
      last_entitlement_checked_at: now.toISOString()
    };
    if (changed) {
      const last = schedule.last_evaluated_at
        ? new Date(schedule.last_evaluated_at)
        : null;
      const target =
        last && Number.isFinite(last.getTime())
          ? new Date(last.getTime() + intervalMinutes * 60_000)
          : intervalMinutes === 360
            ? now
            : new Date(now.getTime() + intervalMinutes * 60_000);
      changes.next_evaluation_at =
        target.getTime() > now.getTime()
          ? target.toISOString()
          : now.toISOString();
    }
    const { error: updateError } = await client
      .from("hay_evaluation_schedules")
      .update(changes)
      .eq("id", schedule.id)
      .eq("user_id", userId);
    if (updateError) {
      throw new Error(`Unable to update evaluation schedule: ${updateError.message}`);
    }
  }
}
