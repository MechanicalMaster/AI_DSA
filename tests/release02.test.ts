import test from "node:test";
import assert from "node:assert/strict";
import { release02Features } from "../src/domain/release02/features";

test("Release 02 is opt-in and rejects ambiguous flag values without exposing them", () => {
  const disabled = { DIY_CONVERSATION: false, DIY_VOICE: false, BORROWER_REALTIME_VOICE: false, FIELD_COPILOT: false, LENDER_V2: false, INTELLIGENCE_02A: false, BORROWER_UX_02: false, REMINDER_EMAIL: false };
  assert.deepEqual(release02Features({}), disabled);
  assert.deepEqual(release02Features({ FIELD_COPILOT: "true" }), { ...disabled, FIELD_COPILOT: true });
  assert.deepEqual(release02Features({ INTELLIGENCE_02A: "true" }), { ...disabled, INTELLIGENCE_02A: true });
  for (const value of ["1", "yes", "TRUE", "", "sensitive-value"]) {
    assert.throws(() => release02Features({ LENDER_V2: value }), error =>
      error instanceof Error && error.message === "Invalid Release 02 flags: LENDER_V2");
  }
});
