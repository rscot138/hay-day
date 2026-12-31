type Field = { id: string; archived_at: string | null };
type Preference = {
  enabled: boolean;
  alert_types: string[];
  delivery_channels: string[];
} | null;

export function getEmailIneligibility(input: {
  fieldId: string;
  fields: Field[];
  entitlement: "free" | "pro";
  preference: Preference;
  alertType: string;
  catalogEnabled: boolean;
}): "field_ineligible" | "preference_disabled" | null {
  const active = input.fields.filter((field) => !field.archived_at);
  if (!active.some((field) => field.id === input.fieldId) ||
      (input.entitlement === "free" && active[0]?.id !== input.fieldId)) {
    return "field_ineligible";
  }
  if (!input.preference?.enabled ||
      !input.preference.alert_types.includes(input.alertType) ||
      !input.preference.delivery_channels.includes("email") ||
      !input.catalogEnabled) {
    return "preference_disabled";
  }
  return null;
}
