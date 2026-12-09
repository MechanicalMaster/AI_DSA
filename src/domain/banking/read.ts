import pg from "pg";
import type { BankMonth } from "./aggregate";
export type BankSummary={documentId:string;mode:string;months:BankMonth[]};
/** Caller must authorize the case or hold its verified borrower session. Replaced sources are excluded. */
export async function bankSummariesIn(db:pg.Client,id:string):Promise<BankSummary[]> {
 return (await db.query(`SELECT b.document_id AS "documentId",m.mode,b.payload->'months' AS months FROM bank_statement_extractions b
  JOIN documents d ON d.id=b.document_id AND d.application_id=b.application_id AND d.sha256=b.source_hash
  JOIN model_runs m ON m.id=b.model_run_id AND m.case_id=b.application_id
  WHERE b.application_id=$1 AND d.status='READY' AND d.extraction_status='PARSED'
  AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id)) ORDER BY b.created_at,b.document_id`,[id])).rows;
}
