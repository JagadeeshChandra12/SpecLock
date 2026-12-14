export interface OrderDbClient {
  // Structural interface shared across root Next.js and standalone mcp-server packages
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (relation: any) => any;
  rpc: (
    fn: string,
    params?: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
import type {
  AuditLogRecord,
  ManufacturingSpec,
  OrderDetailBundle,
  OrderRecord,
  OrderRevisionRecord,
  OrderStatus,
  SpecDiffField,
} from "./types";
import { computeSpecDiff, summarizeSpecDiff } from "../revisions/diff";
import {
  approveRevisionMcpSchema,
  createWorkOrderSchema,
  customerDecisionSchema,
  extractSpecFromOrder,
  orderIdentifierSchema,
  patchSpecSchema,
  proposeRevisionInputSchema,
  type CreateWorkOrderInput,
  type PatchSpecInput,
} from "../validation/spec";
import { evaluateProductionReadiness } from "../workflow/rules";
import { SpecLockError, mapDatabaseError } from "../workflow/errors";
import { generateApprovalToken, hashApprovalToken } from "../workflow/tokens";

const ORDER_PUBLIC_COLUMNS = [
  "id",
  "order_code",
  "customer_name",
  "title",
  "status",
  "width_mm",
  "height_mm",
  "depth_mm",
  "material",
  "color",
  "finish",
  "quantity",
  "notes",
  "active_revision_number",
  "approved_revision_number",
  "approval_token_revision",
  "approval_token_created_at",
  "is_demo",
  "created_at",
  "updated_at",
].join(", ");

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeNumeric(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function mapRawOrder(row: Record<string, unknown>): OrderRecord {
  return {
    id: String(row.id),
    order_code: String(row.order_code),
    customer_name: String(row.customer_name),
    title: String(row.title),
    status: row.status as OrderStatus,
    width_mm: normalizeNumeric(row.width_mm),
    height_mm: normalizeNumeric(row.height_mm),
    depth_mm: normalizeNumeric(row.depth_mm),
    material: String(row.material),
    color: String(row.color ?? ""),
    finish: String(row.finish ?? ""),
    quantity: Number(row.quantity),
    notes: String(row.notes ?? ""),
    active_revision_number: Number(row.active_revision_number),
    approved_revision_number:
      row.approved_revision_number === null || row.approved_revision_number === undefined
        ? null
        : Number(row.approved_revision_number),
    has_approval_link:
      typeof row.has_approval_link === "boolean"
        ? row.has_approval_link
        : Boolean(row.approval_token_created_at),
    approval_token_revision:
      row.approval_token_revision === null || row.approval_token_revision === undefined
        ? null
        : Number(row.approval_token_revision),
    approval_token_created_at: row.approval_token_created_at
      ? String(row.approval_token_created_at)
      : null,
    is_demo: Boolean(row.is_demo ?? true),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapRawRevision(row: Record<string, unknown>): OrderRevisionRecord {
  return {
    id: String(row.id),
    order_id: String(row.order_id),
    revision_number: Number(row.revision_number),
    proposed_by: String(row.proposed_by),
    change_summary: String(row.change_summary),
    spec_snapshot_json: row.spec_snapshot_json as ManufacturingSpec,
    diff_json: (row.diff_json as SpecDiffField[]) ?? [],
    status: row.status as OrderRevisionRecord["status"],
    review_note: row.review_note ? String(row.review_note) : null,
    reviewed_by: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewed_at: row.reviewed_at ? String(row.reviewed_at) : null,
    created_at: String(row.created_at),
  };
}

function mapRawAudit(row: Record<string, unknown>): AuditLogRecord {
  return {
    id: String(row.id),
    order_id: String(row.order_id),
    actor: String(row.actor),
    action: String(row.action),
    details_json: (row.details_json as Record<string, unknown>) ?? {},
    created_at: String(row.created_at),
  };
}

export async function listOrders(
  supabase: OrderDbClient,
  filters?: { search?: string; status?: string }
): Promise<OrderRecord[]> {
  let query = supabase
    .from("orders")
    .select(ORDER_PUBLIC_COLUMNS)
    .order("updated_at", { ascending: false });

  if (filters?.status && filters.status !== "All") {
    query = query.eq("status", filters.status);
  }

  const search = filters?.search?.trim();
  if (search) {
    const escaped = search.replace(/[%_]/g, "");
    query = query.or(
      `order_code.ilike.%${escaped}%,title.ilike.%${escaped}%,customer_name.ilike.%${escaped}%,material.ilike.%${escaped}%`
    );
  }

  const { data, error } = await query;
  if (error) {
    throw mapDatabaseError(error);
  }

  return ((data as Record<string, unknown>[] | null) ?? []).map((row) =>
    mapRawOrder(row)
  );
}

export async function getOrderDetail(
  supabase: OrderDbClient,
  identifier: string
): Promise<OrderDetailBundle> {
  const parsedId = orderIdentifierSchema.safeParse(identifier);
  if (!parsedId.success) {
    throw new SpecLockError(
      "VALIDATION_ERROR",
      parsedId.error.issues[0]?.message ?? "Invalid order identifier",
      400
    );
  }

  const trimmed = parsedId.data;
  const orderQuery = UUID_REGEX.test(trimmed)
    ? supabase.from("orders").select(ORDER_PUBLIC_COLUMNS).eq("id", trimmed).maybeSingle()
    : supabase
        .from("orders")
        .select(ORDER_PUBLIC_COLUMNS)
        .ilike("order_code", trimmed)
        .maybeSingle();

  const { data: orderData, error: orderError } = await orderQuery;
  if (orderError) throw mapDatabaseError(orderError);
  if (!orderData) {
    throw new SpecLockError(
      "ORDER_NOT_FOUND",
      `No work order found matching "${trimmed}".`,
      404
    );
  }

  const order = mapRawOrder(orderData as unknown as Record<string, unknown>);

  const [{ data: revData, error: revError }, { data: auditData, error: auditError }] =
    await Promise.all([
      supabase
        .from("order_revisions")
        .select("*")
        .eq("order_id", order.id)
        .order("revision_number", { ascending: false }),
      supabase
        .from("audit_logs")
        .select("*")
        .eq("order_id", order.id)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

  if (revError) throw mapDatabaseError(revError);
  if (auditError) throw mapDatabaseError(auditError);

  const revisions = ((revData as Record<string, unknown>[] | null) ?? []).map(
    (r) => mapRawRevision(r)
  );
  const audit_logs = ((auditData as Record<string, unknown>[] | null) ?? []).map(
    (a) => mapRawAudit(a)
  );
  const latest_pending_revision =
    revisions.find((r) => r.status === "Proposed") ?? null;
  const production_readiness = evaluateProductionReadiness(order, revisions);

  return {
    order,
    revisions,
    audit_logs,
    latest_pending_revision,
    production_readiness,
  };
}

export async function createWorkOrder(
  supabase: OrderDbClient,
  input: CreateWorkOrderInput,
  actor: string
): Promise<{
  order: OrderRecord;
  revision: OrderRevisionRecord;
  audit_log: AuditLogRecord;
}> {
  const parsed = createWorkOrderSchema.safeParse(input);
  if (!parsed.success) {
    throw new SpecLockError(
      "VALIDATION_ERROR",
      parsed.error.issues.map((i) => i.message).join("; "),
      400
    );
  }

  const v = parsed.data;
  const { data, error } = await supabase.rpc("rpc_create_work_order", {
    p_customer_name: v.customer_name,
    p_title: v.title,
    p_width_mm: v.width_mm,
    p_height_mm: v.height_mm,
    p_depth_mm: v.depth_mm,
    p_material: v.material,
    p_color: v.color,
    p_finish: v.finish,
    p_quantity: v.quantity,
    p_notes: v.notes,
    p_actor: actor,
    p_change_summary: v.change_summary ?? "Initial work order created",
  });

  if (error) throw mapDatabaseError(error);
  const payload = data as Record<string, unknown>;
  return {
    order: mapRawOrder(payload.order as Record<string, unknown>),
    revision: mapRawRevision(payload.revision as Record<string, unknown>),
    audit_log: mapRawAudit(payload.audit_log as Record<string, unknown>),
  };
}

export async function proposeRevision(
  supabase: OrderDbClient,
  input: {
    order_identifier: string;
    changes: PatchSpecInput;
    change_summary?: string;
  },
  actor: string
): Promise<{
  order: OrderRecord;
  revision: OrderRevisionRecord;
  superseded_revision_number: number | null;
  audit_log: AuditLogRecord;
}> {
  const parsed = proposeRevisionInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new SpecLockError(
      "VALIDATION_ERROR",
      parsed.error.issues.map((i) => i.message).join("; "),
      400
    );
  }

  const v = parsed.data;
  const { data, error } = await supabase.rpc("rpc_propose_revision", {
    p_order_identifier: v.order_identifier,
    p_patch: v.changes,
    p_actor: actor,
    p_change_summary: v.change_summary ?? null,
  });

  if (error) throw mapDatabaseError(error);
  const payload = data as Record<string, unknown>;
  return {
    order: mapRawOrder(payload.order as Record<string, unknown>),
    revision: mapRawRevision(payload.revision as Record<string, unknown>),
    superseded_revision_number:
      payload.superseded_revision_number === null ||
      payload.superseded_revision_number === undefined
        ? null
        : Number(payload.superseded_revision_number),
    audit_log: mapRawAudit(payload.audit_log as Record<string, unknown>),
  };
}

export async function saveOrderEdit(
  supabase: OrderDbClient,
  orderId: string,
  specPatch: PatchSpecInput,
  actor: string,
  changeSummary?: string
): Promise<{
  order: OrderRecord;
  revision: OrderRevisionRecord;
  superseded_revision_number: number | null;
  audit_log: AuditLogRecord;
}> {
  if (!UUID_REGEX.test(orderId)) {
    throw new SpecLockError("VALIDATION_ERROR", "Order ID must be a valid UUID.", 400);
  }

  const parsed = patchSpecSchema.safeParse(specPatch);
  if (!parsed.success) {
    throw new SpecLockError(
      "VALIDATION_ERROR",
      parsed.error.issues.map((i) => i.message).join("; "),
      400
    );
  }

  if (Object.keys(parsed.data).length === 0) {
    throw new SpecLockError(
      "NO_CHANGES_DETECTED",
      "At least one specification field must be submitted.",
      400
    );
  }

  const { data, error } = await supabase.rpc("rpc_save_order_edit", {
    p_order_id: orderId,
    p_spec: parsed.data,
    p_actor: actor,
    p_change_summary: changeSummary ?? null,
  });

  if (error) throw mapDatabaseError(error);
  const payload = data as Record<string, unknown>;
  return {
    order: mapRawOrder(payload.order as Record<string, unknown>),
    revision: mapRawRevision(payload.revision as Record<string, unknown>),
    superseded_revision_number:
      payload.superseded_revision_number === null ||
      payload.superseded_revision_number === undefined
        ? null
        : Number(payload.superseded_revision_number),
    audit_log: mapRawAudit(payload.audit_log as Record<string, unknown>),
  };
}

export async function compareOrderRevisions(
  supabase: OrderDbClient,
  identifier: string,
  options?: { from_revision?: number; to_revision?: number }
): Promise<{
  order_id: string;
  order_code: string;
  from_label: string;
  to_label: string;
  from_revision_number: number;
  to_revision_number: number;
  diff: SpecDiffField[];
  changed_count: number;
  summary: string;
}> {
  const detail = await getOrderDetail(supabase, identifier);
  const revMap = new Map(detail.revisions.map((r) => [r.revision_number, r]));

  let fromSpec: ManufacturingSpec;
  let toSpec: ManufacturingSpec;
  let fromRevNum: number;
  let toRevNum: number;
  let fromLabel: string;
  let toLabel: string;

  if (options?.from_revision !== undefined && options?.to_revision !== undefined) {
    const rFrom = revMap.get(options.from_revision);
    const rTo = revMap.get(options.to_revision);
    if (!rFrom) {
      throw new SpecLockError(
        "REVISION_NOT_FOUND",
        `Revision ${options.from_revision} not found on order ${detail.order.order_code}.`,
        404
      );
    }
    if (!rTo) {
      throw new SpecLockError(
        "REVISION_NOT_FOUND",
        `Revision ${options.to_revision} not found on order ${detail.order.order_code}.`,
        404
      );
    }
    fromSpec = rFrom.spec_snapshot_json;
    toSpec = rTo.spec_snapshot_json;
    fromRevNum = rFrom.revision_number;
    toRevNum = rTo.revision_number;
    fromLabel = `Revision ${rFrom.revision_number} (${rFrom.status})`;
    toLabel = `Revision ${rTo.revision_number} (${rTo.status})`;
  } else {
    if (!detail.latest_pending_revision) {
      throw new SpecLockError(
        "NO_PENDING_PROPOSAL",
        `Order ${detail.order.order_code} has no pending proposal to compare against active Revision ${detail.order.active_revision_number}. Provide explicit from_revision and to_revision numbers to compare historical revisions.`,
        404
      );
    }
    fromSpec = extractSpecFromOrder(detail.order);
    toSpec = detail.latest_pending_revision.spec_snapshot_json;
    fromRevNum = detail.order.active_revision_number;
    toRevNum = detail.latest_pending_revision.revision_number;
    fromLabel = `Applied Revision ${fromRevNum}`;
    toLabel = `Pending Proposal Revision ${toRevNum}`;
  }

  const diff = computeSpecDiff(fromSpec, toSpec);
  const summaryInfo = summarizeSpecDiff(diff);

  return {
    order_id: detail.order.id,
    order_code: detail.order.order_code,
    from_label: fromLabel,
    to_label: toLabel,
    from_revision_number: fromRevNum,
    to_revision_number: toRevNum,
    diff,
    changed_count: summaryInfo.changedCount,
    summary: summaryInfo.summaryText,
  };
}

export async function getApprovalStatus(
  supabase: OrderDbClient,
  identifier: string
) {
  const detail = await getOrderDetail(supabase, identifier);
  return {
    order_id: detail.order.id,
    order_code: detail.order.order_code,
    title: detail.order.title,
    customer_name: detail.order.customer_name,
    status: detail.order.status,
    active_revision_number: detail.order.active_revision_number,
    approved_revision_number: detail.order.approved_revision_number,
    has_approval_link: detail.order.has_approval_link,
    approval_token_revision: detail.order.approval_token_revision,
    latest_pending_revision: detail.latest_pending_revision
      ? {
          revision_number: detail.latest_pending_revision.revision_number,
          proposed_by: detail.latest_pending_revision.proposed_by,
          change_summary: detail.latest_pending_revision.change_summary,
          created_at: detail.latest_pending_revision.created_at,
        }
      : null,
    production_readiness: detail.production_readiness,
  };
}

export async function createOrRegenerateApprovalLink(
  supabase: OrderDbClient,
  orderId: string,
  actor: string,
  action: "create" | "regenerate"
): Promise<{
  token: string;
  revision_number: number;
  order: OrderRecord;
}> {
  if (!UUID_REGEX.test(orderId)) {
    throw new SpecLockError("VALIDATION_ERROR", "Order ID must be a valid UUID.", 400);
  }
  const detail = await getOrderDetail(supabase, orderId);
  if (!detail.latest_pending_revision) {
    throw new SpecLockError(
      "NO_PENDING_PROPOSAL",
      "An approval link can only be generated when the order has a pending revision proposal.",
      409
    );
  }

  const rawToken = generateApprovalToken();
  const tokenHash = hashApprovalToken(rawToken);
  const targetRev = detail.latest_pending_revision.revision_number;

  const { data, error } = await supabase.rpc("rpc_set_approval_token", {
    p_order_id: orderId,
    p_token_hash: tokenHash,
    p_revision_number: targetRev,
    p_actor: actor,
    p_action: action,
  });

  if (error) throw mapDatabaseError(error);
  const payload = data as Record<string, unknown>;
  return {
    token: rawToken,
    revision_number: targetRev,
    order: mapRawOrder(payload.order as Record<string, unknown>),
  };
}

export async function revokeApprovalLink(
  supabase: OrderDbClient,
  orderId: string,
  actor: string
): Promise<{ order: OrderRecord }> {
  if (!UUID_REGEX.test(orderId)) {
    throw new SpecLockError("VALIDATION_ERROR", "Order ID must be a valid UUID.", 400);
  }

  const { data, error } = await supabase.rpc("rpc_set_approval_token", {
    p_order_id: orderId,
    p_token_hash: null,
    p_revision_number: null,
    p_actor: actor,
    p_action: "revoke",
  });

  if (error) throw mapDatabaseError(error);
  const payload = data as Record<string, unknown>;
  return {
    order: mapRawOrder(payload.order as Record<string, unknown>),
  };
}

export type CustomerApprovalView =
  | { state: "invalid_or_revoked" }
  | {
      state: "already_approved" | "already_rejected" | "superseded";
      order: {
        order_code: string;
        title: string;
        customer_name: string;
        status: OrderStatus;
        active_revision_number: number;
      };
      revision: OrderRevisionRecord;
    }
  | {
      state: "pending";
      order: {
        order_code: string;
        title: string;
        customer_name: string;
        status: OrderStatus;
        active_revision_number: number;
        approved_revision_number: number | null;
      };
      applied_spec: ManufacturingSpec;
      proposed_revision: OrderRevisionRecord;
      diff: SpecDiffField[];
    };

export async function getCustomerApprovalViewByToken(
  supabase: OrderDbClient,
  rawToken: string
): Promise<CustomerApprovalView> {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 16) {
    return { state: "invalid_or_revoked" };
  }

  const tokenHash = hashApprovalToken(trimmed);
  const { data: orderData, error: orderError } = await supabase
    .from("orders")
    .select(ORDER_PUBLIC_COLUMNS)
    .eq("approval_token_hash", tokenHash)
    .maybeSingle();

  if (orderError) throw mapDatabaseError(orderError);
  if (!orderData) {
    return { state: "invalid_or_revoked" };
  }

  const order = mapRawOrder(orderData as unknown as Record<string, unknown>);
  const targetRevNum = order.approval_token_revision;
  if (!targetRevNum) {
    return { state: "invalid_or_revoked" };
  }

  const { data: revData, error: revError } = await supabase
    .from("order_revisions")
    .select("*")
    .eq("order_id", order.id)
    .order("revision_number", { ascending: false });

  if (revError) throw mapDatabaseError(revError);

  const revisions = ((revData as Record<string, unknown>[] | null) ?? []).map(
    (r) => mapRawRevision(r)
  );
  const targetRevision = revisions.find((r) => r.revision_number === targetRevNum);

  if (!targetRevision) {
    return { state: "invalid_or_revoked" };
  }

  const latestPending = revisions.find((r) => r.status === "Proposed") ?? null;

  if (targetRevision.status === "Approved") {
    return {
      state: "already_approved",
      order: {
        order_code: order.order_code,
        title: order.title,
        customer_name: order.customer_name,
        status: order.status,
        active_revision_number: order.active_revision_number,
      },
      revision: targetRevision,
    };
  }

  if (targetRevision.status === "Rejected") {
    return {
      state: "already_rejected",
      order: {
        order_code: order.order_code,
        title: order.title,
        customer_name: order.customer_name,
        status: order.status,
        active_revision_number: order.active_revision_number,
      },
      revision: targetRevision,
    };
  }

  if (
    targetRevision.status !== "Proposed" ||
    !latestPending ||
    latestPending.revision_number !== targetRevision.revision_number
  ) {
    return {
      state: "superseded",
      order: {
        order_code: order.order_code,
        title: order.title,
        customer_name: order.customer_name,
        status: order.status,
        active_revision_number: order.active_revision_number,
      },
      revision: targetRevision,
    };
  }

  const appliedSpec = extractSpecFromOrder(order);
  const diff = computeSpecDiff(appliedSpec, targetRevision.spec_snapshot_json);

  return {
    state: "pending",
    order: {
      order_code: order.order_code,
      title: order.title,
      customer_name: order.customer_name,
      status: order.status,
      active_revision_number: order.active_revision_number,
      approved_revision_number: order.approved_revision_number,
    },
    applied_spec: appliedSpec,
    proposed_revision: targetRevision,
    diff,
  };
}

export async function decideCustomerApprovalByToken(
  supabase: OrderDbClient,
  rawToken: string,
  decision: "approve" | "request_changes",
  input: { revision_number: number; reviewer_name?: string; review_note?: string }
): Promise<{
  order: OrderRecord;
  revision: OrderRevisionRecord;
  audit_log: AuditLogRecord;
}> {
  if (!rawToken || rawToken.trim().length < 16) {
    throw new SpecLockError(
      "INVALID_TOKEN",
      "Approval token is invalid or missing.",
      403
    );
  }

  const parsed = customerDecisionSchema.safeParse(input);
  if (!parsed.success) {
    throw new SpecLockError(
      "VALIDATION_ERROR",
      parsed.error.issues.map((i) => i.message).join("; "),
      400
    );
  }

  const tokenHash = hashApprovalToken(rawToken);
  const { data: matchedOrder, error: lookupError } = await supabase
    .from("orders")
    .select("id")
    .eq("approval_token_hash", tokenHash)
    .maybeSingle();

  if (lookupError) throw mapDatabaseError(lookupError);
  if (!matchedOrder) {
    throw new SpecLockError(
      "INVALID_TOKEN",
      "This approval link is invalid or has been revoked.",
      403
    );
  }

  const rpcName =
    decision === "approve" ? "rpc_approve_revision" : "rpc_request_changes";

  const { data, error } = await supabase.rpc(rpcName, {
    p_order_identifier: matchedOrder.id,
    p_revision_number: parsed.data.revision_number,
    p_token_hash: tokenHash,
    p_reviewer_name: parsed.data.reviewer_name || null,
    p_review_note: parsed.data.review_note || null,
  });

  if (error) throw mapDatabaseError(error);
  const payload = data as Record<string, unknown>;
  return {
    order: mapRawOrder(payload.order as Record<string, unknown>),
    revision: mapRawRevision(payload.revision as Record<string, unknown>),
    audit_log: mapRawAudit(payload.audit_log as Record<string, unknown>),
  };
}

export async function approveRevisionViaMcp(
  supabase: OrderDbClient,
  input: {
    order_identifier: string;
    revision_number: number;
    approval_token: string;
    reviewer_name?: string;
    review_note?: string;
  }
): Promise<{
  order: OrderRecord;
  revision: OrderRevisionRecord;
  audit_log: AuditLogRecord;
}> {
  const parsed = approveRevisionMcpSchema.safeParse(input);
  if (!parsed.success) {
    throw new SpecLockError(
      "VALIDATION_ERROR",
      parsed.error.issues.map((i) => i.message).join("; "),
      400
    );
  }

  const v = parsed.data;
  const tokenHash = hashApprovalToken(v.approval_token);

  const { data, error } = await supabase.rpc("rpc_approve_revision", {
    p_order_identifier: v.order_identifier,
    p_revision_number: v.revision_number,
    p_token_hash: tokenHash,
    p_reviewer_name: v.reviewer_name ?? "Claude (Authorized Customer Token)",
    p_review_note: v.review_note ?? null,
  });

  if (error) throw mapDatabaseError(error);
  const payload = data as Record<string, unknown>;
  return {
    order: mapRawOrder(payload.order as Record<string, unknown>),
    revision: mapRawRevision(payload.revision as Record<string, unknown>),
    audit_log: mapRawAudit(payload.audit_log as Record<string, unknown>),
  };
}

export async function markReadyForProduction(
  supabase: OrderDbClient,
  orderId: string,
  actor: string
): Promise<{ order: OrderRecord; audit_log: AuditLogRecord }> {
  if (!UUID_REGEX.test(orderId)) {
    throw new SpecLockError("VALIDATION_ERROR", "Order ID must be a valid UUID.", 400);
  }

  const { data, error } = await supabase.rpc("rpc_mark_ready_for_production", {
    p_order_id: orderId,
    p_actor: actor,
  });

  if (error) throw mapDatabaseError(error);
  const payload = data as Record<string, unknown>;
  return {
    order: mapRawOrder(payload.order as Record<string, unknown>),
    audit_log: mapRawAudit(payload.audit_log as Record<string, unknown>),
  };
}
