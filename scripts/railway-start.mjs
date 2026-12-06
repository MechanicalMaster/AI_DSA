import { spawn } from "node:child_process";
import { writeFile, rename, rm } from "node:fs/promises";
import { railwayConfig } from "./railway-config.mjs";

const children = new Set();
let stopping = false;
let exitCode = 0;
let killTimer;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  for (const child of children) child.kill("SIGTERM");
  killTimer = setTimeout(() => {
    for (const child of children) child.kill("SIGKILL");
  }, 20_000);
  killTimer.unref();
  void rm(process.env.WORKER_HEARTBEAT_PATH, { force: true });
}
process.on("SIGTERM", () => stop());
process.on("SIGINT", () => stop());
function launch(command, args, options = {}, essential = true) {
  if (stopping) throw new Error("Deployment is stopping.");
  const child = spawn(command, args, { stdio: "inherit", ...options });
  children.add(child);
  child.once("error", () => {
    children.delete(child);
    console.error("Deployment child process could not start.");
    if (essential) stop(1);
    if (stopping && children.size === 0) process.exit(exitCode);
  });
  child.once("exit", () => {
    children.delete(child);
    if (!stopping && essential) {
      console.error("A required deployment process stopped; restarting the service is required.");
      stop(1);
    }
    if (stopping && children.size === 0) process.exit(exitCode);
  });
  return child;
}
async function run(command, args) {
  await new Promise((resolve, reject) => {
    const child = launch(command, args, {}, false);
    child.once("error", reject);
    child.once("exit", code => code === 0 ? resolve() : reject(new Error("Deployment initialization failed.")));
  });
}
try {
  const config = railwayConfig();
  process.env.MODE ??= "replay";
  process.env.VOICE_MODE ??= "replay";
  await rm(process.env.WORKER_HEARTBEAT_PATH, { force: true });
  await run("pnpm", ["db:migrate"]);
  if (process.env.DATABASE_PROVIDER === "supabase")
    await run("pnpm", ["exec", "tsx", "scripts/supabase-lockdown.ts"]);
  if (config.bootstrap) await run("pnpm", ["exec", "tsx", "scripts/railway-bootstrap.ts"]);
  // Definitions persist on the volume, not in the image. Scanner/CDN failures never
  // bypass quarantine; uploads remain blocked until definitions are available.
  const scanner = launch("freshclam", ["--config-file=/app/deploy/freshclam.conf", "--daemon", "--foreground"], {}, false);
  scanner.once("exit", () => console.error("Scanner updater stopped. Check definitions before processing uploads."));
  const worker = launch(process.execPath, ["--import", "tsx", "src/worker.ts"], { stdio: ["ignore", "inherit", "inherit", "ipc"] });
  worker.on("message", message => {
    if (!stopping && message?.type === "worker-heartbeat")
      void writeFile(process.env.WORKER_HEARTBEAT_PATH + ".tmp", JSON.stringify({ at: Date.now() }), { mode: 0o600 })
        .then(() => rename(process.env.WORKER_HEARTBEAT_PATH + ".tmp", process.env.WORKER_HEARTBEAT_PATH))
        .catch(() => stop(1));
  });
  launch(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", String(config.port)]);
} catch {
  console.error("Deployment startup failed. Check required variables, mounted volume and migration/bootstrap logs.");
  stop(1);
  if (children.size === 0) process.exit(1);
}
