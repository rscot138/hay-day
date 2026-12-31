import "server-only";

import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/app/lib/supabase/server";
import { getFreeEligibleFieldId, parseFieldSettings } from "@/app/lib/field-management";
import type { SavedField } from "@/app/lib/field-management";
import { getHayDaysEntitlement } from "@/app/lib/server/entitlement";
import { syncEvaluationCadence } from "@/app/lib/server/evaluation-cadence";
import { createSupabaseAdminClient } from "@/app/lib/server/supabase-admin";
import type { FieldSettings } from "@/app/types/hay";

type HayFieldRow = {
  id: string;
  user_id: string;
  name: string;
  crop_type: FieldSettings["cropType"];
  swath_density: FieldSettings["swathDensity"];
  conditioning: FieldSettings["conditioning"];
  harvest_method: FieldSettings["harvestMethod"];
  last_cut_timing: FieldSettings["lastCutTiming"];
  latitude: number | null;
  longitude: number | null;
  timezone: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  guest_migration_key: string | null;
};

export class FieldServiceError extends Error {
  constructor(
    public readonly code:
      | "INVALID_FIELD"
      | "FIELD_LIMIT_REACHED"
      | "ENTITLEMENT_UNAVAILABLE"
      | "FIELD_NOT_FOUND"
      | "FIELD_CHANGED"
      | "FIELD_ACCESS_DENIED"
      | "DATABASE_ERROR",
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "FieldServiceError";
  }
}

export async function getAuthenticatedUserId() {
  const client = await createSupabaseServerClient();
  const { data, error } = await client.auth.getUser();
  if (error && isAuthSessionMissingError(error)) return null;
  if (error) throw new FieldServiceError("DATABASE_ERROR", "Unable to verify your account.", 500);
  return data.user?.id ?? null;
}

export async function listSavedFields(userId: string) {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("hay_fields")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) {
    throw new FieldServiceError("DATABASE_ERROR", "Unable to load your fields.", 500);
  }

  const rawRows = (data ?? []) as HayFieldRow[];
  const entitlement = await getHayDaysEntitlement(userId);
  const fields = rawRows.map((row) => mapSavedField(row, false, false));
  const freeFieldId = getFreeEligibleFieldId(fields);
  const hasPro = entitlement.status === "pro";

  return {
    fields: fields.map((field) => {
      const active = !field.archivedAt;
      const eligible = active && (hasPro || field.id === freeFieldId);
      return {
        ...field,
        isLocked: active && !eligible,
        alertsEligible: eligible
      };
    }),
    entitlement: {
      status: entitlement.status,
      tier: hasPro ? "pro" as const : "free" as const,
      fieldLimit: hasPro ? null : 1
    }
  };
}

export async function createSavedField(
  userId: string,
  field: FieldSettings,
  guestMigrationKey: string | null = null
) {
  const parsed = parseFieldSettings(field, false);
  if (!parsed) {
    throw new FieldServiceError("INVALID_FIELD", "Enter valid field settings and coordinates.", 400);
  }

  const entitlement = await getHayDaysEntitlement(userId);
  if (entitlement.status === "unavailable") {
    throw new FieldServiceError(
      "ENTITLEMENT_UNAVAILABLE",
      "Your plan could not be verified. Try again before saving this field.",
      503
    );
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("hay_create_field_with_limit", {
    p_user_id: userId,
    p_field_limit: entitlement.hasPro ? null : 1,
    p_name: parsed.name.trim() || "My Field",
    p_crop_type: parsed.cropType,
    p_swath_density: parsed.swathDensity,
    p_conditioning: parsed.conditioning,
    p_harvest_method: parsed.harvestMethod,
    p_last_cut_timing: parsed.lastCutTiming,
    p_latitude: parsed.latitude ?? null,
    p_longitude: parsed.longitude ?? null,
    p_timezone: parsed.timezone ?? null,
    p_guest_migration_key: guestMigrationKey
  });

  if (error) {
    if (error.message.includes("FIELD_LIMIT_REACHED")) {
      throw new FieldServiceError(
        "FIELD_LIMIT_REACHED",
        "Free includes one active field. Archive a field or upgrade to save another.",
        409
      );
    }
    if (error.message.includes("INVALID_")) {
      throw new FieldServiceError("INVALID_FIELD", "Enter valid field settings.", 400);
    }
    throw new FieldServiceError("DATABASE_ERROR", "Unable to save this field.", 500);
  }

  const returned = (Array.isArray(data) ? data[0] : data) as HayFieldRow | null;
  if (!returned?.id) {
    throw new FieldServiceError("DATABASE_ERROR", "The saved field could not be confirmed.", 500);
  }
  return {
    field: await getSavedField(userId, returned.id),
    guestSettingsPersisted:
      guestMigrationKey === null || fieldSettingsMatch(returned, parsed)
  };
}

export async function updateSavedField(
  userId: string,
  fieldId: string,
  field: FieldSettings
) {
  await getSavedField(userId, fieldId);
  const parsed = parseFieldSettings(field, true);
  if (!parsed) {
    throw new FieldServiceError("INVALID_FIELD", "Enter a field name and valid field settings.", 400);
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("hay_fields")
    .update({
      name: parsed.name,
      crop_type: parsed.cropType,
      swath_density: parsed.swathDensity,
      conditioning: parsed.conditioning,
      harvest_method: parsed.harvestMethod,
      last_cut_timing: parsed.lastCutTiming,
      latitude: parsed.latitude ?? null,
      longitude: parsed.longitude ?? null,
      timezone: parsed.timezone ?? null
    })
    .eq("id", fieldId)
    .eq("user_id", userId)
    .is("archived_at", null)
    .select("*")
    .maybeSingle();

  if (error) {
    throw new FieldServiceError("DATABASE_ERROR", "Unable to update this field.", 500);
  }
  if (!data) {
    throw new FieldServiceError("FIELD_NOT_FOUND", "This field is not available.", 404);
  }
  return mapSavedField(data as HayFieldRow, false, false);
}

export async function archiveSavedField(userId: string, fieldId: string) {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.rpc("hay_archive_field", {
    p_user_id: userId,
    p_field_id: fieldId
  });
  if (error) {
    if (error.message.includes("FIELD_NOT_FOUND")) {
      throw new FieldServiceError("FIELD_NOT_FOUND", "This field is not available.", 404);
    }
    throw new FieldServiceError("DATABASE_ERROR", "Unable to archive this field.", 500);
  }

  const entitlement = await getHayDaysEntitlement(userId);
  if (entitlement.status === "unavailable") {
    throw new FieldServiceError("ENTITLEMENT_UNAVAILABLE", "Your plan could not be verified.", 503);
  }
  await syncEvaluationCadence(userId, entitlement.evaluationIntervalMinutes);
}

export async function getSavedField(userId: string, fieldId: string) {
  const result = await listSavedFields(userId);
  const field = result.fields.find((item) => item.id === fieldId);
  if (!field) {
    throw new FieldServiceError("FIELD_NOT_FOUND", "This field is not available.", 404);
  }
  if (field.isLocked) {
    throw new FieldServiceError(
      "FIELD_ACCESS_DENIED",
      "Upgrade to Pro to use this field.",
      403
    );
  }
  if (field.archivedAt) {
    throw new FieldServiceError("FIELD_NOT_FOUND", "This field is archived.", 404);
  }
  return field;
}

export async function saveFieldTimezone(
  userId: string,
  fieldId: string,
  timezone: string,
  latitude: number,
  longitude: number
) {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("hay_fields")
    .update({ timezone })
    .eq("id", fieldId)
    .eq("user_id", userId)
    .eq("latitude", latitude)
    .eq("longitude", longitude)
    .is("archived_at", null)
    .select("id")
    .maybeSingle();
  if (error) {
    throw new FieldServiceError("DATABASE_ERROR", "Unable to save the field time zone.", 500);
  }
  if (!data) {
    throw new FieldServiceError(
      "FIELD_CHANGED",
      "The field changed while its forecast was loading. Recheck it.",
      409
    );
  }
}

function mapSavedField(
  row: HayFieldRow,
  isLocked: boolean,
  alertsEligible: boolean
): SavedField {
  return {
    id: row.id,
    name: row.name,
    cropType: row.crop_type,
    swathDensity: row.swath_density,
    conditioning: row.conditioning,
    harvestMethod: row.harvest_method,
    lastCutTiming: row.last_cut_timing,
    ...(row.latitude !== null ? { latitude: row.latitude } : {}),
    ...(row.longitude !== null ? { longitude: row.longitude } : {}),
    timezone: row.timezone,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
    isLocked,
    alertsEligible
  };
}

function fieldSettingsMatch(row: HayFieldRow, field: FieldSettings) {
  return (
    row.name === (field.name.trim() || "My Field") &&
    row.crop_type === field.cropType &&
    row.swath_density === field.swathDensity &&
    row.conditioning === field.conditioning &&
    row.harvest_method === field.harvestMethod &&
    row.last_cut_timing === field.lastCutTiming &&
    row.latitude === (field.latitude ?? null) &&
    row.longitude === (field.longitude ?? null) &&
    (field.timezone === undefined || row.timezone === field.timezone)
  );
}
