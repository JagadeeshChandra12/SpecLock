# SpecLock — Custom Manufacturing Revision & Approval Control

SpecLock is a full-stack custom manufacturing work-order, immutable specification revision, customer sign-off, and production gating application built for the Volopay Product & Tech Assignment.

**Zero AI Runtime Guarantee:** SpecLock contains **zero** AI/LLM SDKs, inference API calls, or model keys. Claude performs all natural-language reasoning using the user's own Claude subscription and calls SpecLock's deterministic tools over MCP.

---

## Architecture Overview

- **Web Application (`app/`, `components/`):** Next.js App Router, TypeScript, Tailwind CSS, deployed on Vercel.
- **Database & Auth (`supabase/`):** Shared Supabase PostgreSQL + Supabase Auth with Row Level Security (RLS), immutable revision snapshots, and atomic PostgreSQL RPCs (`rpc_create_work_order`, `rpc_propose_revision`, `rpc_save_order_edit`, `rpc_set_approval_token`, `rpc_approve_revision`, `rpc_request_changes`, `rpc_mark_ready_for_production`).
- **Remote MCP Server (`mcp-server/`):** Standalone Node.js + Express + `@modelcontextprotocol/sdk` (`StreamableHTTPServerTransport` in stateless mode at `/mcp`), deployed as a separate HTTPS service (e.g., Railway / Render / Fly.io) connected to the same Supabase project.
- **Shared Domain Logic (`lib/`):** Single source of truth for Zod validation, deterministic field-level specification diffs, production readiness rules, and SHA-256 token hashing.

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js 20+ (tested with Node 22)
- A Supabase project (free tier works)

### 2. Initialize Supabase Database
1. Open your Supabase Dashboard &rarr; **SQL Editor**.
2. Run [`supabase/schema.sql`](./supabase/schema.sql) to create tables, immutability triggers, RLS policies, and transactional RPCs.
3. Run [`supabase/seed.sql`](./supabase/seed.sql) to insert 4 realistic demo orders (`BR-101` through `BR-104`).

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` (for Next.js) and `mcp-server/.env` (for the MCP server):

```bash
cp .env.example .env.local
cp .env.example mcp-server/.env
```

Fill in:
- `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only, never exposed to browser)
- `MCP_BEARER_TOKEN` (choose a strong random secret for your remote MCP connector)
- `NEXT_PUBLIC_APP_URL` (e.g. `http://localhost:3000` locally, or your Vercel URL in production)
- `NEXT_PUBLIC_MCP_PUBLIC_URL` (e.g. `http://localhost:3001/mcp` locally, or `https://<host>/mcp` in production)

### 4. Install Dependencies & Provision Demo Operator
```bash
npm install
npm --prefix mcp-server install
npm run seed
```
`npm run seed` provisions the disposable sandbox operator account (`demo@speclock.app` / `SpecLockDemo2026!`) in Supabase Auth using server-side credentials and verifies seeded orders.

### 5. Run Both Services Locally
Terminal 1 (Next.js Web App):
```bash
npm run dev
```
Terminal 2 (Streamable HTTP MCP Server):
```bash
npm run mcp:dev
```
Open `http://localhost:3000` for the web dashboard, and `http://localhost:3001/health` to verify the MCP server.

---

## Registered MCP Tools

1. `create_work_order` — Creates a Draft order, Revision 1 snapshot, and `order_created` audit entry in one transaction.
2. `get_order` — Fetches order details, applied spec, latest pending revision, production readiness, and recent audit logs (never exposes raw approval tokens).
3. `propose_revision` — Resolves by UUID or order code, computes a deterministic diff against the currently applied spec, supersedes any prior pending proposal, and sets status to `Awaiting Approval` without altering the applied spec.
4. `compare_revisions` — Compares two revision numbers or compares the applied spec with the latest pending proposal.
5. `get_approval_status` — Returns active/approved revisions, pending proposal info, and whether production is currently permitted.
6. `approve_revision` — Approves only the latest pending proposal when given the target order, exact revision number, and valid approval token.

---

## Security & Public-Demo Limitations

- **Server-Side Secrets:** `SUPABASE_SERVICE_ROLE_KEY` and `MCP_BEARER_TOKEN` are strictly server-side environment variables and are never included in `NEXT_PUBLIC_*` variables, browser bundles, or `/mcp-setup`.
- **Approval Token Hashing:** Shareable customer approval URLs (`/approve/[token]`) store only a SHA-256 hash (`approval_token_hash`) bound to a specific pending revision (`approval_token_revision`). Regenerating or revoking immediately invalidates older links.
- **Database Production Gating:** `rpc_mark_ready_for_production` locks the order row `FOR UPDATE` and rejects production release unless `status = 'Approved'`, `approved_revision_number = active_revision_number`, and zero `Proposed` revisions exist.
- **Public Demo Scope:** The sandbox login (`demo@speclock.app`) and reviewer MCP bearer token are intended strictly for disposable demonstration orders (`is_demo = true`).

---

## Production Deployment

### 1. Deploy Next.js App on Vercel
1. Import this repository into Vercel (Root Directory: `.`).
2. Add environment variables in Vercel Project Settings:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_APP_URL` (`https://<your-vercel-domain>.vercel.app`)
   - `NEXT_PUBLIC_MCP_PUBLIC_URL` (`https://<your-mcp-host>/mcp`)
   - `NEXT_PUBLIC_DEMO_EMAIL` (`demo@speclock.app`)
   - `NEXT_PUBLIC_DEMO_PASSWORD` (`SpecLockDemo2026!`)
3. Deploy and verify `https://<your-vercel-domain>.vercel.app/api/health`.

### 2. Deploy MCP Server on a Separate Node.js Host (Railway / Render / Fly.io)
This repository includes [`mcp-server/Dockerfile`](./mcp-server/Dockerfile) and [`railway.json`](./railway.json) so the MCP server builds with shared `lib/` modules:
1. Create a new Railway (or Render Docker) service pointing to this repository.
2. Set environment variables on the MCP service:
   - `PORT=3001` (or host-assigned `PORT`)
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `MCP_BEARER_TOKEN` (strong random secret for Claude custom connector auth)
3. Deploy and verify `https://<your-mcp-host>/health` returns `"ok": true`.
4. Copy `https://<your-mcp-host>/mcp` into Vercel's `NEXT_PUBLIC_MCP_PUBLIC_URL` and redeploy Vercel so `/mcp-setup` displays the live URL.

### 3. Connect Claude to SpecLock
1. Open Claude &rarr; **Settings &rarr; Connectors &rarr; Add custom connector**.
2. Name: `SpecLock`
3. Remote MCP Server URL: `https://<your-mcp-host>/mcp`
4. Authentication / API Key Header: `Authorization: Bearer <MCP_BEARER_TOKEN>`

---

## Verification & Checks

```bash
npm run typecheck
npm run mcp:typecheck
npm run lint
npm test
npm run mcp:build
npm run build
```

With live `.env.local` and a running MCP server, run full database + MCP acceptance verification:
```bash
npx tsx scripts/verify-e2e.ts
```

---

## Troubleshooting

- **`401 Unauthorized` from `/mcp`:** Verify `MCP_BEARER_TOKEN` matches the `Authorization: Bearer ...` header in Claude's connector settings.
- **`ORDER_NOT_FOUND` or empty dashboard:** Ensure both `supabase/schema.sql` and `supabase/seed.sql` were executed in the same Supabase project referenced by both Vercel and the MCP server.
- **`PRODUCTION_BLOCKED` error:** Check whether a `Proposed` revision is still pending or if the order has not yet been approved via `/approve/[token]`.
