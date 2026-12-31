import { NextResponse } from "next/server";
import {
  getAuthenticatedUserId,
  getSavedField,
  saveFieldTimezone
} from "@/app/lib/server/fields";
import { FieldServiceError } from "@/app/lib/server/fields";
import { runHayForecast, HayForecastServiceError } from "@/app/lib/server/hay-forecast";
import { privateJson } from "@/app/api/fields/response";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return privateJson({ error: "Field not found." }, 404);

  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return privateJson({ error: "Sign in to load this forecast." }, 401);
    const field = await getSavedField(userId, id);
    if (
      field.latitude === undefined ||
      field.longitude === undefined ||
      !Number.isFinite(field.latitude) ||
      !Number.isFinite(field.longitude)
    ) {
      return privateJson({ error: "Add location coordinates to this field first." }, 422);
    }

    const forecast = await runHayForecast({
      latitude: field.latitude,
      longitude: field.longitude,
      field: { ...field, timezone: field.timezone ?? undefined }
    });
    await saveFieldTimezone(
      userId,
      field.id,
      forecast.timezone,
      field.latitude,
      field.longitude
    );
    return privateJson({ fieldId: field.id, ...forecast });
  } catch (error) {
    if (error instanceof FieldServiceError) {
      return privateJson({ error: error.message, code: error.code }, error.status);
    }
    if (error instanceof HayForecastServiceError) {
      const status = error.code === "INVALID_COORDINATES" ? 422 : 503;
      return privateJson({ error: error.message, code: error.code }, status);
    }
    return NextResponse.json(
      { error: "Unable to load or save this field forecast." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
