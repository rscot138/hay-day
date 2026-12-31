import type { DeliveryResult } from "./notification-worker";

export function classifyResendResponse(status: number, body: unknown): DeliveryResult {
  const data = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const name = typeof data.name === "string" && /^[a-z_]{1,80}$/.test(data.name) ? data.name : undefined;
  const providerResponse = { status, ...(name ? { name } : {}) };
  if (status >= 200 && status < 300 && typeof data.id === "string" && data.id.trim()) {
    return { status: "sent", providerMessageId: data.id, providerResponse };
  }
  if (status === 429) {
    return { status: "retry_eligible", errorCode: "provider_rate_limited", providerResponse };
  }
  if (status >= 400 && status < 500 && status !== 409) {
    return { status: "permanently_failed", errorCode: "provider_rejected", providerResponse };
  }
  return { status: "uncertain", errorCode: "provider_response_unknown", providerResponse };
}
