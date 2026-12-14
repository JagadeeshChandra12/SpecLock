import type { OrderStatus, RevisionStatus } from "@/lib/database/types";

const ORDER_STATUS_STYLES: Record<OrderStatus, string> = {
  Draft: "bg-slate-100 text-slate-700 ring-slate-300/80",
  "Awaiting Approval": "bg-amber-50 text-amber-800 ring-amber-300/90",
  Approved: "bg-emerald-50 text-emerald-800 ring-emerald-300/90",
  "Ready for Production": "bg-indigo-50 text-indigo-800 ring-indigo-300/90",
};

const ORDER_DOT_STYLES: Record<OrderStatus, string> = {
  Draft: "bg-slate-400",
  "Awaiting Approval": "bg-amber-500",
  Approved: "bg-emerald-500",
  "Ready for Production": "bg-indigo-600",
};

const REVISION_STATUS_STYLES: Record<RevisionStatus, string> = {
  Draft: "bg-slate-100 text-slate-700 ring-slate-300/80",
  Proposed: "bg-amber-50 text-amber-800 ring-amber-300/90",
  Superseded: "bg-slate-100 text-slate-500 ring-slate-200 line-through decoration-slate-400",
  Approved: "bg-emerald-50 text-emerald-800 ring-emerald-300/90",
  Rejected: "bg-rose-50 text-rose-800 ring-rose-300/90",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${ORDER_STATUS_STYLES[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${ORDER_DOT_STYLES[status]}`} />
      {status}
    </span>
  );
}

export function RevisionStatusBadge({ status }: { status: RevisionStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${REVISION_STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
