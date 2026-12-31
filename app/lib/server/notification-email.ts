import type { HayAlertType } from "./alert-types";

export type EmailPayload = {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
};

type EmailInput = {
  alertType: HayAlertType;
  fieldId: string;
  fieldName: string;
  latitude: number;
  longitude: number;
  conditions: unknown;
  recipient: string;
  siteOrigin: string;
};

const disclaimer = "Weather forecasts can change. Use Hay Days as a decision-support tool and review current conditions before making haymaking decisions.";

export function renderAlertEmail(input: EmailInput): EmailPayload {
  const conditions = object(input.conditions);
  const opportunity = object(conditions.opportunity);
  const detail = object(conditions.detail);
  const before = object(detail.before);
  const after = object(detail.after);
  const timezone = typeof conditions.timezone === "string" ? conditions.timezone : "UTC";
  const start = timestamp(opportunity.windowStart, timezone);
  const end = timestamp(opportunity.windowEnd, timezone);
  const developing = input.alertType === "favorable_window_developing";
  const heading = developing ? "Favorable conditions are developing" : "A favorable window is deteriorating";
  const explanation = developing
    ? `A favorable haymaking opportunity is developing. Forecast rain probability is ${percentage(opportunity.rainProbability)} and confidence is ${confidence(opportunity.confidence)}.`
    : deterioration(detail.reason, before, after);
  const location = `${input.latitude.toFixed(4)}, ${input.longitude.toFixed(4)}`;
  const timing = `Forecast window: ${start} to ${end} (${timezone}).`;
  const url = new URL("/decision", input.siteOrigin);
  url.searchParams.set("field", input.fieldId);
  const link = url.toString();
  const text = `${heading}\n\nField: ${input.fieldName}\nLocation: ${location}\n${timing}\n\n${explanation}\n\nReview your field: ${link}\n\n${disclaimer}`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f6f7f3;font-family:Arial,sans-serif;color:#222"><main style="max-width:560px;margin:auto;padding:24px;background:#fff;border-radius:12px"><h1 style="font-size:22px;line-height:1.3">${escapeHtml(heading)}</h1><p><strong>Field:</strong> ${escapeHtml(input.fieldName)}<br><strong>Location:</strong> ${escapeHtml(location)}</p><p>${escapeHtml(timing)}</p><p>${escapeHtml(explanation)}</p><p><a href="${escapeHtml(link)}" style="display:inline-block;background:#315d3b;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none">Review your field</a></p><p style="font-size:13px;color:#555;line-height:1.5">${escapeHtml(disclaimer)}</p></main></body></html>`;
  return { from: "Hay Days <alerts@haydays.app>", to: [input.recipient], subject: `${heading}: ${input.fieldName}`, html, text };
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function timestamp(value: unknown, timezone: string): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new Error("INVALID_ALERT_TIMING");
  }
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, dateStyle: "medium", timeStyle: "short"
  }).format(new Date(value));
}

function percentage(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error("INVALID_ALERT_CONDITIONS");
  }
  return `${Math.round(value)}%`;
}

function confidence(value: unknown): string {
  if (value !== "high" && value !== "medium") throw new Error("INVALID_ALERT_CONDITIONS");
  return value;
}

function deterioration(reason: unknown, before: Record<string, unknown>, after: Record<string, unknown>) {
  if (reason === "no_qualified_window") return "The forecast no longer shows a qualified favorable window.";
  if (reason === "opportunity_shifted") return "The previously favorable opportunity has shifted to a different time.";
  if (typeof before.score !== "number" || typeof after.score !== "number" ||
      typeof before.rainProbability !== "number" || typeof after.rainProbability !== "number" ||
      !Number.isFinite(before.score) || !Number.isFinite(after.score)) {
    throw new Error("INVALID_ALERT_CONDITIONS");
  }
  return `Forecast score changed from ${Math.round(before.score)} to ${Math.round(after.score)}, and rain probability changed from ${percentage(before.rainProbability)} to ${percentage(after.rainProbability)}.`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character] ?? character);
}
