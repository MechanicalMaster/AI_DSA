import assert from "node:assert/strict";
import test from "node:test";
import { assertDemoTarget, replayConfig } from "../src/server/config";

const local = "postgresql://creditos@127.0.0.1:55432/creditos_demo";
test("seed and reset only target the dedicated loopback database", () => {
  assert.doesNotThrow(() => assertDemoTarget(local));
  for (const url of [local.replace("127.0.0.1", "remote.example"), local.replace("55432", "5432"),
    local.replace("creditos_demo", "postgres"), local + "?host=remote.example"]) {
    assert.throws(() => assertDemoTarget(url));
  }
});

test("staff passwords have no length or uniqueness policy; live mode still needs model configuration", () => {
  const env = { APP_BASE_URL: "http://127.0.0.1:3000", DATABASE_URL: local,
    SESSION_SECRET: "s".repeat(32), OTP_SECRET: "o".repeat(32),
    ADMIN_PASSWORD: "a".repeat(32), ANALYST_PASSWORD: "b".repeat(32) };
  assert.equal(replayConfig(env).MODE, "replay");
  assert.throws(() => replayConfig({ ...env, MODE: "live" }));
  assert.equal(replayConfig({ ...env, ADMIN_PASSWORD: "demo", ANALYST_PASSWORD: "demo" }).ADMIN_PASSWORD, "demo");
  assert.equal(replayConfig({ ...env, ADMIN_PASSWORD: " x " }).ADMIN_PASSWORD, " x ");
});
