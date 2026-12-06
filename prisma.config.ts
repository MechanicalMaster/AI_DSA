import "dotenv/config";
import { defineConfig } from "prisma/config";
import { migrationUrl } from "./scripts/migration-url.mjs";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Runtime keeps DATABASE_URL; migration/admin traffic may use a separate
  // session-mode/direct connection (never Supavisor transaction mode).
  datasource: { url: migrationUrl(process.env.DIRECT_URL || process.env.DATABASE_URL) },
});
