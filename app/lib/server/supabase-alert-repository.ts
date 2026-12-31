import "server-only";

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import {
  ActiveAlertEvaluation,
  AlertEvaluationOutcome
} from "@/app/lib/server/alert-types";
import {
  AlertEvaluationRepository,
  AlertPreference,
  CompleteAlertEvaluationInput,
  CompleteAlertEvaluationResult,
  PreviousAlertRun
} from "@/app/lib/server/alert-persistence";
import { getHayDaysEntitlement } from "@/app/lib/server/entitlement";
import type { HayEntitlementResult } from "@/app/lib/billing-entitlement";

let adminClient: SupabaseClient | undefined;

function getAdminClient() {
  if (adminClient) return adminClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("Supabase server credentials are not configured.");
  }
  adminClient = createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false
    }
  });
  return adminClient;
}

export function createSupabaseAlertRepository(
  client: SupabaseClient = getAdminClient(),
  entitlementLookup: (
    userId: string
  ) => Promise<Pick<HayEntitlementResult, "status">> = getHayDaysEntitlement,
  scheduledClaim?: {
    scheduleId: string;
    token: string;
    subscriptionUpdatedAt: string | null;
    isPro: boolean;
    proUntil: string | null;
  }
): AlertEvaluationRepository {
  return {
    async getOwnedField(userId, fieldId) {
      const { data, error } = await client
        .from("hay_fields")
        .select("id,name,crop_type,swath_density,conditioning,harvest_method,last_cut_timing,latitude,longitude,timezone,created_at")
        .eq("user_id", userId)
        .is("archived_at", null)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (error) throw new Error(`Unable to load owned field: ${error.message}`);
      const rows = data ?? [];
      const field = rows.find((row) => row.id === fieldId);
      if (!field) return null;

      if (rows[0]?.id !== fieldId) {
        const entitlement = await entitlementLookup(userId);
        if (entitlement.status !== "pro") return null;
      }

      return {
        id: field.id,
        name: field.name,
        cropType: field.crop_type,
        swathDensity: field.swath_density,
        conditioning: field.conditioning,
        harvestMethod: field.harvest_method,
        lastCutTiming: field.last_cut_timing,
        latitude: field.latitude ?? undefined,
        longitude: field.longitude ?? undefined,
        timezone: field.timezone ?? undefined
      };
    },

    async getPreference(userId, fieldId) {
      const { data, error } = await client
        .from("hay_alert_preferences")
        .select("enabled,alert_types,delivery_channels")
        .eq("user_id", userId)
        .eq("field_id", fieldId)
        .maybeSingle();
      if (error) throw new Error(`Unable to load alert preferences: ${error.message}`);
      return data as AlertPreference | null;
    },

    async getEnabledCatalogTypes() {
      const { data, error } = await client
        .from("hay_alert_types")
        .select("alert_type")
        .eq("enabled", true);
      if (error) throw new Error(`Unable to load alert type catalog: ${error.message}`);
      return (data ?? []).map((row) => row.alert_type as string);
    },

    async createRun(userId, fieldId) {
      const { data, error } = await client
        .from("hay_alert_evaluation_runs")
        .insert({ user_id: userId, field_id: fieldId })
        .select("id")
        .single();
      if (error) throw new Error(`Unable to create alert evaluation run: ${error.message}`);
      return data.id as string;
    },

    async skipRun(runId, outcome) {
      await updateRun(client, runId, {
        status: "skipped",
        outcome,
        completed_at: new Date().toISOString()
      });
    },

    async failRun(runId, errorDetails) {
      await updateRun(client, runId, {
        status: "failed",
        outcome: "failed",
        error_details: errorDetails,
        completed_at: new Date().toISOString()
      });
    },

    async getLatestCompletedRun(userId, fieldId) {
      const { data, error } = await client
        .from("hay_alert_evaluation_runs")
        .select("state_snapshot")
        .eq("user_id", userId)
        .eq("field_id", fieldId)
        .eq("status", "completed")
        .not("state_snapshot", "is", null)
        .order("completed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`Unable to load previous alert state: ${error.message}`);
      return data as PreviousAlertRun | null;
    },

    async getActiveEvaluations(userId, fieldId) {
      const { data, error } = await client
        .from("hay_alert_evaluations")
        .select("id,alert_type,event_identifier,conditions")
        .eq("user_id", userId)
        .eq("field_id", fieldId)
        .eq("status", "active");
      if (error) throw new Error(`Unable to load active alert evaluations: ${error.message}`);
      return (data ?? []) as ActiveAlertEvaluation[];
    },

    async completeRun(input) {
      const completion = {
        p_run_id: input.runId,
        p_user_id: input.userId,
        p_field_id: input.fieldId,
        p_evaluated_at: input.evaluatedAt,
        p_forecast_reference: input.forecastReference,
        p_weather_snapshot: input.weatherSnapshot,
        p_decision_snapshot: input.decisionSnapshot,
        p_state_snapshot: input.stateSnapshot,
        p_resolve_event_ids: input.resolveEventIds,
        p_active_events: input.activeEvents
      };
      const { data, error } = scheduledClaim
        ? await client.rpc("hay_complete_scheduled_alert_evaluation", {
            ...completion,
            p_schedule_id: scheduledClaim.scheduleId,
            p_token: scheduledClaim.token,
            p_subscription_updated_at: scheduledClaim.subscriptionUpdatedAt,
            p_is_pro: scheduledClaim.isPro,
            p_pro_until: scheduledClaim.proUntil
          })
        : await client.rpc("hay_complete_alert_evaluation", completion);
      if (error) throw new Error(`Unable to persist alert evaluation: ${error.message}`);
      return parseCompletionResult(data);
    }
  };
}

async function updateRun(
  client: SupabaseClient,
  runId: string,
  changes: {
    status: "skipped" | "failed";
    outcome: Exclude<AlertEvaluationOutcome, "no_event" | "event_detected">;
    completed_at: string;
    error_details?: string;
  }
) {
  const { data, error } = await client
    .from("hay_alert_evaluation_runs")
    .update(changes)
    .eq("id", runId)
    .eq("status", "running")
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`Unable to finish alert evaluation run: ${error.message}`);
  if (!data) throw new Error("Alert evaluation run was no longer running.");
}

function parseCompletionResult(data: unknown): CompleteAlertEvaluationResult {
  if (typeof data !== "object" || data === null) {
    throw new Error("Alert persistence returned an invalid completion result.");
  }
  const result = data as {
    outcome?: unknown;
    stale?: unknown;
    createdEvents?: unknown;
    notificationCount?: unknown;
  };
  if (
    (result.outcome !== "no_event" && result.outcome !== "event_detected") ||
    typeof result.stale !== "boolean" ||
    !Array.isArray(result.createdEvents) ||
    typeof result.notificationCount !== "number"
  ) {
    throw new Error("Alert persistence returned an invalid completion result.");
  }
  const events = result.createdEvents.map((value) => {
    if (typeof value !== "object" || value === null) {
      throw new Error("Alert persistence returned an invalid event.");
    }
    const event = value as Record<string, unknown>;
    if (
      typeof event.evaluationId !== "string" ||
      typeof event.occurrenceId !== "string" ||
      typeof event.alertType !== "string" ||
      typeof event.eventIdentifier !== "string" ||
      typeof event.notificationPending !== "boolean"
    ) {
      throw new Error("Alert persistence returned an invalid event.");
    }
    return {
      evaluationId: event.evaluationId,
      occurrenceId: event.occurrenceId,
      alertType: event.alertType,
      eventIdentifier: event.eventIdentifier,
      notificationPending: event.notificationPending
    };
  });
  return {
    outcome: result.outcome,
    stale: result.stale,
    events,
    notificationCount: result.notificationCount
  };
}
