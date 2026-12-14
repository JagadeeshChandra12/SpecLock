"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Plus,
  RefreshCw,
  Search,
  Terminal,
} from "lucide-react";
import type { OrderRecord, OrderStatus } from "@/lib/database/types";
import { OrderStatusBadge } from "./StatusBadge";
import { NewOrderModal } from "./NewOrderModal";

const STATUS_FILTERS: Array<"All" | OrderStatus> = [
  "All",
  "Draft",
  "Awaiting Approval",
  "Approved",
  "Ready for Production",
];

function formatDimensions(order: OrderRecord): string {
  const dims = [
    order.width_mm !== null ? `${order.width_mm}` : "—",
    order.height_mm !== null ? `${order.height_mm}` : "—",
    order.depth_mm !== null ? `${order.depth_mm}` : "—",
  ];
  return `${dims.join(" × ")} mm`;
}

function formatDateShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function DashboardClient({
  initialOrders,
}: {
  initialOrders: OrderRecord[];
}) {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderRecord[]>(initialOrders);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"All" | OrderStatus>("All");
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  async function refreshOrders() {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/orders", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to refresh work orders.");
      }
      setOrders(data.orders as OrderRecord[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load orders.");
    } finally {
      setRefreshing(false);
    }
  }

  const counts = useMemo(() => {
    return {
      total: orders.length,
      draft: orders.filter((o) => o.status === "Draft").length,
      awaiting: orders.filter((o) => o.status === "Awaiting Approval").length,
      approved: orders.filter((o) => o.status === "Approved").length,
      production: orders.filter((o) => o.status === "Ready for Production")
        .length,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== "All" && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.order_code.toLowerCase().includes(q) ||
        o.title.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.material.toLowerCase().includes(q)
      );
    });
  }, [orders, search, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Manufacturing Work Orders
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Deterministic revision tracking, customer approval gating, and live
            Claude MCP synchronization.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/mcp-setup"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
          >
            <Terminal className="h-3.5 w-3.5 text-slate-500" />
            Connect Claude MCP
          </Link>
          <button
            type="button"
            onClick={refreshOrders}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-slate-500 ${
                refreshing ? "animate-spin" : ""
              }`}
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-2xs transition hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            New Work Order
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Total Orders
          </div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
            {counts.total}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {counts.draft} in Draft
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-amber-700">
            Awaiting Approval
          </div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-amber-900">
            {counts.awaiting}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Pending customer sign-off
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-700">
            Approved
          </div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-emerald-900">
            {counts.approved}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Eligible for production release
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-indigo-700">
            Ready for Production
          </div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-indigo-900">
            {counts.production}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Locked &amp; released to floor
          </div>
        </div>
      </div>

      {/* Search + Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search work orders"
            placeholder="Search order code, part, customer, material..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((status) => {
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                }`}
              >
                {status}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          {error}
        </div>
      )}

      {/* Orders Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Order
                </th>
                <th scope="col" className="px-4 py-3">
                  Part Specification
                </th>
                <th scope="col" className="px-4 py-3">
                  Customer
                </th>
                <th scope="col" className="px-4 py-3">
                  Dimensions (W × H × D)
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Qty
                </th>
                <th scope="col" className="px-4 py-3">
                  Revisions
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Updated
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-12 text-center text-xs text-slate-500"
                  >
                    {orders.length === 0
                      ? "No work orders found. Create one in the UI or via Claude MCP."
                      : "No work orders match the current search or status filter."}
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => (
                  <tr
                    key={order.id}
                    className="group transition hover:bg-slate-50/90"
                  >
                    <td className="whitespace-nowrap px-4 py-3">
                      <Link
                        href={`/orders/${order.id}`}
                        className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-slate-900 hover:underline"
                      >
                        {order.order_code}
                        <ArrowUpRight className="h-3 w-3 text-slate-400 transition group-hover:text-slate-900" />
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/orders/${order.id}`}
                        className="font-medium text-slate-900 hover:underline"
                      >
                        {order.title}
                      </Link>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {order.material}
                        {order.color ? ` · ${order.color}` : ""}
                        {order.finish ? ` · ${order.finish}` : ""}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {order.customer_name}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] tabular-nums text-slate-600">
                      {formatDimensions(order)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                      {order.quantity}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] tabular-nums text-slate-600">
                      <span>Active: r{order.active_revision_number}</span>
                      <span className="mx-1 text-slate-300">|</span>
                      <span>
                        Approved:{" "}
                        {order.approved_revision_number !== null
                          ? `r${order.approved_revision_number}`
                          : "—"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <OrderStatusBadge status={order.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-[11px] tabular-nums text-slate-500">
                      {formatDateShort(order.updated_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <NewOrderModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={(created) => {
          setOrders((prev) => [created, ...prev]);
          router.push(`/orders/${created.id}`);
        }}
      />
    </div>
  );
}
