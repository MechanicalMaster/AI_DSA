import "dotenv/config";
import pg from "pg";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { assertDemoTarget, replayConfig } from "../src/server/config";
const config = replayConfig();
assertDemoTarget(config.DATABASE_URL);
if (config.MODE !== "replay")
  throw new Error("Sandbox reset requires replay mode.");
const resetIndex = process.argv.indexOf("--reset"),
  reset = resetIndex >= 0,
  name = reset
    ? process.argv[resetIndex + 1]
    : "creditos_test_" + randomBytes(8).toString("hex");
if (!/^creditos_test_[a-f0-9]{16}$/.test(name ?? ""))
  throw new Error("Only owned synthetic sandbox names are accepted.");
if (reset && !process.argv.includes("--confirm"))
  throw new Error(
    "Pass --confirm to reset an owned sandbox. The main demo database is never reset here.",
  );
const root = resolve(".private/demo-sandboxes"),
  folder = resolve(root, name);
await mkdir(folder, { recursive: true, mode: 0o700 });
const manifestPath = resolve(folder, "manifest.json");
const manifest = reset
  ? JSON.parse(await readFile(manifestPath, "utf8"))
  : { name, nonce: randomUUID(), createdAt: new Date().toISOString() };
if (manifest.name !== name || !/^[a-f0-9-]{36}$/.test(manifest.nonce ?? ""))
  throw new Error("Sandbox ownership record mismatch.");
const db = new pg.Client({ connectionString: config.DATABASE_URL });
await db.connect();
try {
  if (reset) {
    const owned = (
      await db.query(
        "SELECT shobj_description(oid,'pg_database') AS description FROM pg_database WHERE datname=$1",
        [name],
      )
    ).rows[0];
    if (
      owned?.description !==
      "CreditOS owned synthetic sandbox " + manifest.nonce
    )
      throw new Error("Sandbox database ownership could not be verified.");
    await db.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  }
  await db.query(`CREATE DATABASE "${name}"`);
  await db.query(
    `COMMENT ON DATABASE "${name}" IS 'CreditOS owned synthetic sandbox ${manifest.nonce}'`,
  );
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), {
    mode: 0o600,
  });
  if (reset)
    for (const child of ["storage", "extraction", "cam"])
      await rm(resolve(folder, child), { recursive: true, force: true });
  const url = new URL(config.DATABASE_URL);
  url.pathname = "/" + name;
  const env = {
    ...process.env,
    MODE: "replay",
    VOICE_MODE: "replay",
    DATABASE_URL: url.href,
    DIRECT_URL: url.href,
    APP_BASE_URL: "http://127.0.0.1:3320",
    SESSION_SECRET: randomBytes(32).toString("hex"),
    OTP_SECRET: randomBytes(32).toString("hex"),
    ADMIN_PASSWORD: randomBytes(32).toString("hex"),
    ANALYST_PASSWORD: randomBytes(32).toString("hex"),
    STORAGE_ROOT: resolve(folder, "storage"),
    REPLAY_EXTRACTION_DIR: resolve(folder, "extraction"),
    REPLAY_CAM_DIR: resolve(folder, "cam"),
    TEST_EMAIL_ALLOWLIST: "borrower@example.test,lender@example.test",
  };
  const path = resolve(folder, ".env");
  const keys = [
    "MODE",
    "VOICE_MODE",
    "DATABASE_URL",
    "DIRECT_URL",
    "APP_BASE_URL",
    "SESSION_SECRET",
    "OTP_SECRET",
    "ADMIN_PASSWORD",
    "ANALYST_PASSWORD",
    "STORAGE_ROOT",
    "REPLAY_EXTRACTION_DIR",
    "REPLAY_CAM_DIR",
    "TEST_EMAIL_ALLOWLIST",
  ];
  await writeFile(
    path,
    keys
      .map((k) => `${k}=${JSON.stringify(env[k as keyof typeof env])}`)
      .join("\n") + "\n",
    { mode: 0o600 },
  );
  for (const args of [["db:migrate"], ["db:seed"], ["db:seed"]]) {
    const result = spawnSync("pnpm", args, { env, encoding: "utf8" });
    if (result.status !== 0)
      throw new Error(
        "Sandbox " +
          args[0] +
          " failed; inspect local migration/seed configuration.",
      );
  }
  console.log(
    JSON.stringify(
      {
        sandbox: name,
        action: reset ? "RESET" : "CREATED",
        envFile: path,
        appUrl: env.APP_BASE_URL,
        web: `node --env-file=${path} node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3320`,
        worker: `node --env-file=${path} --import tsx src/worker.ts`,
        note: "Passwords are in the private env file. No keys, URLs containing credentials, or messages are printed. Configure a real scanner for interactive uploads.",
      },
      null,
      2,
    ),
  );
} finally {
  await db.end();
}
