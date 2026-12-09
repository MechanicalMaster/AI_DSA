import { z } from "zod";
import { transaction,event } from "../cam/service";
import { staffCase } from "../analyst/access";
import { WorkflowError } from "../../workflows/transition";
export async function processing(actorId:string,id:string) {
 return transaction(async db=>{
  const {app}=await staffCase(db,actorId,z.uuid().parse(id));
  const documents=(await db.query(`SELECT d.id,d.type,d.status,d.extraction_status,d.version,d.issue,d.updated_at,d.parent_id,d.first_page,d.last_page,j.status AS job_status,j.attempt,j.last_error,
   m.id AS run_id,m.status AS run_status,m.created_at AS run_at,m.duration_ms,m.issue_code,m.issue_message,
   EXISTS(SELECT 1 FROM document_reviews r WHERE r.document_id=d.id AND r.source_hash=d.sha256) AS reviewed
   FROM documents d LEFT JOIN jobs j ON j.type='document.extract' AND j.payload->>'documentId'=d.id::text
   LEFT JOIN LATERAL(SELECT * FROM model_runs WHERE document_id=d.id ORDER BY created_at DESC,id DESC LIMIT 1)m ON true
   WHERE d.application_id=$1 AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id)) ORDER BY d.created_at,d.id`,[id])).rows;
  return {version:app.version,documents};
 });
}
export async function retryExtractionCommand(actorId:string,id:string,raw:unknown) {
 const input=z.object({documentId:z.uuid(),expectedVersion:z.number().int().positive(),requestId:z.uuid()}).strict().parse(raw);
 return transaction(async db=>{
  const {app}=await staffCase(db,actorId,id),key="extraction-retry/"+id+"/"+input.requestId;
  const previous=(await db.query("SELECT actor_id,payload FROM workflow_events WHERE idempotency_key=$1",[key])).rows[0];
  if(previous){if(previous.actor_id!==actorId||previous.payload.documentId!==input.documentId||previous.payload.expectedVersion!==input.expectedVersion)throw new WorkflowError(409,"Request key reused.");return {queued:true};}
  if(app.version!==input.expectedVersion)throw new WorkflowError(409,"Application changed. Refresh before retrying.");
  const doc=(await db.query("SELECT * FROM documents d WHERE id=$1 AND application_id=$2 AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id)) FOR UPDATE",[input.documentId,id])).rows[0];
  if(!doc||doc.status!=="READY"||doc.extraction_status!=="MANUAL_REVIEW")throw new WorkflowError(422,"Only a current scanned document awaiting extraction review can be retried.");
  const changed=await db.query("UPDATE jobs SET status='PENDING',attempt=0,run_after=now(),last_error=NULL,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE type='document.extract' AND payload->>'documentId'=$1 AND status='MANUAL_REVIEW' RETURNING id",[doc.id]);
  if(!changed.rowCount)throw new WorkflowError(409,"Extraction is already queued, running or unavailable. Refresh its progress.");
  await db.query("UPDATE documents SET extraction_status='PENDING',issue=NULL,updated_at=now() WHERE id=$1",[doc.id]);
  await event(db,id,actorId,"document.extraction_retried",key,{schemaVersion:1,documentId:doc.id,expectedVersion:input.expectedVersion});return {queued:true};
 });
}
