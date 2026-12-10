import { invalidateBureauPackagesIn } from "./invalidation";
import type pg from "pg";
import { randomUUID } from "node:crypto";
import { WorkflowError } from "../../workflows/transition";
import { staffCase } from "../analyst/access";
import { applicableSubjectsIn, latestBureauConsentIn, mockBureauEnabled } from "./service";
import { recordBureauReportIn } from "./evidence";
import { parseBureauPdf } from "./pdf";
import { event, transaction } from "../cam/service";

type Source = { id: string; application_id: string; sha256: string };
export async function ingestBureauPdfIn(db: pg.Client, doc: Source, pages: string[]) {
  if (!mockBureauEnabled()) throw new WorkflowError(422, "Synthetic bureau is disabled.");
  const report = parseBureauPdf(pages);
  const subjects = await applicableSubjectsIn(db, doc.application_id);
  const applicable = subjects.find(subject => subject.key === report.subject && subject.type === report.type);
  if (!applicable) throw new WorkflowError(422, "The bureau PDF subject does not match this case.");
  const subject = (await db.query<{ id: string }>(`SELECT id FROM bureau_subjects WHERE application_id=$1
    AND synthetic_key=$2 AND subject_type=$3 AND profile_key=$4`,
  [doc.application_id, report.subject, report.type, applicable.profileKey])).rows[0];
  const consent = subject && await latestBureauConsentIn(db, subject.id);
  if (!consent?.active) throw new WorkflowError(422, "Current subject-specific permission required.");
  const prior = (await db.query<{ report_id: string | null }>(`SELECT report_id FROM bureau_requests
    WHERE subject_id=$1 ORDER BY requested_at DESC,id DESC LIMIT 1`, [subject.id])).rows[0];
  const requestId = randomUUID();
  await db.query(`INSERT INTO bureau_requests(id,application_id,subject_id,report_type,consent_id,scenario,source_document_id)
    VALUES($1,$2,$3,$4,$5,'PDF_IMPORT',$6)`, [requestId, doc.application_id, subject.id, report.type, consent.id, doc.id]);
  await db.query("INSERT INTO document_pages(document_id,page,text,source_hash) VALUES($1,1,$2,$3)",
    [doc.id, pages[0], doc.sha256]);
  const reportId = await recordBureauReportIn(db, doc.application_id, requestId, subject.id, report,
    { documentId: doc.id, hash: doc.sha256, text: pages[0] });
  await db.query(`UPDATE bureau_requests SET state=$2,report_id=$3,issue=$4,attempt=1 WHERE id=$1`,
    [requestId, reportId ? "SUCCEEDED" : "FAILED", reportId, reportId ? null : "REPORT_DISAGREEMENT"]);
  await event(db, doc.application_id, null, "bureau.pdf_processed", "bureau-pdf/" + doc.id,
    { schemaVersion: 1, requestId, documentId: doc.id, reportId, reportType: report.type });
  if (!reportId || prior?.report_id && prior.report_id !== reportId) {
    await invalidateBureauPackagesIn(db,doc.application_id,reportId ? "Bureau PDF superseded the reviewed report." :
      "Bureau PDF conflicts with existing evidence.");
  }
  return Boolean(reportId);
}

export async function bureauDocumentAllowed(actorId: string, id: string, documentId: string) {
  if (!mockBureauEnabled()) return false;
  return transaction(async db => {
    try { await staffCase(db, actorId, id, true); } catch (error) {
      if (error instanceof WorkflowError && error.status === 404) return false;
      throw error;
    }
    const source = (await db.query(`SELECT r.subject_id,r.consent_id,s.synthetic_key,s.profile_key,s.subject_type
      FROM bureau_requests r JOIN bureau_subjects s ON s.id=r.subject_id
      WHERE r.application_id=$1 AND r.source_document_id=$2`, [id, documentId])).rows[0];
    if (!source) return false;
    const consent = await latestBureauConsentIn(db, source.subject_id);
    return Boolean(consent?.active && consent.id === source.consent_id &&
      (await applicableSubjectsIn(db, id)).some(subject => subject.key === source.synthetic_key &&
        subject.type === source.subject_type && subject.profileKey === source.profile_key));
  });
}
