import test from "node:test";
import assert from "node:assert/strict";
import { preflight } from "../scripts/live-preflight.mjs";
test("live preflight reports missing prerequisites without exposing values or claiming live success", () => {
  const empty = preflight({} as NodeJS.ProcessEnv);
  assert.equal(empty.status, "BLOCKED");
  const env = {
    LLM_API_KEY: "private-test-value",
    VOICE_REALTIME_MODEL: "configured-model",
    VOICE_MODE: "live",
    APP_BASE_URL: "http://127.0.0.1:3000",
  };
  const web = preflight(env);
  assert.equal(web.status, "READY_FOR_OPERATOR_SMOKE");
  assert.equal(JSON.stringify(web).includes("private-test-value"), false);
  assert.equal(preflight(env, "vs01-live").status, "BLOCKED");
  assert.match(web.evidence, /No call/);
});
