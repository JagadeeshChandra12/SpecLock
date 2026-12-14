export type OrderStatus =
  | "Draft"
  | "Awaiting Approval"
  | "Approved"
  | "Ready for Production";

export type RevisionStatus =
  | "Draft"
  | "Proposed"
  | "Superseded"
  | "Approved"
  | "Rejected";

export interface ManufacturingSpec {
  title: string;
  customer_name: string;
  width_mm: number | null;
  height_mm: number | null;
  depth_mm: number | null;
  material: string;
  color: string;
  finish: string;
  quantity: number;
  notes: string;
}

export type SpecFieldKey = keyof ManufacturingSpec;

export interface SpecDiffField {
  field: SpecFieldKey;
  label: string;
  unit: string | null;
  before: string | number | null;
  after: string | number | null;
  changed: boolean;
}

export interface OrderRecord {
  id: string;
  order_code: string;
  customer_name: string;
  title: string;
  status: OrderStatus;
  width_mm: number | null;
  height_mm: number | null;
  depth_mm: number | null;
  material: string;
  color: string;
  finish: string;
  quantity: number;
  notes: string;
  active_revision_number: number;
  approved_revision_number: number | null;
  has_approval_link: boolean;
  approval_token_revision: number | null;
  approval_token_created_at: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrderRevisionRecord {
  id: string;
  order_id: string;
  revision_number: number;
  proposed_by: string;
  change_summary: string;
  spec_snapshot_json: ManufacturingSpec;
  diff_json: SpecDiffField[];
  status: RevisionStatus;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  order_id: string;
  actor: string;
  action: string;
  details_json: Record<string, unknown>;
  created_at: string;
}

export interface ProductionReadinessCheck {
  permitted: boolean;
  reasons: string[];
  order_status: OrderStatus;
  active_revision_number: number;
  approved_revision_number: number | null;
  has_pending_proposal: boolean;
  pending_revision_number: number | null;
}

export interface OrderDetailBundle {
  order: OrderRecord;
  revisions: OrderRevisionRecord[];
  audit_logs: AuditLogRecord[];
  latest_pending_revision: OrderRevisionRecord | null;
  production_readiness: ProductionReadinessCheck;
}
