"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  ShieldX,
  XCircle,
} from "lucide-react";
import type { CustomerApprovalView } from "@/lib/database/order-service";
import { OrderStatusBadge } from "./StatusBadge";
import { SpecDiffTable } from "./SpecDiffTable";

export function CustomerApproveClient({
  token,
  initialView,
}: {
  token: string;
  initialView: CustomerApprovalView;
}) {
  const [view, setView] = useState<CustomerApprovalView>(initialView);
  const [reviewerName, setReviewerName] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [decisionSuccess, setDecisionSuccess] = useState<{
    decision: "approve" | "request_changes";
    message: string;
  } | null>(null);

  async function submitDecision(decision: "approve" | "request_changes") {
    if (view.state !== "pending") return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/approve/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          revision_number: view.proposed_revision.revision_number,
          reviewer_name: reviewerName.trim(),
          review_note: reviewNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to record decision.");
      }

      setDecisionSuccess({
        decision,
        message:
          decision === "approve"
            ? `Revision ${view.proposed_revision.revision_number} has been approved and applied to ${view.order.order_code}.`
            : `Requested changes for Revision ${view.proposed_revision.revision_number}. Order returned to ${data.order.status}.`,
      });

      const refreshRes = await fetch(`/api/approve/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      if (refreshRes.ok) {
        setView((await refreshRes.json()) as CustomerApprovalView);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit decision.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6">
        {/* Scoped Header */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-slate-900 text-white">
              <Lock className="h-4 w-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-slate-900">
                SpecLock Customer Specification Sign-Off
              </div>
              <div className="text-[11px] text-slate-500">
                Scoped single-revision approval portal
              </div>
            </div>
          </div>
          <span className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600">
            Read &amp; Approve Only
          </span>
        </div>

        {decisionSuccess && (
          <div
            role="status"
            className={`rounded-lg border p-4 text-xs ${
              decisionSuccess.decision === "approve"
                ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                : "border-amber-300 bg-amber-50 text-amber-950"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4" />
              Decision Recorded
            </div>
            <p className="mt-1">{decisionSuccess.message}</p>
          </div>
        )}

        {view.state === "invalid_or_revoked" && (
          <div className="rounded-xl border border-rose-200 bg-white p-8 text-center shadow-2xs">
            <ShieldX className="mx-auto h-10 w-10 text-rose-500" />
            <h1 className="mt-3 text-base font-semibold text-slate-900">
              Invalid or Revoked Approval Link
            </h1>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-600">
              This approval link is invalid, has expired, or was revoked by the
              manufacturing operator. Please request a fresh approval link from
              your SpecLock contact.
            </p>
          </div>
        )}

        {view.state === "already_approved" && (
          <div className="rounded-xl border border-emerald-200 bg-white p-8 text-center shadow-2xs">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
            <div className="mt-3 flex items-center justify-center gap-2">
              <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                {view.order.order_code}
              </span>
              <OrderStatusBadge status={view.order.status} />
            </div>
            <h1 className="mt-3 text-base font-semibold text-slate-900">
              Revision {view.revision.revision_number} Already Approved
            </h1>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-600">
              Approved by{" "}
              <strong>{view.revision.reviewed_by ?? "Customer Reviewer"}</strong>
              {view.revision.review_note
                ? ` — "${view.revision.review_note}"`
                : "."}
            </p>
          </div>
        )}

        {view.state === "already_rejected" && (
          <div className="rounded-xl border border-amber-200 bg-white p-8 text-center shadow-2xs">
            <XCircle className="mx-auto h-10 w-10 text-amber-600" />
            <div className="mt-3 flex items-center justify-center gap-2">
              <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                {view.order.order_code}
              </span>
              <OrderStatusBadge status={view.order.status} />
            </div>
            <h1 className="mt-3 text-base font-semibold text-slate-900">
              Changes Already Requested on Revision{" "}
              {view.revision.revision_number}
            </h1>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-600">
              Reviewed by{" "}
              <strong>{view.revision.reviewed_by ?? "Customer Reviewer"}</strong>
              {view.revision.review_note
                ? ` — "${view.revision.review_note}"`
                : "."}{" "}
              The operator will issue a new link if a revised proposal is sent.
            </p>
          </div>
        )}

        {view.state === "superseded" && (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
            <AlertCircle className="mx-auto h-10 w-10 text-slate-500" />
            <h1 className="mt-3 text-base font-semibold text-slate-900">
              Proposal Revision {view.revision.revision_number} Has Been
              Superseded
            </h1>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-600">
              A newer specification revision has replaced Revision{" "}
              {view.revision.revision_number} on order{" "}
              <span className="font-mono font-semibold">
                {view.order.order_code}
              </span>
              . Ask the operator for the updated approval link.
            </p>
          </div>
        )}

        {view.state === "pending" && (
          <>
            {/* Order & Proposal Summary */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                    {view.order.order_code}
                  </span>
                  <h1 className="text-lg font-semibold text-slate-900">
                    {view.proposed_revision.spec_snapshot_json.title}
                  </h1>
                </div>
                <OrderStatusBadge status={view.order.status} />
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-slate-500">Customer:</span>{" "}
                  <strong className="text-slate-900">
                    {view.proposed_revision.spec_snapshot_json.customer_name}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Proposed Revision:</span>{" "}
                  <strong className="font-mono text-amber-800">
                    Revision {view.proposed_revision.revision_number}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Proposed By:</span>{" "}
                  <strong className="text-slate-900">
                    {view.proposed_revision.proposed_by}
                  </strong>
                </div>
              </div>

              <div className="mt-3 rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                <strong>Change Summary:</strong>{" "}
                {view.proposed_revision.change_summary}
              </div>
            </div>

            {/* Side-by-side Spec Diff */}
            <div className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                Specification Comparison (Applied vs Proposed)
              </h2>
              <SpecDiffTable
                diff={view.diff}
                beforeHeading={`Currently Applied (Rev ${view.order.active_revision_number})`}
                afterHeading={`Proposed (Rev ${view.proposed_revision.revision_number})`}
              />
            </div>

            {/* Approval / Request Changes Form */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs">
              <h2 className="text-sm font-semibold text-slate-900">
                Submit Customer Decision for Revision{" "}
                {view.proposed_revision.revision_number}
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Approving updates the active manufacturing specification to
                Revision {view.proposed_revision.revision_number}. Requesting
                changes leaves the current applied specification unchanged.
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="reviewer-name"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Your Name (Optional)
                  </label>
                  <input
                    id="reviewer-name"
                    type="text"
                    placeholder="e.g. Jordan Lee (Northstar)"
                    value={reviewerName}
                    onChange={(e) => setReviewerName(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
                <div>
                  <label
                    htmlFor="review-note"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Review Note (Optional)
                  </label>
                  <input
                    id="review-note"
                    type="text"
                    placeholder="Tolerances confirmed or requested edits..."
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
                >
                  {error}
                </div>
              )}

              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitDecision("request_changes")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-rose-300 bg-white px-4 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Request Changes
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitDecision("approve")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-5 py-2 text-xs font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {submitting ? "Submitting..." : "Approve Specification"}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
