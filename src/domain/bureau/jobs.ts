import type pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { event, transaction } from "../cam/service";
import { recordBureauReportIn } from "./evidence";
import { applicableSubjectsIn, latestBureauConsentIn, mockBureauEnabled } from "./service";
import { mockResult } from "./mock";
import { bureauScenarios, reportType } from "./report";

export async function claimMockBureau(db: pg.Client) {
  if (!mockBureauEnabled()) return undefined;
  return (await db.query(`WITH candidate AS (
    SELECT id FROM jobs WHERE type='bureau.mock.fetch' AND
      (status='PENDING' AND run_after<=now() OR status='RUNNING' AND lease_until<now())
    ORDER BY run_after,id FOR UPDATE SKIP LOCKED LIMIT 1
  ) UPDATE jobs SET status='RUNNING',attempt=LEAST(attempt+1,4),lease_token=$1,
      lease_until=now()+interval '30 seconds',updated_at=now()
    FROM candidate WHERE jobs.id=candidate.id RETURNING jobs.*`, [randomUUID()])).rows[0];
}

type Job = { id: string; payload: unknown; lease_token: string };
export async function processMockBureau(job: Job) {
  if (!mockBureauEnabled()) return;
  const { applicationId, requestId } = z.object({ schemaVersion: z.literal(1), applicationId: z.uuid(), requestId: z.uuid() })
    .strict().parse(job.payload);
  await transaction(async db => {
    const current = (await db.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE", [applicationId])).rows[0];
    if (!current) return;
    const lease = (await db.query(`SELECT attempt FROM jobs
      WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE`, [job.id, job.lease_token])).rows[0];
    if (!lease) return;
    const row = (await db.query(`SELECT r.*,s.synthetic_key,s.profile_key FROM bureau_requests r
      JOIN bureau_subjects s ON s.id=r.subject_id WHERE r.id=$1 AND r.application_id=$2`, [requestId, applicationId])).rows[0];
    if (!row || !["QUEUED", "RUNNING"].includes(row.state)) {
      await db.query("UPDATE jobs SET status='FAILED',lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=$1", [job.id]);
      return;
    }
    const type = reportType.parse(row.report_type);
    const validSubject = (await applicableSubjectsIn(db, applicationId))
      .some(subject => subject.key === row.synthetic_key && subject.profileKey === row.profile_key && subject.type === type);
    const consent = await latestBureauConsentIn(db, row.subject_id);
    let state = "CANCELLED", issue: string | null = "CONSENT_OR_SUBJECT_CHANGED";
    if (validSubject && consent?.active && consent.id === row.consent_id) {
      if (lease.attempt > 3) {
        state = "TIMED_OUT";
        issue = "WORKER_LEASE_EXHAUSTED";
      } else {
        const result = mockResult(row.synthetic_key, type, z.enum(bureauScenarios).parse(row.scenario));
        if (result.kind === "TIMEOUT" && lease.attempt < 3) {
          await db.query("UPDATE bureau_requests SET attempt=$2,state='QUEUED',issue='RETRY_SCHEDULED' WHERE id=$1", [requestId, lease.attempt]);
          await db.query(`UPDATE jobs SET status='PENDING',lease_token=NULL,lease_until=NULL,updated_at=now(),
            run_after=now()+($2::int*interval '1 second') WHERE id=$1`, [job.id, 2 ** lease.attempt]);
          return;
        }
        issue = result.kind === "TIMEOUT" ? "PROVIDER_TIMEOUT" : null;
        state = result.kind === "TIMEOUT" ? "TIMED_OUT" : "NO_HIT";
        if (result.kind === "RESULT") {
          const report = result.report;
          if (report.subject !== row.synthetic_key || report.type !== type) {
            state = "FAILED";
            issue = "SUBJECT_MISMATCH";
          } else {
            const reportId = await recordBureauReportIn(db, applicationId, requestId, row.subject_id, report);
            if (reportId) {
              await db.query("UPDATE bureau_requests SET report_id=$2 WHERE id=$1", [requestId, reportId]);
              state = "SUCCEEDED";
            } else {
              state = "FAILED";
              issue = "REPORT_DISAGREEMENT";
            }
          }
        }
      }
    }
    await db.query("UPDATE bureau_requests SET state=$2,attempt=$3,issue=$4 WHERE id=$1",
      [requestId, state, Math.min(lease.attempt, 3), issue]);
    const jobState = state === "SUCCEEDED" || state === "NO_HIT" ? "SUCCEEDED" : "FAILED";
    await db.query(`UPDATE jobs SET status=$2,lease_token=NULL,lease_until=NULL,last_error=$3,updated_at=now() WHERE id=$1`,
      [job.id, jobState, issue]);
    await event(db, applicationId, null, "bureau.completed", "bureau-result/" + requestId,
      { schemaVersion: 1, requestId, state, issue, reportType: type });
  });
}
