import test from "node:test";
import assert from "node:assert/strict";
import { railwayConfig } from "../scripts/railway-config.mjs";
import { migrationUrl } from "../scripts/migration-url.mjs";

const env = () => ({
  DEPLOYMENT_TARGET: "railway-demo", MODE: "replay", VOICE_MODE: "replay",
  APP_BASE_URL: "https://creditos-demo.up.railway.app", DATABASE_URL: "postgresql://user:password@postgres.railway.internal:5432/railway",
  SESSION_SECRET: "a".repeat(64), OTP_SECRET: "b".repeat(64), ADMIN_PASSWORD: "c".repeat(64), ANALYST_PASSWORD: "d".repeat(64),
  RAILWAY_VOLUME_MOUNT_PATH: "/data", STORAGE_ROOT: "/data/private", REPLAY_EXTRACTION_DIR: "/data/replay/extraction",
  REPLAY_CAM_DIR: "/data/replay/cam", WORKER_HEARTBEAT_PATH: "/tmp/creditos-worker-heartbeat.json",
});

test("Supabase demo requires a dedicated project, verified TLS and session-mode migrations", () => {
  const url = "postgresql://postgres.project:encoded-password@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=verify-full";
  const base = { ...env(), DATABASE_PROVIDER: "supabase", SUPABASE_DEDICATED_DEMO: "1", DATABASE_URL: url, DIRECT_URL: url };
  assert.equal(railwayConfig(base).port, 3000);
  for (const patch of [
    { SUPABASE_DEDICATED_DEMO: "0" },
    { DATABASE_PROVIDER: "postgres" },
    { DATABASE_URL: url.replace(":5432/", ":6543/") },
    { DIRECT_URL: url.replace(":5432/", ":6543/") },
    { DATABASE_URL: url.replace("verify-full", "disable") },
    { DIRECT_URL: url.replace("verify-full", "require") },
    { DIRECT_URL: url.replace("aws-0-ap-south-1", "different-project") },
    { DATABASE_URL: url.replace(".pooler.supabase.com", ".pooler.supabase.com.attacker.test") },
  ]) assert.throws(() => railwayConfig({ ...base, ...patch }));
});

test("migration TLS translation never silently downgrades node-postgres verify-full to preferred TLS", () => {
  const raw = "postgresql://postgres.project:encoded%40password@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=%2Fdata%2Fca.pem";
  const translated = new URL(migrationUrl(raw)!);
  assert.equal(translated.searchParams.get("sslmode"), "require");
  assert.equal(translated.searchParams.get("sslaccept"), "strict");
  assert.equal(translated.searchParams.get("sslcert"), "/data/ca.pem");
  assert.equal(translated.password, "encoded%40password");
  assert.equal(new URL(raw).searchParams.get("sslmode"), "verify-full");
  assert.equal(migrationUrl(env().DATABASE_URL), env().DATABASE_URL);
  assert.equal(migrationUrl(undefined), undefined);
});
test("hosted replay boots without provider credentials but rejects unsafe origin, secrets and ephemeral storage", () => {
  assert.deepEqual(railwayConfig(env()), { port: 3000, bootstrap: false });
  assert.doesNotThrow(() => railwayConfig({ ...env(), ADMIN_PASSWORD: "demo", ANALYST_PASSWORD: "demo" }));
  for (const patch of [
    { APP_BASE_URL: "http://localhost:3000" }, { APP_BASE_URL: "https://demo.example/borrower" },
    { SESSION_SECRET: "short" }, { OTP_SECRET: "a".repeat(64) },
    { RAILWAY_VOLUME_MOUNT_PATH: "" }, { STORAGE_ROOT: "/app/public" },
    { DATABASE_URL: "https://example.test" }, { PORT: "0" }, { PORT: "3000;sh" },
    { DEMO_BOOTSTRAP: "yes" }, { MODE: "typo" }, { VOICE_MODE: "live" }, { MODE: "live" },
  ]) assert.throws(() => railwayConfig({ ...env(), ...patch }));
  assert.equal(railwayConfig({ ...env(), DEMO_BOOTSTRAP: "1", PORT: "8080" }).bootstrap, true);
  assert.equal(railwayConfig({ ...env(), PORT: "8080" }).port, 8080);
});
