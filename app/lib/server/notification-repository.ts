import "server-only";

import { createSupabaseAdminClient } from "./supabase-admin";
import { getHayDaysEntitlement } from "./entitlement";
import { HAY_ALERT_TYPES } from "./alert-types";
import { renderAlertEmail } from "./notification-email";
import { getEmailIneligibility } from "./notification-eligibility";
import type { DeliveryClaim, DeliveryRepository, DeliveryResult } from "./notification-worker";
import type { EmailPayload } from "./notification-email";

export function createNotificationRepository(siteOrigin: string): DeliveryRepository {
  const client = createSupabaseAdminClient();
  return {
    async claim() {
      const { data, error } = await client.rpc("hay_claim_email_delivery");
      if (error) throw new Error(`Unable to claim email delivery: ${error.message}`);
      return (data?.[0] ?? null) as DeliveryClaim | null;
    },

    async prepare(claim) {
      const { data: history, error: historyError } = await client
        .from("hay_alert_history")
        .select("id,user_id,field_id,evaluation_id,alert_type,delivery_status")
        .eq("id", claim.history_id)
        .maybeSingle();
      if (historyError) throw new Error(`Unable to load notification: ${historyError.message}`);
      if (!history || history.delivery_status !== "pending" || !history.field_id) {
        return { cancel: "notification_unavailable" };
      }
      if (history.alert_type !== HAY_ALERT_TYPES.developing &&
          history.alert_type !== HAY_ALERT_TYPES.deteriorating) {
        return { cancel: "unsupported_alert_type" };
      }

      const [fieldsResult, preferenceResult, evaluationResult, catalogResult, userResult, entitlement] =
        await Promise.all([
          client.from("hay_fields")
            .select("id,name,latitude,longitude,archived_at,created_at")
            .eq("user_id", history.user_id)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true }),
          client.from("hay_alert_preferences").select("enabled,alert_types,delivery_channels")
            .eq("user_id", history.user_id).eq("field_id", history.field_id).maybeSingle(),
          client.from("hay_alert_evaluations").select("conditions")
            .eq("id", history.evaluation_id).eq("user_id", history.user_id)
            .eq("field_id", history.field_id).maybeSingle(),
          client.from("hay_alert_types").select("enabled")
            .eq("alert_type", history.alert_type).maybeSingle(),
          client.auth.admin.getUserById(history.user_id),
          getHayDaysEntitlement(history.user_id)
        ]);
      for (const result of [fieldsResult, preferenceResult, evaluationResult, catalogResult, userResult]) {
        if (result.error) throw new Error(`Unable to verify email eligibility: ${result.error.message}`);
      }
      if (entitlement.status === "unavailable") throw new Error("Email entitlement unavailable.");
      const fields = fieldsResult.data ?? [];
      const ineligible = getEmailIneligibility({
        fieldId: history.field_id,
        fields,
        entitlement: entitlement.status,
        preference: preferenceResult.data,
        alertType: history.alert_type,
        catalogEnabled: catalogResult.data?.enabled === true
      });
      if (ineligible) return { cancel: ineligible };
      const field = fields.find((item) => item.id === history.field_id);
      if (!field) throw new Error("Eligible field missing from result.");
      const recipient = userResult.data.user?.email;
      if (!recipient || !userResult.data.user?.email_confirmed_at) {
        return { cancel: "recipient_unavailable" };
      }
      if (claim.request_payload && claim.request_payload.to[0] !== recipient) {
        return { cancel: "recipient_changed" };
      }
      if (typeof field.latitude !== "number" || typeof field.longitude !== "number" ||
          !evaluationResult.data) {
        return { cancel: "notification_data_unavailable" };
      }
      const payload = claim.request_payload ?? renderAlertEmail({
        alertType: history.alert_type,
        fieldId: field.id,
        fieldName: field.name,
        latitude: field.latitude,
        longitude: field.longitude,
        conditions: evaluationResult.data.conditions,
        recipient,
        siteOrigin
      });
      return { payload };
    },

    async begin(claim, payload) {
      const { data, error } = await client.rpc("hay_begin_email_submission", {
        p_id: claim.id, p_token: claim.claim_token, p_payload: payload
      });
      if (error || !data) throw new Error(`Unable to begin email submission: ${error?.message ?? "missing payload"}`);
      return data as EmailPayload;
    },

    async finish(claim: DeliveryClaim, result: DeliveryResult) {
      const { error } = await client.rpc("hay_finish_email_delivery", {
        p_id: claim.id,
        p_token: claim.claim_token,
        p_status: result.status,
        p_error_code: result.errorCode ?? null,
        p_provider_message_id: result.providerMessageId ?? null,
        p_provider_response: result.providerResponse ?? null
      });
      if (error) throw new Error(`Unable to finish email delivery: ${error.message}`);
    }
  };
}
