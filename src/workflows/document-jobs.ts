import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { z } from "zod";
import { replayConfig } from "../server/config";
import { objectPath } from "../adapters/private-storage";
import { inspectPdf, scanPdf, MalwareDetected } from "../domain/documents/inspection";

export async function jobConnection() {
  const db = new pg.Client({ connectionString: replayConfig().DATABASE_URL });
  await db.connect();
  return db;
}

export async function claimDocumentJob(db: pg.Client) {
  // Exhausted abandoned leases are visible for manual intervention.
  await db.query(`WITH expired AS (
    UPDATE jobs SET status='MANUAL_REVIEW',last_error='Worker lease exhausted',lease_token=NULL,lease_until=NULL
    WHERE type='document.inspect' AND status='RUNNING' AND lease_until<now() AND attempt>=3 RETURNING payload
  ) UPDATE documents SET status='MANUAL_REVIEW',issue='Scan attempts exhausted. Supply a replacement after operator review.',updated_at=now()
  WHERE status='QUARANTINED' AND id::text IN (SELECT payload->>'documentId' FROM expired)`);
  return (await db.query(`
    WITH candidate AS (
      SELECT id FROM jobs WHERE type='document.inspect' AND attempt<3
      AND ((status='PENDING' AND run_after<=now()) OR (status='RUNNING' AND lease_until<now()))
      ORDER BY run_after,id FOR UPDATE SKIP LOCKED LIMIT 1
    )
    UPDATE jobs SET status='RUNNING',attempt=attempt+1,lease_until=now()+interval '60 seconds',
    lease_token=$1,updated_at=now() FROM candidate WHERE jobs.id=candidate.id RETURNING jobs.*`, [randomUUID()])).rows[0];
}

export async function processDocumentJob(job: { id: string; lease_token: string; attempt: number; payload: unknown },
  scanner: (path: string) => Promise<void> = scanPdf) {
  const db = await jobConnection();
  const heartbeat = setInterval(() => {
    void db.query("UPDATE jobs SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now()", [job.id,job.lease_token]).catch(() => {});
  }, 15000);
  try {
    const { documentId } = z.object({ schemaVersion: z.literal(1), documentId: z.uuid() }).parse(job.payload);
    const document = (await db.query("SELECT * FROM documents WHERE id=$1", [documentId])).rows[0];
    if (!document) throw new Error("Document missing");
    let status = "READY", issue: string | null = null, pages: number | null = null;
    if (document.status === "QUARANTINED") {
      const path = objectPath(document.object_key);
      const bytes = await readFile(path);
      if (createHash("sha256").update(bytes).digest("hex") !== document.sha256) {
        status = "MANUAL_REVIEW"; issue = "Stored file integrity check failed.";
      } else {
        // A scan must complete before the PDF parser touches the file.
        try { await scanner(path); }
        catch (error) {
          if (!(error instanceof MalwareDetected)) throw error;
          status = "REJECTED"; issue = "Malware scanner rejected this file.";
        }
        try { if (status === "READY") pages = await inspectPdf(bytes); }
        catch { status = "MANUAL_REVIEW"; issue = "Unreadable, encrypted, oversized or active PDF. Supply a safe replacement."; }
      }
    } else {
      status = document.status; issue = document.issue; pages = document.page_count;
    }
    await db.query("BEGIN");
    const owned = (await db.query("SELECT id FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE", [job.id,job.lease_token])).rowCount;
    if (owned) {
      await db.query("UPDATE documents SET status=$1,issue=$2,page_count=$3,updated_at=now() WHERE id=$4 AND status='QUARANTINED'", [status,issue,pages,documentId]);
      if (status === "READY") {
        const eventId = randomUUID();
        const eventKey = "ready/" + documentId;
        await db.query(`INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,causation_id,payload,idempotency_key)
          SELECT $1,application_id,actor_id,'document.ready',correlation_id,id,$2,$3
          FROM workflow_events WHERE id=(SELECT event_id FROM jobs WHERE id=$4)
          ON CONFLICT(idempotency_key) DO NOTHING`, [eventId,{schemaVersion:1,documentId},eventKey,job.id]);
        await db.query(`INSERT INTO jobs(id,event_id,type,payload,idempotency_key)
          SELECT $1,id,'document.extract',$2,$3 FROM workflow_events WHERE idempotency_key=$3
          ON CONFLICT(idempotency_key) DO NOTHING`, [randomUUID(),{schemaVersion:1,documentId},eventKey]);
      }
      await db.query("UPDATE jobs SET status=$1,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=$2", [status === "READY" ? "SUCCEEDED" : "MANUAL_REVIEW",job.id]);
    }
    await db.query("COMMIT");
  } catch {
    await db.query("ROLLBACK");
    // Fixed error text keeps scanner output, paths and document content out of job logs.
    await db.query(`WITH exhausted AS (UPDATE jobs SET status=CASE WHEN attempt>=3 THEN 'MANUAL_REVIEW' ELSE 'PENDING' END,
      run_after=now()+($3::int * interval '1 second'),lease_until=NULL,lease_token=NULL,
      last_error='Inspection unavailable. Check storage and ClamAV.',updated_at=now()
      WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() RETURNING payload,status)
      UPDATE documents SET status='MANUAL_REVIEW',issue='Inspection unavailable. Ask the operator to check ClamAV and supply a replacement.',updated_at=now()
      WHERE status='QUARANTINED' AND id::text IN (SELECT payload->>'documentId' FROM exhausted WHERE status='MANUAL_REVIEW')`,
      [job.id,job.lease_token,[10,30,90][Math.min(job.attempt-1,2)]]);
  } finally { clearInterval(heartbeat); await db.end(); }
}
