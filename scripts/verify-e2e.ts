import { readFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  createOrRegenerateApprovalLink,
  decideCustomerApprovalByToken,
  getOrderDetail,
  markReadyForProduction,
  saveOrderEdit,
} from "../lib/database/order-service";

function loadLocalEnv() {
  for (const filename of [".env.local", ".env", "mcp-server/.env"]) {
    try {
      const content = readFileSync(path.resolve(process.cwd(), filename), "utf8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim();
        if (!(key in process.env)) {
          process.env[key] = val;
        }
      }
    } catch {
      // ignore missing env file
    }
  }
}

function parseToolJson(result: Record<string, unknown>): Record<string, unknown> {
  const items = Array.isArray(result.content)
    ? (result.content as Array<{ type?: string; text?: string }>)
    : [];
  const text = items.find((c) => typeof c.text === "string")?.text ?? "{}";
  return JSON.parse(text) as Record<string, unknown>;
}

async function main() {
  loadLocalEnv();

  const supabaseUrl =
    process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const mcpUrl =
    process.env.E2E_MCP_URL ??
    process.env.NEXT_PUBLIC_MCP_PUBLIC_URL ??
    "http://localhost:3001/mcp";
  const mcpToken = process.env.MCP_BEARER_TOKEN ?? "";

  if (!supabaseUrl || !serviceKey || !mcpToken) {
    console.error(
      "Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or MCP_BEARER_TOKEN for live E2E verification."
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Connect real MCP client via StreamableHTTPClientTransport
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${mcpToken}`,
      },
    },
  });
  const mcpClient = new Client({
    name: "speclock-e2e-verifier",
    version: "1.0.0",
  });
  await mcpClient.connect(transport);

  try {
    console.log("1. Verifying 6 MCP tools are registered...");
    const { tools } = await mcpClient.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "approve_revision",
      "compare_revisions",
      "create_work_order",
      "get_approval_status",
      "get_order",
      "propose_revision",
    ]);

    console.log("2. Calling create_work_order via MCP...");
    const createRes = await mcpClient.callTool({
      name: "create_work_order",
      arguments: {
        title: "Mounting Brackets",
        customer_name: "Northstar",
        width_mm: 40,
        material: "PETG",
        color: "Black",
        quantity: 20,
      },
    });
    assert.equal(createRes.isError, undefined);
    const createdPayload = parseToolJson(createRes);
    const orderId = createdPayload.order_id as string;
    const orderCode = createdPayload.order_code as string;
    console.log(`   Created ${orderCode} (${orderId})`);

    console.log("3. Simulating human UI edit on Draft order (finish -> Matte)...");
    const editRes = await saveOrderEdit(
      supabase,
      orderId,
      { finish: "Matte" },
      "operator (demo@speclock.app)"
    );
    assert.equal(editRes.revision.revision_number, 2);
    assert.equal(editRes.revision.status, "Draft");

    console.log("4. Calling propose_revision via MCP (width_mm 40 -> 45)...");
    const propRes = await mcpClient.callTool({
      name: "propose_revision",
      arguments: {
        order_identifier: orderCode,
        changes: { width_mm: 45 },
        change_summary: "Widen mounting bracket from 40 mm to 45 mm",
      },
    });
    assert.equal(propRes.isError, undefined);
    const propPayload = parseToolJson(propRes);
    assert.equal(propPayload.status, "Awaiting Approval");
    assert.equal(propPayload.active_revision_number, 2);
    assert.equal(propPayload.proposed_revision_number, 3);

    console.log("5. Verifying active spec stayed 40 mm and production is blocked...");
    const detailBeforeApproval = await getOrderDetail(supabase, orderId);
    assert.equal(detailBeforeApproval.order.width_mm, 40);
    assert.equal(detailBeforeApproval.production_readiness.permitted, false);

    await assert.rejects(
      () => markReadyForProduction(supabase, orderId, "operator"),
      /PRODUCTION_BLOCKED/
    );

    console.log("6. Generating customer approval link, testing regeneration revokes old...");
    const firstLink = await createOrRegenerateApprovalLink(
      supabase,
      orderId,
      "operator",
      "create"
    );
    const secondLink = await createOrRegenerateApprovalLink(
      supabase,
      orderId,
      "operator",
      "regenerate"
    );
    await assert.rejects(
      () =>
        decideCustomerApprovalByToken(supabase, firstLink.token, "approve", {
          revision_number: 3,
        }),
      /invalid or has been revoked/i
    );

    console.log("7. Approving Revision 3 with current token...");
    const approved = await decideCustomerApprovalByToken(
      supabase,
      secondLink.token,
      "approve",
      {
        revision_number: 3,
        reviewer_name: "Northstar QA",
        review_note: "45 mm clearance approved",
      }
    );
    assert.equal(approved.order.status, "Approved");
    assert.equal(approved.order.width_mm, 45);
    assert.equal(approved.order.active_revision_number, 3);
    assert.equal(approved.order.approved_revision_number, 3);

    console.log("8. Releasing approved order to Ready for Production...");
    const prod = await markReadyForProduction(supabase, orderId, "operator");
    assert.equal(prod.order.status, "Ready for Production");

    console.log(`ALL LIVE E2E CHECKS PASSED for ${orderCode}!`);
  } finally {
    await transport.close();
  }
}

main().catch((err) => {
  console.error("E2E verification failed:", err);
  process.exit(1);
});
