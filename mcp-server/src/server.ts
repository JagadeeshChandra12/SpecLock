import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  approveRevisionViaMcp,
  compareOrderRevisions,
  createWorkOrder,
  getApprovalStatus,
  getOrderDetail,
  proposeRevision,
  type OrderDbClient,
} from "../../lib/database/order-service";
import {
  approveRevisionMcpSchema,
  createWorkOrderSchema,
  orderIdentifierSchema,
  patchSpecSchema,
} from "../../lib/validation/spec";
import { SpecLockError } from "../../lib/workflow/errors";

function formatToolSuccess(payload: Record<string, unknown>) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}

function formatToolError(err: unknown) {
  const mapped =
    err instanceof SpecLockError
      ? err
      : new SpecLockError(
          "MCP_TOOL_ERROR",
          err instanceof Error ? err.message : String(err),
          500
        );

  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(
          {
            error: mapped.message,
            code: mapped.code,
          },
          null,
          2
        ),
      },
    ],
  };
}

export function createSpecLockMcpServer(
  getSupabase: () => OrderDbClient
): McpServer {
  const server = new McpServer({
    name: "speclock-mcp-server",
    version: "1.0.0",
  });

  // 1. create_work_order
  server.registerTool(
    "create_work_order",
    {
      title: "Create Work Order",
      description:
        "Create and persist a custom manufacturing work order, its initial Draft Revision 1 snapshot, and an audit log entry in SpecLock.",
      inputSchema: createWorkOrderSchema,
    },
    async (args) => {
      try {
        const result = await createWorkOrder(
          getSupabase(),
          args,
          "Claude (MCP)"
        );
        return formatToolSuccess({
          order_id: result.order.id,
          order_code: result.order.order_code,
          status: result.order.status,
          active_revision_number: result.order.active_revision_number,
          approved_revision_number: result.order.approved_revision_number,
          summary: `${result.order.order_code}: ${result.order.quantity}x ${result.order.title} (${result.order.material}) for ${result.order.customer_name}`,
          order: result.order,
          revision_id: result.revision.id,
          audit_log_id: result.audit_log.id,
        });
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 2. get_order
  server.registerTool(
    "get_order",
    {
      title: "Get Work Order",
      description:
        "Retrieve full work order details by UUID or order code (e.g. BR-101), including applied specification, latest pending proposal, approval state, production readiness, and recent audit entries. Never exposes raw approval tokens.",
      inputSchema: z.object({
        order_identifier: orderIdentifierSchema.describe(
          "Order UUID or human-readable order code such as BR-101"
        ),
      }),
    },
    async ({ order_identifier }) => {
      try {
        const detail = await getOrderDetail(getSupabase(), order_identifier);
        return formatToolSuccess({
          order: detail.order,
          latest_pending_revision: detail.latest_pending_revision,
          production_readiness: detail.production_readiness,
          recent_audit_logs: detail.audit_logs.slice(0, 15),
        });
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 3. propose_revision
  server.registerTool(
    "propose_revision",
    {
      title: "Propose Specification Revision",
      description:
        "Propose partial specification changes on an existing order by ID or order code. Computes a deterministic field-by-field diff against the currently applied specification, stores an immutable Proposed snapshot, supersedes any older pending proposal, sets status to Awaiting Approval, and keeps the currently applied specification unchanged until customer approval.",
      inputSchema: z.object({
        order_identifier: orderIdentifierSchema.describe(
          "Order UUID or order code (e.g. BR-101)"
        ),
        changes: patchSpecSchema.describe(
          "Partial specification fields to update (leave unchanged fields omitted)"
        ),
        change_summary: z
          .string()
          .trim()
          .max(500)
          .optional()
          .describe("Optional short explanation of why this revision is proposed"),
      }),
    },
    async (args) => {
      try {
        const result = await proposeRevision(
          getSupabase(),
          {
            order_identifier: args.order_identifier,
            changes: args.changes,
            change_summary: args.change_summary,
          },
          "Claude (MCP)"
        );
        return formatToolSuccess({
          order_id: result.order.id,
          order_code: result.order.order_code,
          status: result.order.status,
          active_revision_number: result.order.active_revision_number,
          approved_revision_number: result.order.approved_revision_number,
          proposed_revision_number: result.revision.revision_number,
          superseded_revision_number: result.superseded_revision_number,
          change_summary: result.revision.change_summary,
          diff: result.revision.diff_json,
          audit_log_id: result.audit_log.id,
        });
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 4. compare_revisions
  server.registerTool(
    "compare_revisions",
    {
      title: "Compare Specification Revisions",
      description:
        "Compare two specific revision numbers or compare the currently applied specification against the latest pending proposal. Returns field names, before values, after values, and whether each field changed.",
      inputSchema: z.object({
        order_identifier: orderIdentifierSchema.describe(
          "Order UUID or order code (e.g. BR-101)"
        ),
        from_revision: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Optional baseline revision number"),
        to_revision: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Optional target revision number"),
      }),
    },
    async ({ order_identifier, from_revision, to_revision }) => {
      try {
        if (
          (from_revision !== undefined && to_revision === undefined) ||
          (from_revision === undefined && to_revision !== undefined)
        ) {
          throw new SpecLockError(
            "VALIDATION_ERROR",
            "Provide both from_revision and to_revision, or omit both to compare the applied spec against the latest pending proposal.",
            400
          );
        }

        const comparison = await compareOrderRevisions(
          getSupabase(),
          order_identifier,
          { from_revision, to_revision }
        );
        return formatToolSuccess(comparison);
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 5. get_approval_status
  server.registerTool(
    "get_approval_status",
    {
      title: "Get Approval & Production Gate Status",
      description:
        "Return order status, active revision, approved revision, pending proposal summary, and whether the order is currently permitted to enter production.",
      inputSchema: z.object({
        order_identifier: orderIdentifierSchema.describe(
          "Order UUID or order code (e.g. BR-101)"
        ),
      }),
    },
    async ({ order_identifier }) => {
      try {
        const status = await getApprovalStatus(
          getSupabase(),
          order_identifier
        );
        return formatToolSuccess(status);
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 6. approve_revision
  server.registerTool(
    "approve_revision",
    {
      title: "Approve Pending Revision",
      description:
        "Explicitly approve the latest pending proposal for a specific order and revision number using a valid customer approval token. Rejects invalid tokens, stale revisions, and unrelated orders.",
      inputSchema: approveRevisionMcpSchema,
    },
    async (args) => {
      try {
        const result = await approveRevisionViaMcp(getSupabase(), args);
        return formatToolSuccess({
          order_id: result.order.id,
          order_code: result.order.order_code,
          status: result.order.status,
          active_revision_number: result.order.active_revision_number,
          approved_revision_number: result.order.approved_revision_number,
          approved_revision: result.revision,
          audit_log_id: result.audit_log.id,
        });
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  return server;
}
