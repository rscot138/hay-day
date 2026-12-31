import { timingSafeEqual } from "node:crypto";
import { runEmailDeliveries } from "@/app/lib/server/email-delivery-service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.EMAIL_DELIVERY_WORKER_SECRET;
  if (!secret || secret.length < 32) {
    console.error("EMAIL_DELIVERY_WORKER_SECRET must contain at least 32 characters.");
    return Response.json({ error: "Email delivery is not configured." }, { status: 503 });
  }
  const supplied = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const suppliedBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(expected);
  if (suppliedBytes.length !== expectedBytes.length || !timingSafeEqual(suppliedBytes, expectedBytes)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }
  try {
    const result = await runEmailDeliveries();
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Email delivery worker failed", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "Email delivery worker failed." }, { status: 500 });
  }
}
