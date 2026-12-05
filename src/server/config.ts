import { z } from "zod";

const schema = z.object({
  MODE: z.enum(["replay","live"]).default("replay"),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  APP_BASE_URL: z.url(),
  DATABASE_URL: z.url().regex(/^postgres(?:ql)?:\/\//),
  SESSION_SECRET: z.string().min(32),
  OTP_SECRET: z.string().min(32),
  ADMIN_PASSWORD: z.string().min(32),
  ANALYST_PASSWORD: z.string().min(32),
}).refine(e => e.MODE !== "live" || Boolean(e.LLM_API_KEY && e.LLM_MODEL), { path: ["LLM_API_KEY"], message: "Live extraction requires key and model" }).refine(e => e.ADMIN_PASSWORD !== e.ANALYST_PASSWORD, {
  path: ["ANALYST_PASSWORD"], message: "Use separate staff credentials",
});

export function replayConfig(env: Record<string, string | undefined> = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map(i => i.path.join(".")).join(", ");
    throw new Error(`Invalid replay configuration: ${fields}`);
  }
  return result.data;
}

export function assertDemoTarget(rawUrl: string) {
  const url = new URL(rawUrl);
  const expectedDb = /^\/(creditos_demo|creditos_test_[a-f0-9]{16})$/;
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      url.hostname !== "127.0.0.1" ||
      !(url.port === "55432" || (url.port === "55433" && /^\/creditos_test_[a-f0-9]{16}$/.test(url.pathname))) ||
      url.username !== "creditos" || !expectedDb.test(url.pathname) ||
      url.search || url.hash) {
    throw new Error("Staff seed/reset requires the local CreditOS demo or isolated test database.");
  }
}
