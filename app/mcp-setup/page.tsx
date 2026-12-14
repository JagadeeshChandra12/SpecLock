import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { createSupabaseServerClient } from "@/lib/database/supabase-server";

export const dynamic = "force-dynamic";

const MCP_TOOLS = [
  {
    name: "create_work_order",
    description:
      "Validates and creates a new Draft work order, immutable Revision 1 snapshot, and initial audit log.",
  },
  {
    name: "get_order",
    description:
      "Retrieves order details, applied specification, latest pending proposal, approval state, and recent audit logs (never exposes approval tokens).",
  },
  {
    name: "propose_revision",
    description:
      "Accepts partial spec updates by order ID or code, computes a deterministic diff against the applied spec, supersedes any prior pending proposal, and sets status to Awaiting Approval.",
  },
  {
    name: "compare_revisions",
    description:
      "Compares two revision numbers or compares the currently applied spec against the latest pending proposal.",
  },
  {
    name: "get_approval_status",
    description:
      "Returns active/approved revision numbers, pending proposal summary, and whether production release is currently permitted.",
  },
  {
    name: "approve_revision",
    description:
      "Atomically approves the latest pending proposal when given the exact order, revision number, and valid customer approval token.",
  },
];

export default async function McpSetupPage() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = supabase ? await supabase.auth.getUser() : { data: { user: null } };

  const configuredMcpUrl = process.env.NEXT_PUBLIC_MCP_PUBLIC_URL?.trim() || "";
  const isConfigured = Boolean(configuredMcpUrl);

  return (
    <div className="min-h-screen bg-slate-50">
      <TopNav operatorEmail={user?.email ?? null} />
      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div>
          <Link
            href="/"
            className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Work Orders
          </Link>
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Terminal className="h-4 w-4" />
            </span>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                Claude Remote MCP Connection Guide
              </h1>
              <p className="text-xs text-slate-500">
                Connect Claude directly to SpecLock over Streamable HTTP (no AI
                runtime inside SpecLock).
              </p>
            </div>
          </div>
        </div>

        {/* Live Endpoint Card */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-semibold text-slate-900">
            Configured Streamable HTTP MCP Endpoint
          </h2>

          {isConfigured ? (
            <div className="mt-3 flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Remote Endpoint Configured
              </div>
              <code className="break-all rounded border border-emerald-200 bg-white px-3 py-2 font-mono text-xs text-slate-900">
                {configuredMcpUrl}
              </code>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Public MCP URL Not Yet Configured
              </div>
              <p>
                Set <code className="font-mono">NEXT_PUBLIC_MCP_PUBLIC_URL</code>{" "}
                in your Vercel environment variables (e.g.,{" "}
                <code className="font-mono">
                  https://speclock-mcp.up.railway.app/mcp
                </code>
                ) once the standalone Node.js MCP service in{" "}
                <code className="font-mono">mcp-server/</code> is deployed.
              </p>
            </div>
          )}
        </section>

        {/* Step-by-Step Claude Custom Connector Setup */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-semibold text-slate-900">
            Connecting via Claude Custom Connectors (Remote Streamable HTTP)
          </h2>
          <ol className="mt-3 list-decimal space-y-2.5 pl-5 text-xs leading-relaxed text-slate-700">
            <li>
              Open Claude (web or desktop) and navigate to{" "}
              <strong>Settings &rarr; Connectors &rarr; Add custom connector</strong>.
            </li>
            <li>
              Enter <strong>SpecLock</strong> as the connector name and paste
              your deployed public HTTPS Streamable HTTP URL (ending in{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">
                /mcp
              </code>
              ).
            </li>
            <li>
              Configure authentication with the{" "}
              <strong>Reviewer Demo Bearer Token</strong> (configured on the
              MCP server via{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">
                MCP_BEARER_TOKEN
              </code>{" "}
              and sent as{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">
                Authorization: Bearer &lt;token&gt;
              </code>
              ).
            </li>
            <li>
              Save the connector and verify the 6 SpecLock tools appear in the
              Claude chat tools menu.
            </li>
          </ol>

          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Security &amp; Public Demo Limitations
            </div>
            <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-600">
              <li>
                The demo bearer token grants access strictly to disposable
                sandbox demonstration orders—never administrative database keys.
              </li>
              <li>
                Database secrets (<code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code>)
                remain strictly server-side and are never included in browser
                bundles or connection guides.
              </li>
              <li>
                Rate limiting and strict Zod + PostgreSQL validation are
                enforced on every MCP request.
              </li>
            </ul>
          </div>
        </section>

        {/* Sample Prompts */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-semibold text-slate-900">
            Demo Prompts &amp; Expected Behavior
          </h2>

          <div className="mt-3 space-y-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                1. Create a Work Order
              </div>
              <p className="mt-1 font-mono text-xs text-slate-900">
                &ldquo;Create a work order for 20 black PETG mounting brackets,
                width 40 mm, for customer Northstar.&rdquo;
              </p>
              <p className="mt-1.5 text-[11px] text-slate-600">
                Expected: Claude calls{" "}
                <code className="font-mono">create_work_order</code> and
                SpecLock persists a real <code className="font-mono">Draft</code>{" "}
                order (e.g. <code className="font-mono">BR-105</code>), immutable
                Revision 1 snapshot, and <code className="font-mono">order_created</code>{" "}
                audit entry.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                2. Propose a Specification Change
              </div>
              <p className="mt-1 font-mono text-xs text-slate-900">
                &ldquo;Propose changing the width on BR-105 from 40 mm to 45 mm
                while leaving other fields unchanged.&rdquo;
              </p>
              <p className="mt-1.5 text-[11px] text-slate-600">
                Expected: Claude calls{" "}
                <code className="font-mono">propose_revision</code>. SpecLock
                stores a new <code className="font-mono">Proposed</code>{" "}
                snapshot with field-level diff, sets status to{" "}
                <code className="font-mono">Awaiting Approval</code>, and keeps
                the currently applied width (40 mm) unchanged until customer
                approval.
              </p>
            </div>
          </div>
        </section>

        {/* Registered MCP Tools */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center gap-2">
            <Wrench className="h-4 w-4 text-slate-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Registered SpecLock MCP Tools (6)
            </h2>
          </div>

          <div className="divide-y divide-slate-100">
            {MCP_TOOLS.map((tool) => (
              <div key={tool.name} className="py-2.5">
                <div className="font-mono text-xs font-semibold text-slate-900">
                  {tool.name}
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  {tool.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
