import "dotenv/config";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { railwayConfig } from "./railway-config.mjs";

railwayConfig();
if (process.env.DATABASE_PROVIDER !== "supabase") throw new Error("Supabase-only deployment initialization.");
// This intentionally operates only on a dedicated demo project's public schema.
// No Supabase API/anon/service-role key is used by this application.
const db = new pg.Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, connectionTimeoutMillis: 15_000 });
try {
  await db.connect();
  await db.query(await readFile(new URL("../deploy/supabase-lockdown.sql", import.meta.url), "utf8"));
  console.log("Dedicated Supabase demo: public Data API roles have no application object privileges.");
} finally {
  await db.end();
}
