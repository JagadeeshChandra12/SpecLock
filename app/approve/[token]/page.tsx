import { CustomerApproveClient } from "@/components/CustomerApproveClient";
import {
  getCustomerApprovalViewByToken,
  type CustomerApprovalView,
} from "@/lib/database/order-service";
import { getSupabaseAdmin } from "@/lib/database/supabase-admin";

export const dynamic = "force-dynamic";

export default async function CustomerApprovePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  let view: CustomerApprovalView = { state: "invalid_or_revoked" };

  try {
    view = await getCustomerApprovalViewByToken(getSupabaseAdmin(), token);
  } catch {
    view = { state: "invalid_or_revoked" };
  }

  return <CustomerApproveClient token={token} initialView={view} />;
}
