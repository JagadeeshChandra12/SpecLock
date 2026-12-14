import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { LoginPanel } from "@/components/LoginPanel";
import { OrderDetailClient } from "@/components/OrderDetailClient";
import { createSupabaseServerClient } from "@/lib/database/supabase-server";
import { getSupabaseAdmin } from "@/lib/database/supabase-admin";
import { getOrderDetail } from "@/lib/database/order-service";
import { SpecLockError } from "@/lib/workflow/errors";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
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
        </main>
      </div>
    );
  }

  let detail = null;
  let errorMessage: string | null = null;

  try {
    detail = await getOrderDetail(getSupabaseAdmin(), id);
  } catch (err) {
    errorMessage =
      err instanceof SpecLockError || err instanceof Error
        ? err.message
        : "Unable to load work order.";
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <TopNav operatorEmail={user.email ?? user.id} />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {detail ? (
          <OrderDetailClient initialDetail={detail} />
        ) : (
          <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
            <h1 className="text-base font-semibold text-slate-900">
              Work Order Unavailable
            </h1>
            <p className="mt-2 text-xs text-slate-600">{errorMessage}</p>
            <Link
              href="/"
              className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Return to Work Orders
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
