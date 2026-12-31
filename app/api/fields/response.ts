import { NextResponse } from "next/server";
import { FieldServiceError } from "@/app/lib/server/fields";

export function fieldErrorResponse(error: unknown, fallback: string) {
  if (error instanceof FieldServiceError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  return NextResponse.json(
    { error: fallback },
    { status: 500, headers: { "Cache-Control": "private, no-store" } }
  );
}

export function privateJson(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" }
  });
}
