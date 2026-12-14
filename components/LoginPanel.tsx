"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, ShieldCheck } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/database/supabase-browser";
import {
  DEMO_OPERATOR_EMAIL,
  DEMO_OPERATOR_PASSWORD,
} from "@/lib/database/demo-config";

export function LoginPanel({
  supabaseConfigured,
}: {
  supabaseConfigured: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState(DEMO_OPERATOR_EMAIL);
  const [password, setPassword] = useState(DEMO_OPERATOR_PASSWORD);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signInWithCredentials(targetEmail: string, targetPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        setError(
          "Supabase environment variables are not configured. Check NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
        );
        return;
      }

      const { error: authError } = await supabase.auth.signInWithPassword({
        email: targetEmail.trim(),
        password: targetPassword,
      });

      if (authError) {
        setError(authError.message);
        return;
      }

      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-12">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Lock className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              SpecLock Operator Sign In
            </h1>
            <p className="text-xs text-slate-500">
              Manufacturing revision &amp; approval control workspace
            </p>
          </div>
        </div>

        {!supabaseConfigured && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            Supabase environment variables are not configured in this runtime yet.
            Add <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code>,{" "}
            <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{" "}
            <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> to sign in.
          </div>
        )}

        <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Public Sandbox Demo Account
          </div>
          <p className="mb-2.5 text-[11px] leading-relaxed text-slate-600">
            This reviewer account grants access only to disposable demonstration
            work orders. Administrative database keys and MCP secrets are never
            exposed in the browser.
          </p>
          <div className="mb-3 grid grid-cols-1 gap-1 rounded border border-slate-200 bg-white px-2.5 py-2 font-mono text-[11px] text-slate-700">
            <div>
              <span className="text-slate-400">Email:</span> {DEMO_OPERATOR_EMAIL}
            </div>
            <div>
              <span className="text-slate-400">Pass:</span>{" "}
              {DEMO_OPERATOR_PASSWORD}
            </div>
          </div>
          <button
            type="button"
            disabled={loading || !supabaseConfigured}
            onClick={() =>
              signInWithCredentials(DEMO_OPERATOR_EMAIL, DEMO_OPERATOR_PASSWORD)
            }
            className="flex w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {loading ? "Signing in..." : "One-Click Demo Operator Login"}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void signInWithCredentials(email, password);
          }}
          className="space-y-3"
        >
          <div>
            <label
              htmlFor="login-email"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Operator Email
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !supabaseConfigured}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Sign In with Email &amp; Password
          </button>
        </form>
      </div>
    </div>
  );
}
