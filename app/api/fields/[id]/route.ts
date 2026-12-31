import { archiveSavedField, getAuthenticatedUserId, updateSavedField } from "@/app/lib/server/fields";
import { parseFieldSettings } from "@/app/lib/field-management";
import { fieldErrorResponse, privateJson } from "@/app/api/fields/response";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return privateJson({ error: "Field not found." }, 404);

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
    if (!userId) return privateJson({ error: "Sign in to update fields." }, 401);
    return privateJson({ field: await updateSavedField(userId, id, field) });
  } catch (error) {
    return fieldErrorResponse(error, "Unable to update this field.");
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return privateJson({ error: "Field not found." }, 404);

  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return privateJson({ error: "Sign in to archive fields." }, 401);
    await archiveSavedField(userId, id);
    return privateJson({ archived: true });
  } catch (error) {
    return fieldErrorResponse(error, "Unable to archive this field.");
  }
}
