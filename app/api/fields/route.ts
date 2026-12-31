import {
  createSavedField,
  getAuthenticatedUserId,
  listSavedFields
} from "@/app/lib/server/fields";
import { parseFieldSettings } from "@/app/lib/field-management";
import { fieldErrorResponse, privateJson } from "@/app/api/fields/response";

export async function GET() {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return privateJson({ error: "Sign in to manage saved fields." }, 401);
    return privateJson(await listSavedFields(userId));
  } catch (error) {
    return fieldErrorResponse(error, "Unable to load saved fields.");
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Send valid JSON field settings." }, 400);
  }

  const field =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? parseFieldSettings((body as Record<string, unknown>).field, true)
      : null;
  if (!field) {
    return privateJson({ error: "Enter a field name and valid field settings." }, 400);
  }

  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return privateJson({ error: "Sign in to save fields." }, 401);
    const saved = await createSavedField(userId, field);
    return privateJson({ field: saved.field }, 201);
  } catch (error) {
    return fieldErrorResponse(error, "Unable to save this field.");
  }
}
