import "dotenv/config";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { assertDemoTarget, replayConfig } from "../src/server/config";

const config = replayConfig();
assertDemoTarget(config.DATABASE_URL);
const name = "creditos_test_" + randomBytes(8).toString("hex");
const testUrl = new URL(config.DATABASE_URL);
testUrl.pathname = "/" + name;
const env = { ...process.env, DATABASE_URL: testUrl.href, APP_BASE_URL: "http://127.0.0.1:3319",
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
    run("worker");
    run("exec", "playwright", "test");
  } finally {
    await control.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  }
} finally {
  await control.end();
}
