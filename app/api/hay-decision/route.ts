import { NextResponse } from "next/server";
import {
  HayForecastServiceError,
  runHayForecast
} from "@/app/lib/server/hay-forecast";
import { FieldSettings } from "@/app/types/hay";

export const runtime = "edge";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      latitude?: number;
      longitude?: number;
      field?: FieldSettings;
    };
    const latitude = Number(body.latitude ?? body.field?.latitude);
    const longitude = Number(body.longitude ?? body.field?.longitude);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return NextResponse.json(
        { error: "A field latitude and longitude are required." },
        { status: 400 }
      );
    }

    const field: FieldSettings = {
      name: body.field?.name || "",
      cropType: body.field?.cropType || "mixed",
      swathDensity: body.field?.swathDensity || "medium",
      conditioning: body.field?.conditioning || "roller",
      harvestMethod: body.field?.harvestMethod || "dry_hay",
      lastCutTiming: body.field?.lastCutTiming || "unknown",
      latitude,
      longitude
    };

    const result = await runHayForecast({ latitude, longitude, field });
    const { weather, decision } = result;

    return NextResponse.json(
      { weather, decision },
      {
        headers: {
          "Cache-Control": "s-maxage=900, stale-while-revalidate=900"
        }
      }
    );
  } catch (error) {
    if (
      error instanceof HayForecastServiceError &&
      error.code === "INVALID_COORDINATES"
    ) {
      return NextResponse.json(
        { error: error.message, detail: error.message },
        { status: 400 }
      );
    }
    const detail =
      error instanceof HayForecastServiceError &&
      error.cause instanceof Error
        ? error.cause.message
        : error instanceof Error
          ? error.message
          : "Unknown error";
    return NextResponse.json(
      {
        error: "Unable to calculate a hay decision right now.",
        detail
      },
      { status: 500 }
    );
  }
}
