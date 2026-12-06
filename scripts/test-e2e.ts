import "dotenv/config";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { assertDemoTarget, replayConfig } from "../src/server/config";

const config = replayConfig();
assertDemoTarget(config.DATABASE_URL);
const name = "creditos_test_" + randomBytes(8).toString("hex");
const testUrl = new URL(config.DATABASE_URL);
testUrl.pathname = "/" + name;
const storage = await mkdtemp(join(tmpdir(), "creditos-test-"));
const env = { ...process.env, DATABASE_URL: testUrl.href, DIRECT_URL: testUrl.href, STORAGE_ROOT: storage, REPLAY_EXTRACTION_DIR: join(storage,"replay"), MODE: "replay", VOICE_MODE: "replay", APP_BASE_URL: "http://127.0.0.1:3319",
  TEST_EMAIL_ALLOWLIST: "lender@example.test,borrower@example.test",
  ADMIN_PASSWORD: randomBytes(32).toString("hex"), ANALYST_PASSWORD: randomBytes(32).toString("hex") };
const control = new pg.Client({ connectionString: config.DATABASE_URL });
function run(...args: string[]) {
  const result = spawnSync("pnpm", args, { env, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`Failed: pnpm ${args.join(" ")}`);
}
await control.connect();
try {
  await control.query(`CREATE DATABASE "${name}"`);
  try {
    run("db:migrate");
    run("db:seed");
    run("db:seed");
    run("worker", "--once");
    run("exec", "playwright", "test",...process.argv.slice(2));
  } finally {
    await control.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  }
} finally {
  await control.end();
  await rm(storage, { recursive: true, force: true });
}
