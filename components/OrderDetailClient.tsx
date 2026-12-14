"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  Factory,
  History,
  KeyRound,
  Link2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type {
  ManufacturingSpec,
  OrderDetailBundle,
  OrderRevisionRecord,
} from "@/lib/database/types";
import { computeSpecDiff } from "@/lib/revisions/diff";
import { extractSpecFromOrder } from "@/lib/validation/spec";
import { OrderStatusBadge, RevisionStatusBadge } from "./StatusBadge";
import { SpecDiffTable } from "./SpecDiffTable";

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatActionLabel(action: string): string {
  const labels: Record<string, string> = {
    order_created: "Work Order Created",
    draft_updated: "Draft Updated",
    revision_proposed: "Revision Proposed",
    approval_link_generated: "Customer Approval Link Generated",
    approval_link_regenerated: "Customer Approval Link Regenerated",
    approval_link_revoked: "Customer Approval Link Revoked",
    revision_approved: "Revision Approved by Customer",
    changes_requested: "Changes Requested by Customer",
    marked_ready_for_production: "Released to Production",
  };
  return labels[action] ?? action;
}

function specToFormState(spec: ManufacturingSpec) {
  return {
    title: spec.title,
    customer_name: spec.customer_name,
    width_mm: spec.width_mm !== null ? String(spec.width_mm) : "",
    height_mm: spec.height_mm !== null ? String(spec.height_mm) : "",
    depth_mm: spec.depth_mm !== null ? String(spec.depth_mm) : "",
    material: spec.material,
    color: spec.color,
    finish: spec.finish,
    quantity: String(spec.quantity),
    notes: spec.notes,
  };
}

export function OrderDetailClient({
  initialDetail,
}: {
  initialDetail: OrderDetailBundle;
}) {
  const [detail, setDetail] = useState<OrderDetailBundle>(initialDetail);
  const { order, revisions, audit_logs, latest_pending_revision, production_readiness } =
    detail;

  const appliedSpec = useMemo(() => extractSpecFromOrder(order), [order]);

  const initialFormSpec = latest_pending_revision
    ? latest_pending_revision.spec_snapshot_json
    : appliedSpec;

  const [form, setForm] = useState(() => specToFormState(initialFormSpec));
  const [changeSummary, setChangeSummary] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [selectedRevisionNumber, setSelectedRevisionNumber] = useState<number>(
    () => latest_pending_revision?.revision_number ?? order.active_revision_number
  );

  const [generatedApprovalUrl, setGeneratedApprovalUrl] = useState<string | null>(
    null
  );
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkFeedback, setLinkFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [productionLoading, setProductionLoading] = useState(false);
  const [productionFeedback, setProductionFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [refreshing, setRefreshing] = useState(false);

  async function reloadOrderDetail(selectLatestPending = false) {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/orders/${order.id}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to reload order.");
      }
      const next = data as OrderDetailBundle;
      setDetail(next);
      const nextApplied = extractSpecFromOrder(next.order);
      const formSource = next.latest_pending_revision
        ? next.latest_pending_revision.spec_snapshot_json
        : nextApplied;
      setForm(specToFormState(formSource));
      if (selectLatestPending) {
        setSelectedRevisionNumber(
          next.latest_pending_revision?.revision_number ??
            next.order.active_revision_number
        );
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSaveSpec(e: React.FormEvent) {
    e.preventDefault();
    setSaveFeedback(null);

    const parseOptDim = (raw: string, label: string): number | null => {
      const t = raw.trim();
      if (!t) return null;
      const n = Number(t);
      if (!Number.isFinite(n) || n <= 0) {
        throw new Error(`${label} must be a positive finite number.`);
      }
      return n;
    };

    try {
      const qtyNum = Number(form.quantity);
      if (!Number.isInteger(qtyNum) || qtyNum < 1) {
        throw new Error("Quantity must be a positive whole integer.");
      }

      const specPayload: ManufacturingSpec = {
        title: form.title.trim(),
        customer_name: form.customer_name.trim(),
        width_mm: parseOptDim(form.width_mm, "Width (mm)"),
        height_mm: parseOptDim(form.height_mm, "Height (mm)"),
        depth_mm: parseOptDim(form.depth_mm, "Depth (mm)"),
        material: form.material.trim(),
        color: form.color.trim(),
        finish: form.finish.trim(),
        quantity: qtyNum,
        notes: form.notes.trim(),
      };

      setSaving(true);
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spec: specPayload,
          change_summary: changeSummary.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save specification changes.");
      }

      setChangeSummary("");
      await reloadOrderDetail(true);
      const savedRev = data.revision as OrderRevisionRecord;
      setSaveFeedback({
        type: "success",
        message:
          savedRev.status === "Draft"
            ? `Saved Draft Revision ${savedRev.revision_number}.`
            : `Created Pending Proposal Revision ${savedRev.revision_number}. Active specification remains unchanged until customer approval.`,
      });
    } catch (err) {
      setSaveFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to save specification.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleGenerateOrRegenerateLink(action: "create" | "regenerate") {
    setLinkFeedback(null);
    setCopiedUrl(false);
    setLinkLoading(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/approval-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to issue approval link.");
      }
      setGeneratedApprovalUrl(data.approval_url);
      await reloadOrderDetail(false);
      setLinkFeedback({
        type: "success",
        message:
          action === "regenerate"
            ? `Regenerated approval link for Revision ${data.revision_number}. All prior links are now revoked.`
            : `Issued scoped approval link for Revision ${data.revision_number}.`,
      });
    } catch (err) {
      setLinkFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to manage approval link.",
      });
    } finally {
      setLinkLoading(false);
    }
  }

  async function handleRevokeLink() {
    setLinkFeedback(null);
    setCopiedUrl(false);
    setLinkLoading(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/approval-link`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to revoke approval link.");
      }
      setGeneratedApprovalUrl(null);
      await reloadOrderDetail(false);
      setLinkFeedback({
        type: "success",
        message: "Customer approval link revoked. Existing URLs no longer work.",
      });
    } catch (err) {
      setLinkFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to revoke approval link.",
      });
    } finally {
      setLinkLoading(false);
    }
  }

  async function handleMarkReadyForProduction() {
    setProductionFeedback(null);
    setProductionLoading(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/production`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error || "Server rejected production release request."
        );
      }
      await reloadOrderDetail(false);
      setProductionFeedback({
        type: "success",
        message: `Order ${order.order_code} is now locked and Ready for Production (Rev ${data.order.approved_revision_number}).`,
      });
    } catch (err) {
      setProductionFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Production transition rejected.",
      });
    } finally {
      setProductionLoading(false);
    }
  }

  const selectedRevision = useMemo(
    () =>
      revisions.find((r) => r.revision_number === selectedRevisionNumber) ??
      latest_pending_revision ??
      revisions[0] ??
      null,
    [revisions, selectedRevisionNumber, latest_pending_revision]
  );

  const liveComparison = useMemo(() => {
    if (!selectedRevision) return null;
    if (selectedRevision.revision_number === order.active_revision_number) {
      return {
        diff: selectedRevision.diff_json,
        beforeHeading:
          selectedRevision.revision_number === 1
            ? "Initial Baseline"
            : "Previous Spec",
        afterHeading: `Active Revision ${selectedRevision.revision_number}`,
      };
    }
    return {
      diff: computeSpecDiff(appliedSpec, selectedRevision.spec_snapshot_json),
      beforeHeading: `Applied Spec (Rev ${order.active_revision_number})`,
      afterHeading: `Rev ${selectedRevision.revision_number} (${selectedRevision.status})`,
    };
  }, [selectedRevision, appliedSpec, order.active_revision_number]);

  const hasActiveLinkForPending = Boolean(
    latest_pending_revision &&
      order.has_approval_link &&
      order.approval_token_revision === latest_pending_revision.revision_number
  );

  return (
    <div className="space-y-6">
      {/* Breadcrumb + Top Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            href="/"
            className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Work Orders
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">
              {order.order_code}
            </span>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              {order.title}
            </h1>
            <OrderStatusBadge status={order.status} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>
              Customer:{" "}
              <strong className="font-medium text-slate-800">
                {order.customer_name}
              </strong>
            </span>
            <span className="font-mono tabular-nums">
              Active Spec: r{order.active_revision_number}
            </span>
            <span className="font-mono tabular-nums">
              Approved Spec:{" "}
              {order.approved_revision_number !== null
                ? `r${order.approved_revision_number}`
                : "None"}
            </span>
            {latest_pending_revision && (
              <span className="font-mono font-medium tabular-nums text-amber-700">
                Pending Proposal: r{latest_pending_revision.revision_number}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void reloadOrderDetail(false)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          Sync Latest
        </button>
      </div>

      {/* Production Gating Panel */}
      <section
        aria-labelledby="production-gate-heading"
        className={`rounded-lg border p-4 ${
          order.status === "Ready for Production"
            ? "border-indigo-200 bg-indigo-50/70"
            : production_readiness.permitted
            ? "border-emerald-200 bg-emerald-50/70"
            : "border-amber-200 bg-amber-50/60"
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {order.status === "Ready for Production" ? (
                <Factory className="h-4 w-4 text-indigo-700" />
              ) : production_readiness.permitted ? (
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-amber-700" />
              )}
              <h2
                id="production-gate-heading"
                className="text-xs font-semibold uppercase tracking-wider text-slate-900"
              >
                Production Gate Status
              </h2>
            </div>

            {order.status === "Ready for Production" ? (
              <p className="text-xs text-indigo-900">
                Order is locked and released for production on Approved Revision{" "}
                <span className="font-mono font-semibold">
                  r{order.approved_revision_number}
                </span>
                . Any future change will automatically require a new approval
                cycle.
              </p>
            ) : production_readiness.permitted ? (
              <p className="text-xs text-emerald-900">
                All release invariants satisfied: status is Approved, active
                Revision r{order.active_revision_number} matches approved
                Revision r{order.approved_revision_number}, and no pending
                proposals exist.
              </p>
            ) : (
              <ul className="space-y-0.5 text-xs text-amber-900">
                {production_readiness.reasons.map((reason) => (
                  <li key={reason} className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {order.status !== "Ready for Production" && (
            <button
              type="button"
              onClick={handleMarkReadyForProduction}
              disabled={productionLoading}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium shadow-2xs transition disabled:opacity-50 ${
                production_readiness.permitted
                  ? "bg-indigo-600 text-white hover:bg-indigo-700"
                  : "border border-amber-300 bg-white text-amber-900 hover:bg-amber-50"
              }`}
            >
              <Factory className="h-3.5 w-3.5" />
              {productionLoading
                ? "Verifying gate..."
                : "Mark Ready for Production"}
            </button>
          )}
        </div>

        {productionFeedback && (
          <div
            role="alert"
            className={`mt-3 rounded-md border px-3 py-2 text-xs ${
              productionFeedback.type === "success"
                ? "border-emerald-300 bg-white text-emerald-900"
                : "border-rose-300 bg-white text-rose-800"
            }`}
          >
            {productionFeedback.message}
          </div>
        )}
      </section>

      {/* Main 12-col Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 7 columns: Spec Editor + Live Diff */}
        <div className="space-y-6 lg:col-span-7">
          {/* Specification Form */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-4 flex flex-col gap-2 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Specification Control
                </h2>
                <p className="text-[11px] text-slate-500">
                  {order.status === "Draft"
                    ? "Order is in Draft: saving creates a new Draft snapshot and updates the applied spec."
                    : "Order is beyond Draft: saving creates an unapproved Pending Proposal without altering the currently applied specification."}
                </p>
              </div>
              {latest_pending_revision && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setForm(specToFormState(appliedSpec))}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Load Applied (r{order.active_revision_number})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setForm(
                        specToFormState(
                          latest_pending_revision.spec_snapshot_json
                        )
                      )
                    }
                    className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                  >
                    Load Pending (r{latest_pending_revision.revision_number})
                  </button>
                </div>
              )}
            </div>

            {latest_pending_revision && (
              <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <strong>Currently Applied Spec:</strong> Revision{" "}
                <span className="font-mono">
                  r{order.active_revision_number}
                </span>{" "}
                ({order.width_mm ?? "—"} × {order.height_mm ?? "—"} ×{" "}
                {order.depth_mm ?? "—"} mm, {order.material}, qty{" "}
                {order.quantity}). Editing below and saving will create a new
                Pending Proposal superseding{" "}
                <span className="font-mono">
                  r{latest_pending_revision.revision_number}
                </span>
                .
              </div>
            )}

            <form onSubmit={handleSaveSpec} className="space-y-4">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="spec-title"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Part / Work Order Title
                  </label>
                  <input
                    id="spec-title"
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, title: e.target.value }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="spec-customer"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Customer Name
                  </label>
                  <input
                    id="spec-customer"
                    type="text"
                    required
                    value={form.customer_name}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, customer_name: e.target.value }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="spec-quantity"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Quantity (pcs)
                  </label>
                  <input
                    id="spec-quantity"
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={form.quantity}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, quantity: e.target.value }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                  <div>
                    <label
                      htmlFor="spec-width"
                      className="mb-1 block text-xs font-medium text-slate-700"
                    >
                      Width (mm)
                    </label>
                    <input
                      id="spec-width"
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={form.width_mm}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, width_mm: e.target.value }))
                      }
                      className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="spec-height"
                      className="mb-1 block text-xs font-medium text-slate-700"
                    >
                      Height (mm)
                    </label>
                    <input
                      id="spec-height"
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={form.height_mm}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, height_mm: e.target.value }))
                      }
                      className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="spec-depth"
                      className="mb-1 block text-xs font-medium text-slate-700"
                    >
                      Depth (mm)
                    </label>
                    <input
                      id="spec-depth"
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={form.depth_mm}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, depth_mm: e.target.value }))
                      }
                      className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="spec-material"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Material
                  </label>
                  <input
                    id="spec-material"
                    type="text"
                    required
                    value={form.material}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, material: e.target.value }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="spec-color"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Color
                  </label>
                  <input
                    id="spec-color"
                    type="text"
                    value={form.color}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, color: e.target.value }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="spec-finish"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Surface Finish
                  </label>
                  <input
                    id="spec-finish"
                    type="text"
                    value={form.finish}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, finish: e.target.value }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="spec-notes"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Manufacturing Notes
                  </label>
                  <textarea
                    id="spec-notes"
                    rows={3}
                    value={form.notes}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, notes: e.target.value }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="spec-summary"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Revision Change Summary (Optional)
                  </label>
                  <input
                    id="spec-summary"
                    type="text"
                    placeholder="Reason for specification update..."
                    value={changeSummary}
                    onChange={(e) => setChangeSummary(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
              </div>

              {saveFeedback && (
                <div
                  role="alert"
                  className={`rounded-md border px-3 py-2 text-xs ${
                    saveFeedback.type === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {saveFeedback.message}
                </div>
              )}

              <div className="flex items-center justify-end border-t border-slate-100 pt-3">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving
                    ? "Saving snapshot..."
                    : order.status === "Draft"
                    ? "Save New Draft Revision"
                    : "Save as Pending Proposal"}
                </button>
              </div>
            </form>
          </section>

          {/* Before / After Diff Viewer */}
          <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Revision Before / After Comparison
                </h2>
                <p className="text-[11px] text-slate-500">
                  Deterministic comparison between currently applied
                  specification and selected revision snapshot.
                </p>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span>Inspect:</span>
                <select
                  value={selectedRevisionNumber}
                  onChange={(e) =>
                    setSelectedRevisionNumber(Number(e.target.value))
                  }
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {revisions.map((r) => (
                    <option key={r.id} value={r.revision_number}>
                      r{r.revision_number} — {r.status}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {liveComparison && (
              <SpecDiffTable
                diff={liveComparison.diff}
                beforeHeading={liveComparison.beforeHeading}
                afterHeading={liveComparison.afterHeading}
              />
            )}
          </section>
        </div>

        {/* Right 5 columns: Customer Approval Link + Revision History + Audit Trail */}
        <div className="space-y-6 lg:col-span-5">
          {/* Customer Approval Link Card */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2">
              <Link2 className="h-4 w-4 text-slate-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Customer Approval Link
              </h2>
            </div>

            <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
              Shareable links carry a cryptographically random token. Only its
              SHA-256 hash is stored in PostgreSQL; regenerating immediately
              revokes all older links and restricts approval to the latest
              pending revision.
            </p>

            {!latest_pending_revision ? (
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-600">
                {order.status === "Draft"
                  ? "Approval links are available once a revision proposal is submitted (e.g., via Claude MCP `propose_revision`)."
                  : "No pending revision proposal currently awaits approval."}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                  Target Proposal:{" "}
                  <strong className="font-mono">
                    Revision {latest_pending_revision.revision_number}
                  </strong>{" "}
                  — {latest_pending_revision.change_summary}
                </div>

                {hasActiveLinkForPending ? (
                  <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                    <KeyRound className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span>
                      Active token issued for{" "}
                      <strong className="font-mono">
                        r{order.approval_token_revision}
                      </strong>
                      {order.approval_token_created_at
                        ? ` (${formatTimestamp(order.approval_token_created_at)})`
                        : ""}
                      .
                    </span>
                  </div>
                ) : (
                  <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    No active approval link for Revision{" "}
                    {latest_pending_revision.revision_number}.
                  </div>
                )}

                {generatedApprovalUrl && (
                  <div className="space-y-2 rounded-md border border-slate-300 bg-slate-50 p-3">
                    <div className="text-[11px] font-medium text-slate-700">
                      Scoped Customer Approval URL (copy now — raw token is not
                      retrievable later):
                    </div>
                    <div className="break-all rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800">
                      {generatedApprovalUrl}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            generatedApprovalUrl
                          );
                          setCopiedUrl(true);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedUrl ? "Copied!" : "Copy URL"}
                      </button>
                      <a
                        href={generatedApprovalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                      >
                        Open Approval Page
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {!hasActiveLinkForPending ? (
                    <button
                      type="button"
                      disabled={linkLoading}
                      onClick={() => handleGenerateOrRegenerateLink("create")}
                      className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {linkLoading ? "Generating..." : "Generate Approval Link"}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={linkLoading}
                        onClick={() =>
                          handleGenerateOrRegenerateLink("regenerate")
                        }
                        className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Regenerate Link
                      </button>
                      <button
                        type="button"
                        disabled={linkLoading}
                        onClick={handleRevokeLink}
                        className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Revoke Link
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {linkFeedback && (
              <div
                role="alert"
                className={`mt-3 rounded-md border px-3 py-2 text-xs ${
                  linkFeedback.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                }`}
              >
                {linkFeedback.message}
              </div>
            )}
          </section>

          {/* Immutable Revision History */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2">
              <History className="h-4 w-4 text-slate-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Immutable Revision History
              </h2>
            </div>

            <div className="space-y-2.5">
              {revisions.map((rev) => {
                const isSelected =
                  rev.revision_number === selectedRevision?.revision_number;
                return (
                  <button
                    key={rev.id}
                    type="button"
                    onClick={() => setSelectedRevisionNumber(rev.revision_number)}
                    className={`w-full rounded-md border p-3 text-left transition ${
                      isSelected
                        ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900/10"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          Revision {rev.revision_number}
                        </span>
                        <RevisionStatusBadge status={rev.status} />
                      </div>
                      <span className="text-[11px] tabular-nums text-slate-400">
                        {formatTimestamp(rev.created_at)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-700">
                      {rev.change_summary}
                    </p>
                    <div className="mt-1 text-[11px] text-slate-500">
                      Proposed by:{" "}
                      <span className="font-medium">{rev.proposed_by}</span>
                    </div>
                    {rev.reviewed_by && (
                      <div className="mt-1.5 rounded bg-slate-100 px-2 py-1 text-[11px] text-slate-700">
                        <span className="font-medium">{rev.reviewed_by}</span>
                        {rev.review_note ? `: "${rev.review_note}"` : ""}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Audit Timeline */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-slate-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Audit Timeline
              </h2>
            </div>

            <ol className="relative space-y-3 border-l border-slate-200 pl-4">
              {audit_logs.map((entry) => (
                <li key={entry.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-slate-400" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {formatActionLabel(entry.action)}
                    </span>
                    <span className="text-[10px] tabular-nums text-slate-400">
                      {formatTimestamp(entry.created_at)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Actor: <span className="font-medium">{entry.actor}</span>
                  </div>
                  {entry.details_json &&
                    Object.keys(entry.details_json).length > 0 && (
                      <div className="mt-1 rounded bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-600">
                        {Object.entries(entry.details_json)
                          .filter(([, val]) => val !== null && val !== undefined)
                          .map(([k, val]) => `${k}: ${JSON.stringify(val)}`)
                          .join(" · ")}
                      </div>
                    )}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
