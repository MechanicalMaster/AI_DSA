import "dotenv/config";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { preflight } from "./live-preflight.mjs";
if (process.env.MODE !== "replay")
  throw new Error(
    "Release regression uses replay only; live smoke is an explicit operator action.",
  );
const directory = resolve(
  ".private/release",
  new Date().toISOString().replaceAll(":", "-"),
);
mkdirSync(directory, { recursive: true });
function safeLog(text) {
  for (const key of [
    "LLM_API_KEY",
    "EMAIL_API_KEY",
    "EMAIL_WEBHOOK_SECRET",
    "VOICE_API_KEY",
    "SESSION_SECRET",
    "OTP_SECRET",
    "ADMIN_PASSWORD",
    "ANALYST_PASSWORD",
    "DATABASE_URL",
    "DIRECT_URL",
  ]) {
    const value = process.env[key];
    if (value && value.length >= 8) text = text.replaceAll(value, "[redacted]");
  }
  return text
    .replace(/\/invitations\/[A-Za-z0-9_-]{43}/g, "/invitations/[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/g, "Bearer [redacted]")
    .replace(/\b\d{6}\b/g, "[six-digit-value]");
}
const results = [];
for (const [label, command, args] of [
  ["fixture", "python3", ["fixtures/shree-electricals/verify.py"]],
  ["typecheck", "pnpm", ["typecheck"]],
  ["build", "pnpm", ["build"]],
  ["unit", "pnpm", ["test"]],
  ["browser", "pnpm", ["test:e2e"]],
  ["diff", "git", ["diff", "--check"]],
]) {
  const start = Date.now(),
    run = spawnSync(command, args, {
      encoding: "utf8",
      env: process.env,
      maxBuffer: 20 * 1024 * 1024,
    });
  writeFileSync(
    resolve(directory, label + ".log"),
    safeLog((run.stdout ?? "") + (run.stderr ?? "")),
  );
  results.push({
    check: label,
    status: run.status === 0 ? "PASS" : "FAIL",
    durationMs: Date.now() - start,
  });
  console.log(label + ": " + results.at(-1).status);
  if (run.status !== 0) break;
}
const report = {
  observedAt: new Date().toISOString(),
  commit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  workingTreeDirty: Boolean(
    execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim(),
  ),
  regression: results,
  live: preflight(process.env, "vs01-live"),
  releaseStatus: "NOT_RELEASED_LIVE",
  note: "Replay/injected adapters do not establish physical call, model exactness, or mailbox receipt.",
};
writeFileSync(
  resolve(directory, "report.json"),
  JSON.stringify(report, null, 2),
);
console.log("Evidence: " + resolve(directory, "report.json"));
if (results.some((r) => r.status !== "PASS")) process.exitCode = 1;
