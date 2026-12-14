import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SpecLockError } from "../workflow/errors";

let cachedAdminClient: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (cachedAdminClient) return cachedAdminClient;

  const url =
    process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

  if (!url || !serviceRoleKey) {
    throw new SpecLockError(
      "CONFIG_ERROR",
      "Supabase server configuration missing (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).",
      500
    );
  }

  cachedAdminClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return cachedAdminClient;
}
