import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadLocalEnv() {
  for (const filename of [".env.local", ".env"]) {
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

async function main() {
  loadLocalEnv();

  const url =
    process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const demoEmail =
    process.env.DEMO_OPERATOR_EMAIL ??
    process.env.NEXT_PUBLIC_DEMO_EMAIL ??
    "demo@speclock.app";
  const demoPassword =
    process.env.DEMO_OPERATOR_PASSWORD ??
    process.env.NEXT_PUBLIC_DEMO_PASSWORD ??
    "";

  if (!url || !serviceRoleKey) {
    console.error(
      "Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY."
    );
    process.exit(1);
  }

  if (!demoPassword) {
    console.error(
      "Missing DEMO_OPERATOR_PASSWORD (or NEXT_PUBLIC_DEMO_PASSWORD)."
    );
    process.exit(1);
  }

  const admin = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  // 1. Ensure sandbox demo operator user exists in Supabase Auth
  const { data: usersData, error: listErr } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 100,
  });
  if (listErr) {
    throw new Error(`Failed to list Supabase Auth users: ${listErr.message}`);
  }

  const existingUser = usersData.users.find(
    (u) => u.email?.toLowerCase() === demoEmail.toLowerCase()
  );

  if (existingUser) {
    const { error: updateErr } = await admin.auth.admin.updateUserById(
      existingUser.id,
      {
        password: demoPassword,
        email_confirm: true,
        user_metadata: { role: "demo_operator" },
      }
    );
    if (updateErr) {
      throw new Error(`Failed to update demo operator: ${updateErr.message}`);
    }
    console.log(`Demo operator account verified/updated: ${demoEmail}`);
  } else {
    const { error: createErr } = await admin.auth.admin.createUser({
      email: demoEmail,
      password: demoPassword,
      email_confirm: true,
      user_metadata: { role: "demo_operator" },
    });
    if (createErr) {
      throw new Error(`Failed to create demo operator: ${createErr.message}`);
    }
    console.log(`Demo operator account created: ${demoEmail}`);
  }

  // 2. Verify schema & seeded orders exist
  const { data: orders, error: ordersErr } = await admin
    .from("orders")
    .select("order_code, status")
    .order("order_code", { ascending: true });

  if (ordersErr) {
    console.warn(
      `Could not query orders table yet (${ordersErr.message}). Make sure you executed supabase/schema.sql and supabase/seed.sql in the Supabase SQL Editor.`
    );
    process.exit(1);
  }

  console.log(
    `Verified ${orders.length} work orders in database:`,
    orders.map((o) => `${o.order_code} (${o.status})`).join(", ")
  );
}

main().catch((err) => {
  console.error("Seed script failed:", err);
  process.exit(1);
});
