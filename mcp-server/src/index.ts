import "dotenv/config";
import { createHash, timingSafeEqual } from "node:crypto";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createSpecLockMcpServer } from "./server";
import { getMcpSupabaseClient, isSupabaseConfigured } from "./supabase";

function sha256Buffer(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function verifyBearerToken(
  authHeader: string | undefined,
  expectedToken: string
): boolean {
  if (!authHeader) return false;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const presented = match[1].trim();
  if (!presented) return false;
  return timingSafeEqual(sha256Buffer(presented), sha256Buffer(expectedToken));
}

export function createMcpExpressApp() {
  const app = express();
  app.set("trust proxy", 1);

  app.use(
    cors({
      origin: "*",
      methods: ["GET", "POST", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "Accept",
        "mcp-session-id",
        "mcp-protocol-version",
      ],
      exposedHeaders: ["mcp-session-id"],
    })
  );

  app.use(express.json({ limit: "1mb" }));

  const mcpLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Rate limit exceeded. Please retry shortly.",
      },
      id: null,
    },
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: "speclock-mcp-server",
      transport: "streamable-http",
      supabase_configured: isSupabaseConfigured(),
      auth_configured: Boolean(process.env.MCP_BEARER_TOKEN?.trim()),
    });
  });

  function authenticateMcpRequest(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    const expectedToken = process.env.MCP_BEARER_TOKEN?.trim();
    if (!expectedToken) {
      res.status(503).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message:
            "MCP_BEARER_TOKEN is not configured on the server. Refusing unauthenticated requests.",
        },
        id: null,
      });
      return;
    }

    if (!verifyBearerToken(req.headers.authorization, expectedToken)) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="SpecLock MCP"');
      res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message:
            "Unauthorized. Provide a valid Authorization: Bearer <MCP_BEARER_TOKEN> header.",
        },
        id: null,
      });
      return;
    }

    next();
  }

  app.all("/mcp", mcpLimiter, authenticateMcpRequest, async (req: Request, res: Response) => {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    const mcpServer = createSpecLockMcpServer(getMcpSupabaseClient);

    res.on("close", () => {
      void transport.close();
      void mcpServer.close();
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("MCP request error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: "Internal MCP server error",
          },
          id: null,
        });
      }
    }
  });

  return app;
}

const isMainModule = typeof require !== "undefined" && require.main === module;

if (isMainModule || process.env.START_MCP_SERVER === "true") {
  const port = Number(process.env.PORT || 3001);
  const app = createMcpExpressApp();
  app.listen(port, "0.0.0.0", () => {
    console.log(
      `SpecLock MCP Streamable HTTP server listening on http://0.0.0.0:${port}/mcp`
    );
  });
}
