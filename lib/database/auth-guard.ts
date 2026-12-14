import "server-only";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "./supabase-server";
import { SpecLockError } from "../workflow/errors";

export async function requireAuthenticatedOperator(): Promise<{
  userId: string;
  email: string;
  actorLabel: string;
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new SpecLockError(
      "CONFIG_ERROR",
      "Supabase Auth is not configured (missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY).",
      500
    );
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new SpecLockError(
      "UNAUTHORIZED",
      "Authentication required. Please sign in to continue.",
      401
    );
  }

  const email = user.email ?? user.id;
  return {
    userId: user.id,
    email,
    actorLabel: `operator (${email})`,
  };
}

export function handleApiError(err: unknown) {
  if (err instanceof SpecLockError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.httpStatus }
    );
  }

  const message = err instanceof Error ? err.message : "Unexpected server error";
  return NextResponse.json(
    { error: message, code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
