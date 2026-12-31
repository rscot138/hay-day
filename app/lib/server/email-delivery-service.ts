import "server-only";

import { createNotificationRepository } from "./notification-repository";
import { processEmailDeliveries } from "./notification-worker";
import { createResendEmailProvider } from "./resend-email";

export function runEmailDeliveries(limit = 20) {
  const apiKey = process.env.RESEND_API_KEY;
  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL;
  if (!apiKey || !configuredOrigin) throw new Error("Email provider or site URL is not configured.");
  const url = new URL(configuredOrigin);
  if (url.username || url.password || (url.protocol !== "https:" &&
    !(process.env.NODE_ENV !== "production" && url.protocol === "http:"))) {
    throw new Error("Email site URL is invalid.");
  }
  return processEmailDeliveries(
    createNotificationRepository(url.origin),
    createResendEmailProvider(apiKey),
    limit
  );
}
