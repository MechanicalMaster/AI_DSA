// Isolated Docker deployment smoke. Never reads .env or connects to the local demo DB.
import assert from "node:assert/strict";
import { randomBytes, createHmac } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const suffix = randomBytes(6).toString("hex"), prefix = "creditos-smoke-" + suffix;
const app = prefix + "-app", postgres = prefix + "-db", network = prefix + "-net", volume = prefix + "-files";
const directory = await mkdtemp(join(tmpdir(), prefix));
const secrets = Object.fromEntries(["SESSION_SECRET", "OTP_SECRET", "ADMIN_PASSWORD", "ANALYST_PASSWORD", "POSTGRES_PASSWORD"].map(key => [key, randomBytes(32).toString("hex")]));
function docker(args, input) {
  const result = spawnSync("docker", args, { encoding: "utf8", input, timeout: 120_000 });
  if (result.status !== 0) throw new Error("Docker smoke command failed: " + args.slice(0, 2).join(" "));
  return result.stdout.trim();
}
async function waitFor(check, label) {
  for (let i = 0; i < 90; i++) {
    try { if (await check()) return; } catch { /* service still starting */ }
    await delay(1000);
  }
  throw new Error("Timed out waiting for " + label);
}
let base;
function start() {
  docker(["run", "-d", "--name", app, "--network", network, "--env-file", join(directory, "app.env"),
    "--mount", `type=volume,source=${volume},target=/data`, "-p", "127.0.0.1::8080", "creditos-railway:demo"]);
  base = "http://" + docker(["port", app, "8080/tcp"]);
}
try {
  await writeFile(join(directory, "db.env"), `POSTGRES_USER=creditos\nPOSTGRES_DB=railway\nPOSTGRES_PASSWORD=${secrets.POSTGRES_PASSWORD}\n`, { mode: 0o600 });
  const env = { ...secrets, DATABASE_PROVIDER: "postgres", DATABASE_URL: `postgresql://creditos:${secrets.POSTGRES_PASSWORD}@${postgres}:5432/railway`,
    APP_BASE_URL: "https://demo.example.test", PORT: "8080", MODE: "replay", VOICE_MODE: "replay", DEMO_BOOTSTRAP: "1",
    RAILWAY_VOLUME_MOUNT_PATH: "/data", TEST_EMAIL_ALLOWLIST: "borrower@example.test,lender@example.test" };
  await writeFile(join(directory, "app.env"), Object.entries(env).filter(([key]) => key !== "POSTGRES_PASSWORD").map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
  docker(["network", "create", network]);
  docker(["volume", "create", volume]);
  docker(["run", "-d", "--name", postgres, "--network", network, "--env-file", join(directory, "db.env"), "postgres:17-alpine@sha256:b0f9560a2de083e2cc7382e75f808c7381a32852a7ec49117deedb300e552b24"]);
  await waitFor(() => {
    const result = spawnSync("docker", ["exec", postgres, "pg_isready", "-U", "creditos", "-d", "railway"]);
    return result.status === 0;
  }, "isolated Postgres");
  start();
  await waitFor(async () => (await fetch(base + "/api/health")).status === 200, "database, web and worker readiness");
  assert.equal(docker(["exec", app, "gosu", "node", "id", "-u"]), "1000");
  assert.equal(docker(["exec", app, "node", "-e", "const fs=require('fs');for(const p of ['.env','.env.railway.example','.private','fixtures/shree-electricals/expected-results.json'])if(fs.existsSync(p))process.exit(1)"]), "");
  const html = await (await fetch(base)).text(), css = html.match(/href="([^" ]+\.css)"/);
  assert.ok(css, "sign-in must reference CSS");
  assert.equal((await fetch(new URL(css[1], base))).status, 200);
  // Native Prisma must enforce TLS, rather than silently treating verify-full
  // as its default "prefer" against this deliberately non-TLS test database.
  docker(["exec", "-u", "node", app, "node", "--input-type=module", "-e", "import {spawnSync} from 'node:child_process';const r=spawnSync('pnpm',['exec','prisma','migrate','status'],{env:{...process.env,DIRECT_URL:process.env.DATABASE_URL+'?sslmode=verify-full'},encoding:'utf8'});if(r.status===0)process.exit(1);"]);
  const ticket = `demo-admin.${Date.now() + 600_000}`;
  const cookie = "staff=" + ticket + "." + createHmac("sha256", secrets.SESSION_SECRET).update(ticket).digest("hex");
  for (const [origin, status] of [["https://demo.example.test", 200], ["https://untrusted.example", 403]]) {
    const form = new FormData();
    form.set("file", new File([await readFile("fixtures/shree-electricals/leads.xlsx")], "leads.xlsx"));
    const response = await fetch(base + "/api/leads/import/preview", { method: "POST", headers: { Origin: origin, Cookie: cookie }, body: form });
    assert.equal(response.status, status, "exact configured public origin must be enforced");
  }
  // Chromium must launch as the same unprivileged user used by the worker.
  docker(["exec", "-u", "node", app, "node", "--input-type=module", "-e", "import {chromium} from 'playwright';const b=await chromium.launch({channel:'chromium'});const p=await b.newPage();await p.setContent('<h1>SYNTHETIC DEPLOYMENT CHECK</h1>');const pdf=await p.pdf();if(pdf.subarray(0,5).toString()!=='%PDF-')process.exit(1);await b.close();"]);
  docker(["exec", "-u", "node", app, "node", "-e", "require('fs').writeFileSync('/data/private/persistence-probe','synthetic')"]);
  docker(["stop", "--time", "30", app]);
  docker(["rm", app]);
  start();
  await waitFor(async () => (await fetch(base + "/api/health")).status === 200, "redeployment readiness");
  assert.equal(docker(["exec", "-u", "node", app, "node", "-e", "process.stdout.write(require('fs').readFileSync('/data/private/persistence-probe','utf8'))"]), "synthetic");
  const staffCount = docker(["exec", postgres, "psql", "-U", "creditos", "-d", "railway", "-Atc", "SELECT count(*) FROM users"]);
  assert.equal(staffCount, "2", "bootstrap must remain additive and idempotent");
  // Reproduce Supabase's API-role grants locally, then exercise the actual lockdown SQL.
  docker(["exec", postgres, "psql", "-U", "creditos", "-d", "railway", "-v", "ON_ERROR_STOP=1", "-c",
    "CREATE ROLE anon; CREATE ROLE authenticated; GRANT USAGE ON SCHEMA public TO anon,authenticated; GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon,authenticated; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon,authenticated;"]);
  docker(["exec", "-i", postgres, "psql", "-U", "creditos", "-d", "railway", "-v", "ON_ERROR_STOP=1"], await readFile("deploy/supabase-lockdown.sql", "utf8"));
  assert.equal(docker(["exec", postgres, "psql", "-U", "creditos", "-d", "railway", "-Atc", "SELECT has_schema_privilege('anon','public','USAGE') OR has_table_privilege('authenticated','public.users','SELECT')"]), "f");
  docker(["exec", postgres, "psql", "-U", "creditos", "-d", "railway", "-v", "ON_ERROR_STOP=1", "-c", "CREATE TABLE public.future_privilege_probe(id integer)"]);
  assert.equal(docker(["exec", postgres, "psql", "-U", "creditos", "-d", "railway", "-Atc", "SELECT has_table_privilege('anon','public.future_privilege_probe','SELECT') OR has_table_privilege('authenticated','public.future_privilege_probe','SELECT')"]), "f");
  docker(["exec", postgres, "psql", "-U", "creditos", "-d", "railway", "-c", "DROP TABLE public.future_privilege_probe"]);
  // A dead worker must not leave a seemingly working web-only deployment.
  docker(["exec", app, "node", "-e", "const fs=require('fs');for(const n of fs.readdirSync('/proc').filter(n=>/^\\d+$/.test(n))){try{if(fs.readFileSync('/proc/'+n+'/cmdline','utf8').split('\\0').includes('src/worker.ts'))process.kill(+n,'SIGTERM')}catch{}}"]);
  await waitFor(() => docker(["inspect", "--format", "{{.State.Status}}", app]) === "exited", "fail-fast after worker exit");
  assert.equal(docker(["inspect", "--format", "{{.State.ExitCode}}", app]), "1");
  console.log("PASS: secret-free image, migrations, additive bootstrap, CSS, same-origin upload, Chromium PDF, persistent files, redeploy, Supabase-role lockdown and worker failure shutdown.");
} catch (error) {
  let log = spawnSync("docker", ["logs", app], { encoding: "utf8", timeout: 10_000 });
  let text = (log.stdout ?? "") + (log.stderr ?? "");
  for (const value of Object.values(secrets)) text = text.replaceAll(value, "[redacted]");
  await mkdir(".private/deployment-smoke", { recursive: true, mode: 0o700 });
  const path = ".private/deployment-smoke/" + suffix + ".log";
  await writeFile(path, text, { mode: 0o600 });
  console.error("Deployment smoke failed; redacted service log: " + path);
  throw error;
} finally {
  for (const name of [app, postgres]) spawnSync("docker", ["rm", "-f", "-v", name], { stdio: "ignore" });
  spawnSync("docker", ["volume", "rm", volume], { stdio: "ignore" });
  spawnSync("docker", ["network", "rm", network], { stdio: "ignore" });
  await rm(directory, { recursive: true, force: true });
}
