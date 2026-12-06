import { access, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import pg from "pg";
import { replayConfig } from "../../../server/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let db: pg.Client | undefined;
  try {
    const config = replayConfig();
    db = new pg.Client({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 3000, query_timeout: 3000 });
    await db.connect();
    await db.query("SELECT 1");
    if (process.env.DEPLOYMENT_TARGET === "railway-demo") {
      const heartbeat = JSON.parse(await readFile("/tmp/creditos-worker-heartbeat.json", "utf8"));
      const age = Date.now() - Number(heartbeat.at);
      if (!Number.isFinite(age) || age < 0 || age > 30_000) throw new Error("Worker unavailable");
      await access("/data/private", constants.R_OK | constants.W_OK);
    }
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    // Public readiness does not expose credentials, paths, provider configuration or DB errors.
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  } finally {
    await db?.end().catch(() => {});
  }
}
