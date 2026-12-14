import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/database/auth-guard";
import {
  decideCustomerApprovalByToken,
  getCustomerApprovalViewByToken,
} from "@/lib/database/order-service";
import { getSupabaseAdmin } from "@/lib/database/supabase-admin";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const view = await getCustomerApprovalViewByToken(getSupabaseAdmin(), token);
    return NextResponse.json(view);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid JSON request body.", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }

    const { decision, revision_number, reviewer_name, review_note } = body as {
      decision?: string;
      revision_number?: unknown;
      reviewer_name?: string;
      review_note?: string;
    };

    if (decision !== "approve" && decision !== "request_changes") {
      return NextResponse.json(
        {
          error: "Decision must be 'approve' or 'request_changes'.",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }

    if (typeof revision_number !== "number" || !Number.isInteger(revision_number)) {
      return NextResponse.json(
        {
          error: "A valid integer revision_number is required.",
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }

    const result = await decideCustomerApprovalByToken(
      getSupabaseAdmin(),
      token,
      decision,
      {
        revision_number,
        reviewer_name,
        review_note,
      }
    );

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
