export type EvaluationScheduleState = {
  intervalMinutes: 360 | 1440;
  lastEvaluatedAt: string | null;
  enabled: boolean;
  billingDisabled: boolean;
};

export type EvaluationScheduleUpdate = {
  intervalMinutes: 360 | 1440;
  lastEntitlementCheckedAt: string;
  nextEvaluationAt?: string;
  enabled?: boolean;
  billingDisabled?: boolean;
};

export function getEvaluationScheduleUpdate(
  schedule: EvaluationScheduleState,
  active: boolean,
  eligible: boolean,
  intervalMinutes: 360 | 1440,
  now: Date
): EvaluationScheduleUpdate {
  const update: EvaluationScheduleUpdate = {
    intervalMinutes,
    lastEntitlementCheckedAt: now.toISOString()
  };

  if (!eligible && schedule.enabled) {
    update.enabled = false;
    if (active && intervalMinutes === 1440) update.billingDisabled = true;
  } else if (eligible && schedule.billingDisabled) {
    update.enabled = true;
    update.billingDisabled = false;
  }

  if (schedule.intervalMinutes !== intervalMinutes) {
    const last = schedule.lastEvaluatedAt
      ? new Date(schedule.lastEvaluatedAt)
      : null;
    const target =
      last && Number.isFinite(last.getTime())
        ? new Date(last.getTime() + intervalMinutes * 60_000)
        : intervalMinutes === 360
          ? now
          : new Date(now.getTime() + intervalMinutes * 60_000);
    update.nextEvaluationAt =
      target.getTime() > now.getTime() ? target.toISOString() : now.toISOString();
  }

  return update;
}
