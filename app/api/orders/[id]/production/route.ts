import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireAuthenticatedOperator } from "@/lib/database/auth-guard";
import { markReadyForProduction } from "@/lib/database/order-service";
import { getSupabaseAdmin } from "@/lib/database/supabase-admin";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const operator = await requireAuthenticatedOperator();
    const { id } = await context.params;
    const result = await markReadyForProduction(
      getSupabaseAdmin(),
      id,
      operator.actorLabel
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
