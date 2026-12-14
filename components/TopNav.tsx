"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Lock, LogOut, Terminal } from "lucide-react";
import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/database/supabase-browser";

export function TopNav({
  operatorEmail,
}: {
  operatorEmail?: string | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      router.push("/");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-slate-900 focus:outline-none"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-slate-900 text-white">
              <Lock className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <span className="text-sm font-semibold tracking-tight">
                SpecLock
              </span>
              <span className="hidden text-[11px] font-medium text-slate-500 sm:block">
                Revision &amp; Approval Control
              </span>
            </div>
          </Link>

          <nav aria-label="Primary" className="flex items-center gap-1">
            <Link
              href="/"
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                pathname === "/" || pathname.startsWith("/orders")
                  ? "bg-slate-100 text-slate-900"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              Work Orders
            </Link>
            <Link
              href="/mcp-setup"
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                pathname === "/mcp-setup"
                  ? "bg-slate-100 text-slate-900"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              MCP Setup
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {operatorEmail ? (
            <>
              <div className="hidden items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 sm:flex">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span className="font-mono text-[11px]">{operatorEmail}</span>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                {signingOut ? "Signing out..." : "Sign out"}
              </button>
            </>
          ) : (
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
              Sandbox Operator Access
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
