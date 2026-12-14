import Link from "next/link";
import { Terminal } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { LoginPanel } from "@/components/LoginPanel";
import { DashboardClient } from "@/components/DashboardClient";
import { createSupabaseServerClient } from "@/lib/database/supabase-server";
import { getSupabaseAdmin } from "@/lib/database/supabase-admin";
import { listOrders } from "@/lib/database/order-service";
import type { OrderRecord } from "@/lib/database/types";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabaseConfigured = Boolean(
    (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = supabase ? await supabase.auth.getUser() : { data: { user: null } };

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50">
        <TopNav operatorEmail={null} />
        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <LoginPanel supabaseConfigured={supabaseConfigured} />
          <div className="mt-4 text-center">
            <Link
              href="/mcp-setup"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <Terminal className="h-3.5 w-3.5" />
              View Claude Remote MCP Connection Guide
            </Link>
          </div>
        </main>
      </div>
    );
  }

  let initialOrders: OrderRecord[] = [];
  let loadError: string | null = null;

  try {
    initialOrders = await listOrders(getSupabaseAdmin());
  } catch (err) {
    loadError =
      err instanceof Error ? err.message : "Unable to load work orders.";
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <TopNav operatorEmail={user.email ?? user.id} />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {loadError ? (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
          >
            <strong>Database Error:</strong> {loadError}
          </div>
        ) : (
          <DashboardClient initialOrders={initialOrders} />
        )}
      </main>
    </div>
  );
}
