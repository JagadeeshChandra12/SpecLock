import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireAuthenticatedOperator } from "@/lib/database/auth-guard";
import { createWorkOrder, listOrders } from "@/lib/database/order-service";
import { getSupabaseAdmin } from "@/lib/database/supabase-admin";

export async function GET(request: NextRequest) {
  try {
    await requireAuthenticatedOperator();
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") ?? undefined;
    const status = searchParams.get("status") ?? undefined;

    const orders = await listOrders(getSupabaseAdmin(), { search, status });
    return NextResponse.json({ orders });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const operator = await requireAuthenticatedOperator();
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid JSON request body.", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }

    const result = await createWorkOrder(
      getSupabaseAdmin(),
      body,
      operator.actorLabel
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
