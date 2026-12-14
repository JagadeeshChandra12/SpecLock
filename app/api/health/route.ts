import { NextResponse } from "next/server";

export async function GET() {
  const supabaseConfigured = Boolean(
    (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  return NextResponse.json({
    ok: true,
    service: "speclock-web",
    supabase_configured: supabaseConfigured,
    mcp_public_url: process.env.NEXT_PUBLIC_MCP_PUBLIC_URL || null,
  });
}
