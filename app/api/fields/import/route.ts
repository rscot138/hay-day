import { createSavedField, getAuthenticatedUserId } from "@/app/lib/server/fields";
import { parseFieldSettings } from "@/app/lib/field-management";
import { fieldErrorResponse, privateJson } from "@/app/api/fields/response";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Send valid JSON field settings." }, 400);
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return privateJson({ error: "Send valid field settings and a migration key." }, 400);
  }
  const payload = body as Record<string, unknown>;
  const field = parseFieldSettings(payload.field);
  if (!field || typeof payload.migrationKey !== "string" || !uuidPattern.test(payload.migrationKey)) {
    return privateJson({ error: "Send valid field settings and a migration key." }, 400);
  }

  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return privateJson({ error: "Sign in to import this field." }, 401);
    const saved = await createSavedField(userId, field, payload.migrationKey);
    return privateJson(
      { field: saved.field, guestSettingsPersisted: saved.guestSettingsPersisted },
      200
    );
  } catch (error) {
    return fieldErrorResponse(error, "Unable to import this field.");
  }
}
