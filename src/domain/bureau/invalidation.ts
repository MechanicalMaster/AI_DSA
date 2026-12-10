import { event, transaction } from "../cam/service";
import type pg from "pg";
import { randomUUID } from "node:crypto";

export async function invalidateBureauPackagesIn(db: pg.Client, applicationId: string, reason: string, expiredOnly = false) {
  const candidates = (await db.query<{ id: string; status: string }>(`SELECT DISTINCT p.id,p.status FROM lender_packages p
    JOIN workflow_events e ON e.application_id=p.application_id AND e.type='lender.credit_approved' AND e.payload->>'packageId'=p.id::text
    WHERE p.application_id=$1 AND e.payload ? 'bureauBinding'
      AND (NOT $2::boolean OR (e.payload->>'bureauValidUntil')::timestamptz<=now())`, [applicationId, expiredOnly])).rows;
  if (!candidates.length) return;
  const unsent = candidates.filter(row => ["CREDIT_APPROVED", "CAM_DRAFT", "CAM_APPROVED", "QUEUED"].includes(row.status)).map(row => row.id);
  await db.query(`UPDATE lender_packages SET status='CANCELLED',issue=$2,updated_at=now()
    WHERE id=ANY($1::uuid[]) AND status IN ('CREDIT_APPROVED','CAM_DRAFT','CAM_APPROVED','QUEUED')`, [unsent, reason]);
  if (candidates.some(row => ["SENDING", "ACCEPTED", "REPLAY_ACCEPTED", "UNKNOWN_DELIVERY"].includes(row.status))) {
    await db.query(`INSERT INTO manual_tasks(id,application_id,kind) VALUES($1,$2,'BUREAU_AMENDMENT_REVIEW')
      ON CONFLICT(application_id,kind) DO UPDATE SET status='OPEN'`, [randomUUID(), applicationId]);
  }
}

// The worker handles freshness deadlines even when nobody opens the case.
export async function checkExpiredBureauPackages() {
  await transaction(async db => {
    const due = (await db.query<{ application_id: string }>(`SELECT p.application_id FROM lender_packages p
      JOIN workflow_events e ON e.application_id=p.application_id AND e.type='lender.credit_approved'
        AND e.payload->>'packageId'=p.id::text
      WHERE p.status NOT IN ('CANCELLED','FAILED') AND (e.payload->>'bureauValidUntil')::timestamptz<=now()
        AND NOT EXISTS(SELECT 1 FROM workflow_events w WHERE w.idempotency_key='bureau-expired/'||p.id::text)
      ORDER BY p.updated_at,p.id LIMIT 1`)).rows[0];
    if (!due) return;
    await db.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE",[due.application_id]);
    await invalidateBureauPackagesIn(db,due.application_id,"Bureau evidence or permission expired.",true);
    const packages=(await db.query<{ id:string }>(`SELECT DISTINCT p.id FROM lender_packages p JOIN workflow_events e
      ON e.application_id=p.application_id AND e.type='lender.credit_approved' AND e.payload->>'packageId'=p.id::text
      WHERE p.application_id=$1 AND (e.payload->>'bureauValidUntil')::timestamptz<=now()
        AND NOT EXISTS(SELECT 1 FROM workflow_events w WHERE w.idempotency_key='bureau-expired/'||p.id::text)`,[due.application_id])).rows;
    for (const row of packages) await event(db,due.application_id,null,"bureau.package_expired","bureau-expired/"+row.id,
      {schemaVersion:1,packageId:row.id});
  });
}
