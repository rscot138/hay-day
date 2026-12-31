import type { FieldSettings } from "@/app/types/hay";

export const FIELD_STORAGE_KEY = "hay-decision-field-v1";
export const FIELD_IMPORT_KEY = "hay-saved-field-import-v1";
export const FIELD_SELECTION_KEY = "hay-saved-field-selection-v1";

export type SavedField = Omit<FieldSettings, "timezone"> & {
  id: string;
  timezone: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  isLocked: boolean;
  alertsEligible: boolean;
};

const cropTypes = ["alfalfa", "grass", "mixed"] as const;
const swathDensities = ["light", "medium", "heavy"] as const;
const conditionings = ["none", "roller", "impeller"] as const;
const harvestMethods = ["dry_hay", "baleage"] as const;
const lastCutTimings = ["recent", "20-25", "25-30", "30+", "unknown"] as const;

export function parseFieldSettings(
  value: unknown,
  requireName = false
): FieldSettings | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const field = value as Record<string, unknown>;
  if (
    typeof field.name !== "string" ||
    field.name.length > 80 ||
    (requireName && !field.name.trim()) ||
    !isOneOf(field.cropType, cropTypes) ||
    !isOneOf(field.swathDensity, swathDensities) ||
    !isOneOf(field.conditioning, conditionings) ||
    !isOneOf(field.harvestMethod, harvestMethods) ||
    !isOneOf(field.lastCutTiming, lastCutTimings)
  ) {
    return null;
  }

  const hasLatitude = field.latitude !== undefined && field.latitude !== null;
  const hasLongitude = field.longitude !== undefined && field.longitude !== null;
  if (hasLatitude !== hasLongitude) return null;

  if (
    hasLatitude &&
    (typeof field.latitude !== "number" ||
      typeof field.longitude !== "number" ||
      !Number.isFinite(field.latitude) ||
      !Number.isFinite(field.longitude) ||
      field.latitude < -90 ||
      field.latitude > 90 ||
      field.longitude < -180 ||
      field.longitude > 180)
  ) {
    return null;
  }

  if (
    field.timezone !== undefined &&
    field.timezone !== null &&
    (typeof field.timezone !== "string" ||
      field.timezone.length > 100 ||
      !isTimeZone(field.timezone))
  ) {
    return null;
  }

  return {
    name: field.name.trim(),
    cropType: field.cropType,
    swathDensity: field.swathDensity,
    conditioning: field.conditioning,
    harvestMethod: field.harvestMethod,
    lastCutTiming: field.lastCutTiming,
    ...(hasLatitude
      ? {
          latitude: field.latitude as number,
          longitude: field.longitude as number
        }
      : {}),
    ...(typeof field.timezone === "string" ? { timezone: field.timezone } : {})
  };
}

export function getFreeEligibleFieldId(fields: readonly SavedField[]) {
  return fields
    .filter((field) => !field.archivedAt)
    .slice()
    .sort((left, right) => {
      const byCreated = left.createdAt.localeCompare(right.createdAt);
      return byCreated || left.id.localeCompare(right.id);
    })[0]?.id ?? null;
}

function isOneOf<const T extends readonly string[]>(
  value: unknown,
  values: T
): value is T[number] {
  return typeof value === "string" && values.includes(value);
}

function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
