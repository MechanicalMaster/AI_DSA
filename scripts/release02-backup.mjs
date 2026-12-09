import "dotenv/config";
import pg from "pg";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, openSync, closeSync, copyFileSync } from "node:fs";
import { resolve, dirname, sep } from "node:path";
import { spawnSync } from "node:child_process";

// Local demo only. This command never migrates the live database or dispatches jobs.
const url = new URL(process.env.DATABASE_URL);
if (url.hostname !== "127.0.0.1" || url.port !== "55432" || url.pathname !== "/creditos_demo" || url.username !== "creditos" || url.search || url.hash)
  throw new Error("Backup drill requires the existing loopback CreditOS demo database.");
const docker = "/Applications/Docker.app/Contents/Resources/bin/docker";
const container = "creditos-vs01-postgres-1";
const destination = resolve(".private/backups", "r02-t01-" + new Date().toISOString().replaceAll(":", "-"));
mkdirSync(destination, { recursive: true, mode: 0o700 });
const source = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
const temporary = "creditos_test_" + randomBytes(8).toString("hex");
const testUrl = new URL(url); testUrl.pathname = "/" + temporary;
const restored = new pg.Client({ connectionString: testUrl.href });
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
let created = false, restoredConnected = false;
function run(command, args, { input, output, env = process.env } = {}) {
  const log = openSync(resolve(destination, "operations.log"), "a", 0o600);
  try {
    const result = spawnSync(command, args, { env, stdio: [input ?? "ignore", output ?? log, log] });
    if (result.status !== 0) throw new Error("Backup drill subprocess failed; inspect private operations.log.");
  } finally { closeSync(log); }
}
async function fingerprint(client, tables) {
  const result = {};
  for (const table of tables) {
    if (!/^[a-z_]+$/.test(table)) throw new Error("Unexpected table identifier.");
    const rows = (await client.query(`SELECT to_jsonb(t)::text AS value FROM "${table}" t ORDER BY to_jsonb(t)::text`)).rows;
    result[table] = { rows: rows.length, sha256: hash(rows.map(row => row.value).join("\n")) };
  }
  return result;
}
try {
  await source.connect();
  await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const snapshot = (await source.query("SELECT pg_export_snapshot() AS snapshot")).rows[0].snapshot;
  const tables = (await source.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations' ORDER BY tablename")).rows.map(row => row.tablename);
  const before = await fingerprint(source, tables);
  const dumpPath = resolve(destination, "database.dump"), out = openSync(dumpPath, "wx", 0o600);
  try { run(docker, ["exec", container, "pg_dump", "-U", "creditos", "-d", "creditos_demo", "-Fc", "--snapshot=" + snapshot], { output: out }); }
  finally { closeSync(out); }
  const packageObjects = tables.includes("lender_packages")
    ? " UNION SELECT object_key,sha256 FROM lender_packages WHERE sha256 IS NOT NULL" : "";
  const objects = (await source.query("SELECT object_key,sha256 FROM documents UNION SELECT object_key,sha256 FROM cams WHERE object_key IS NOT NULL AND sha256 IS NOT NULL" + packageObjects)).rows;
  const storage = resolve(process.env.STORAGE_ROOT || ".private");
  const copied = new Set();
  for (const object of objects) {
    if (typeof object.object_key !== "string" || object.object_key.includes("..") || object.object_key.startsWith("/")) throw new Error("Unsafe stored object key.");
    const path = resolve(storage, object.object_key);
    if (!path.startsWith(storage + sep)) throw new Error("Stored object escapes private storage.");
    if (hash(readFileSync(path)) !== object.sha256) throw new Error("Stored object hash mismatch; backup is not verified.");
    const target = resolve(destination, "objects", object.object_key);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    copyFileSync(path, target);
    if (hash(readFileSync(target)) !== object.sha256) throw new Error("Backup object hash mismatch.");
    copied.add(object.object_key);
  }
  await source.query("COMMIT");
  await source.query(`CREATE DATABASE "${temporary}"`); created = true;
  const input = openSync(dumpPath, "r");
  try { run(docker, ["exec", "-i", container, "pg_restore", "-U", "creditos", "-d", temporary, "--no-owner", "--no-privileges", "--exit-on-error"], { input }); }
  finally { closeSync(input); }
  await restored.connect(); restoredConnected = true;
  const restoredBefore = await fingerprint(restored, tables);
  if (JSON.stringify(before) !== JSON.stringify(restoredBefore)) throw new Error("Restored legacy data does not match backup.");
  const env = { ...process.env, DATABASE_URL: testUrl.href, DIRECT_URL: testUrl.href, MODE: "replay" };
  run("pnpm", ["db:migrate"], { env });
  run("pnpm", ["db:migrate"], { env }); // Reapplication must not backfill twice.
  const after = await fingerprint(restored, tables);
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("Migration changed legacy data.");
  const consentCount = Number((await restored.query("SELECT count(*) AS n FROM release_consent_events")).rows[0].n);
  if (consentCount !== (before.release_consent_events?.rows ?? 0)) throw new Error("Migration changed release consent.");
  const unmapped = Number((await restored.query(`SELECT count(*) AS n FROM evidence e WHERE e.source_kind='INTERACTION'
    AND (EXISTS(SELECT 1 FROM borrower_messages b WHERE b.id=e.source_id AND b.application_id=e.application_id)
      OR EXISTS(SELECT 1 FROM meeting_entries m WHERE m.id=e.source_id AND m.application_id=e.application_id AND m.kind IN ('NOTE','TRANSCRIPT')))
    AND NOT EXISTS(SELECT 1 FROM interaction_evidence_sources s WHERE s.evidence_id=e.id)`)).rows[0].n);
  if (unmapped !== 0) throw new Error("Legacy source backfill incomplete.");
  const report = { observedAt: new Date().toISOString(), status: "PASS", liveMigrated: false, restoreVerified: true, migrationsAppliedTwice: true,
    legacyTablesUnchanged: tables.length, objectsVerified: copied.size, dumpSha256: hash(readFileSync(dumpPath)), before, after, consentCount, unmapped };
  writeFileSync(resolve(destination, "report.json"), JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(`PASS: backup, restore and migration dry run; ${tables.length} legacy tables unchanged, ${copied.size} objects verified.`);
  console.log("Private evidence: " + resolve(destination, "report.json"));
} catch (error) {
  // Never print raw database/provider exceptions or configuration values.
  console.error("Backup drill failed; live database was not migrated. Check private evidence and local service availability.");
  process.exitCode = 1;
} finally {
  if (restoredConnected) await restored.end();
  await source.query("ROLLBACK").catch(() => {});
  if (created) await source.query(`DROP DATABASE "${temporary}" WITH (FORCE)`);
  await source.end();
}
