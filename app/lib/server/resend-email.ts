import "server-only";

import type { EmailProvider } from "./notification-worker";
import { classifyResendResponse } from "./resend-response";

export function createResendEmailProvider(apiKey: string): EmailProvider {
  if (!apiKey.trim()) throw new Error("RESEND_API_KEY is not configured.");
  return async (payload, idempotencyKey) => {
    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000)
      });
    } catch {
      return { status: "uncertain", errorCode: "provider_response_unknown" };
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return {
        status: "uncertain",
        errorCode: "provider_response_invalid",
        providerResponse: { status: response.status }
      };
    }
    return classifyResendResponse(response.status, body);
  };
}
