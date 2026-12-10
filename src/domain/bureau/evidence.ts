import type pg from "pg";
import { randomUUID } from "node:crypto";
import { digest } from "../cam/context";
import { event } from "../cam/service";
import { reportRows } from "./pdf";
import type { BureauReport } from "./report";

type Source = { documentId: string; hash: string; text: string };

// Callers hold the application lock and have checked subject, consent and source integrity.
export async function recordBureauReportIn(
  db: pg.Client, applicationId: string, requestId: string, subjectId: string, report: BureauReport, source?: Source,
) {
  const hash = digest(report);
  const history = (await db.query<{ id: string; content_hash: string }>(`SELECT b.id,b.content_hash FROM bureau_reports b
    JOIN bureau_requests r ON r.id=b.request_id
    WHERE r.application_id=$1 AND r.subject_id=$2 AND b.provider_report_id=$3`, [applicationId, subjectId, report.id])).rows;
  const matching = history.find(row => row.content_hash === hash);
  if (history.some(row => row.content_hash !== hash)) {
    await event(db, applicationId, null, "bureau.report_conflict", "bureau-conflict/" + requestId,
      { schemaVersion: 1, subjectId, requestId, providerReportId: report.id });
    return null;
  }
  if (matching) return matching.id;
  const reportId = randomUUID();
  await db.query(`INSERT INTO bureau_reports(id,application_id,request_id,provider_report_id,content_hash,payload)
    VALUES($1,$2,$3,$4,$5,$6)`, [reportId, applicationId, requestId, report.id, hash, report]);
  for (const [index, row] of reportRows(report).entries()) {
    if (source && !source.text.split("\n").some(line => line.trim() === row.text)) throw new Error("Missing bureau source row");
    const evidenceId = randomUUID(), sourceId = source?.documentId ?? reportId;
    await db.query(`INSERT INTO evidence(id,application_id,source_kind,source_id,document_id,source_hash,locator,quote)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [evidenceId, applicationId, source ? "DOCUMENT" : "INTERACTION", sourceId, source?.documentId ?? null, source?.hash ?? hash,
      { schemaVersion: 1, kind: "SYNTHETIC_BUREAU", reportId, row: index + 1, ...(source ? { page: 1 } : {}) }, row.text]);
    await db.query("INSERT INTO bureau_report_evidence(report_id,application_id,row_key,evidence_id) VALUES($1,$2,$3,$4)",
      [reportId, applicationId, row.key, evidenceId]);
  }
  return reportId;
}
