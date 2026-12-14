import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpExpressApp } from "../mcp-server/src/index";

describe("Streamable HTTP MCP server transport & auth", () => {
  let httpServer: Server;
  let baseUrl: string;
  const originalToken = process.env.MCP_BEARER_TOKEN;

  beforeAll(async () => {
    process.env.MCP_BEARER_TOKEN = "test-speclock-demo-bearer-token-2026";
    const app = createMcpExpressApp();
    await new Promise<void>((resolve) => {
      httpServer = app.listen(0, "127.0.0.1", () => {
        const addr = httpServer.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    process.env.MCP_BEARER_TOKEN = originalToken;
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
    });
  });

  it("exposes health metadata without exposing secrets", async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.transport).toBe("streamable-http");
    expect(body.auth_configured).toBe(true);
    expect(JSON.stringify(body)).not.toContain("test-speclock-demo-bearer-token-2026");
  });

  it("rejects unauthenticated or invalid bearer requests with 401", async () => {
    const unauth = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    expect(unauth.status).toBe(401);

    const wrongToken = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-token",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    expect(wrongToken.status).toBe(401);
  });

  it("connects with official StreamableHTTPClientTransport and registers all 6 required tools", async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`${baseUrl}/mcp`),
      {
        requestInit: {
          headers: {
            Authorization: "Bearer test-speclock-demo-bearer-token-2026",
          },
        },
      }
    );

    const client = new Client({
      name: "vitest-mcp-client",
      version: "1.0.0",
    });

    await client.connect(transport);
    try {
      const result = await client.listTools();
      const toolNames = result.tools.map((t) => t.name).sort();
      expect(toolNames).toEqual([
        "approve_revision",
        "compare_revisions",
        "create_work_order",
        "get_approval_status",
        "get_order",
        "propose_revision",
      ]);
    } finally {
      await transport.close();
    }
  });
});
