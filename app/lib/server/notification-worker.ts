import type { EmailPayload } from "./notification-email";

export type DeliveryClaim = {
  id: string;
  history_id: string;
  claim_token: string;
  attempts: number;
  request_payload: EmailPayload | null;
};

export type DeliveryResult = {
  status: "sent" | "retry_eligible" | "permanently_failed" | "uncertain" | "cancelled";
  errorCode?: string;
  providerMessageId?: string;
  providerResponse?: { status: number; name?: string };
};

export interface DeliveryRepository {
  claim(): Promise<DeliveryClaim | null>;
  prepare(claim: DeliveryClaim): Promise<{ payload: EmailPayload } | { cancel: string }>;
  begin(claim: DeliveryClaim, payload: EmailPayload): Promise<EmailPayload>;
  finish(claim: DeliveryClaim, result: DeliveryResult): Promise<void>;
}

export type EmailProvider = (payload: EmailPayload, idempotencyKey: string) => Promise<DeliveryResult>;

export async function processEmailDeliveries(
  repository: DeliveryRepository,
  send: EmailProvider,
  limit = 20
) {
  const counts = { processed: 0, sent: 0, failed: 0 };
  for (let index = 0; index < limit; index++) {
    const claim = await repository.claim();
    if (!claim) break;
    counts.processed++;
    let result: DeliveryResult;
    let submissionStarted = false;
    try {
      const prepared = await repository.prepare(claim);
      if ("cancel" in prepared) {
        result = { status: "cancelled", errorCode: prepared.cancel };
      } else {
        const payload = await repository.begin(claim, prepared.payload);
        submissionStarted = true;
        result = await send(payload, `hay-email/${claim.history_id}`);
      }
    } catch (error) {
      console.error("Email delivery processing failed", {
        deliveryId: claim.id,
        phase: submissionStarted ? "submission" : "preparation",
        error: error instanceof Error ? error.name : "unknown"
      });
      result = submissionStarted
        ? { status: "uncertain", errorCode: "submission_outcome_unknown" }
        : { status: "retry_eligible", errorCode: "preparation_failed" };
    }

    try {
      await repository.finish(claim, result);
      if (result.status === "sent") counts.sent++;
      else counts.failed++;
    } catch (error) {
      console.error("Unable to persist email delivery outcome", {
        deliveryId: claim.id,
        error: error instanceof Error ? error.name : "unknown"
      });
      counts.failed++;
    }
  }
  return counts;
}
