import type {
  OrderRecord,
  OrderRevisionRecord,
  ProductionReadinessCheck,
} from "../database/types";

export function evaluateProductionReadiness(
  order: Pick<
    OrderRecord,
    "status" | "active_revision_number" | "approved_revision_number"
  >,
  revisions: Pick<OrderRevisionRecord, "revision_number" | "status">[]
): ProductionReadinessCheck {
  const pendingRevisions = revisions
    .filter((r) => r.status === "Proposed")
    .sort((a, b) => b.revision_number - a.revision_number);

  const latestPending = pendingRevisions[0] ?? null;
  const reasons: string[] = [];

  if (latestPending) {
    reasons.push(
      `Pending proposal Revision ${latestPending.revision_number} is awaiting customer approval.`
    );
  }

  if (order.status === "Draft") {
    reasons.push(
      "Order is still in Draft status. Propose a revision and obtain customer approval before production."
    );
  } else if (order.status === "Awaiting Approval" && !latestPending) {
    reasons.push("Order is Awaiting Approval and has not been approved yet.");
  }

  if (order.approved_revision_number === null) {
    reasons.push("No revision has been approved for this order yet.");
  } else if (order.approved_revision_number !== order.active_revision_number) {
    reasons.push(
      `Active revision (Rev ${order.active_revision_number}) does not match approved revision (Rev ${order.approved_revision_number}).`
    );
  }

  if (order.status === "Ready for Production") {
    return {
      permitted: false,
      reasons: ["Order is already marked Ready for Production."],
      order_status: order.status,
      active_revision_number: order.active_revision_number,
      approved_revision_number: order.approved_revision_number,
      has_pending_proposal: Boolean(latestPending),
      pending_revision_number: latestPending?.revision_number ?? null,
    };
  }

  const permitted =
    order.status === "Approved" &&
    order.approved_revision_number !== null &&
    order.approved_revision_number === order.active_revision_number &&
    !latestPending;

  return {
    permitted,
    reasons,
    order_status: order.status,
    active_revision_number: order.active_revision_number,
    approved_revision_number: order.approved_revision_number,
    has_pending_proposal: Boolean(latestPending),
    pending_revision_number: latestPending?.revision_number ?? null,
  };
}
