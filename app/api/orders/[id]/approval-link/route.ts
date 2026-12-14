import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireAuthenticatedOperator } from "@/lib/database/auth-guard";
import {
  createOrRegenerateApprovalLink,
  revokeApprovalLink,
} from "@/lib/database/order-service";
import { getSupabaseAdmin } from "@/lib/database/supabase-admin";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const operator = await requireAuthenticatedOperator();
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const action =
      body && typeof body === "object" && (body as { action?: string }).action === "regenerate"
        ? "regenerate"
        : "create";

    const result = await createOrRegenerateApprovalLink(
      getSupabaseAdmin(),
      id,
      operator.actorLabel,
      action
    );

    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
      request.nextUrl.origin;

    return NextResponse.json({
      approval_url: `${origin}/approve/${result.token}`,
      revision_number: result.revision_number,
      order: result.order,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const operator = await requireAuthenticatedOperator();
    const { id } = await context.params;
    const result = await revokeApprovalLink(
      getSupabaseAdmin(),
      id,
      operator.actorLabel
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
