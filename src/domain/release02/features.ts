import { z } from "zod";

const flag = z.enum(["true", "false"]).default("false").transform(value => value === "true");
const schema = z.object({
  DIY_CONVERSATION: flag,
  DIY_VOICE: flag,
  BORROWER_REALTIME_VOICE: flag,
  FIELD_COPILOT: flag,
  LENDER_V2: flag,
  INTELLIGENCE_02A: flag,
  BORROWER_UX_02: flag,
  REMINDER_EMAIL: flag,
});

/** Server-only rollout switches. These never authorize an actor or confer consent. */
export function release02Features(env: Record<string, string | undefined> = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Report names only; do not include configuration values in errors/logs.
    throw new Error("Invalid Release 02 flags: " + result.error.issues.map(i => i.path.join(".")).join(", "));
  }
  return result.data;
}
