import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireAuthenticatedOperator } from "@/lib/database/auth-guard";
import { getOrderDetail, saveOrderEdit } from "@/lib/database/order-service";
import { getSupabaseAdmin } from "@/lib/database/supabase-admin";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuthenticatedOperator();
    const { id } = await context.params;
    const detail = await getOrderDetail(getSupabaseAdmin(), id);
    return NextResponse.json(detail);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const operator = await requireAuthenticatedOperator();
    const { id } = await context.params;
    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || !("spec" in body)) {
      return NextResponse.json(
        { error: "Request body must contain a `spec` object.", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }

    const result = await saveOrderEdit(
      getSupabaseAdmin(),
      id,
      (body as { spec: Record<string, unknown> }).spec,
      operator.actorLabel,
      typeof (body as { change_summary?: unknown }).change_summary === "string"
        ? (body as { change_summary: string }).change_summary
        : undefined
    );

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
