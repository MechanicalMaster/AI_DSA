import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction,event } from "../cam/service";
import { WorkflowError } from "../../workflows/transition";
export async function retryInspection(actorId:string,id:string,raw:unknown) {
 const input=z.object({documentId:z.uuid(),expectedVersion:z.number().int().positive(),requestId:z.uuid()}).strict().parse(raw);
 return transaction(async db=>{
  const app=(await db.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE",[id])).rows[0];
  const actor=(await db.query("SELECT * FROM users WHERE id=$1 AND active",[actorId])).rows[0];
  if(!app||!actor||app.tenant_id!==actor.tenant_id||!(actor.role==="ADMIN"||(actor.role==="ANALYST"&&app.analyst_id===actorId)))throw new WorkflowError(404,"Case unavailable.");
  const key="inspection-retry/"+id+"/"+input.requestId;
  const prior=(await db.query("SELECT payload FROM workflow_events WHERE idempotency_key=$1",[key])).rows[0];
  if(prior){if(prior.payload.documentId!==input.documentId||prior.payload.expectedVersion!==input.expectedVersion)throw new WorkflowError(409,"Request key reused.");return;}
  if(app.version!==input.expectedVersion)throw new WorkflowError(409,"Application changed. Refresh before retrying.");
  const doc=(await db.query("SELECT * FROM documents d WHERE id=$1 AND application_id=$2 AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id)) FOR UPDATE",[input.documentId,id])).rows[0];
  if(!doc||doc.status!=="MANUAL_REVIEW"||!/Inspection unavailable|Scan attempts exhausted/i.test(doc.issue??""))throw new WorkflowError(422,"Only current documents blocked by an unavailable inspection can be retried. Rejected files require review.");
  const job=(await db.query("UPDATE jobs SET status='PENDING',attempt=0,run_after=now(),lease_token=NULL,lease_until=NULL,last_error=NULL,updated_at=now() WHERE type='document.inspect' AND payload->>'documentId'=$1 AND status='MANUAL_REVIEW' RETURNING id",[doc.id])).rows[0];
  if(!job)throw new WorkflowError(409,"Inspection is already active or unavailable. Refresh.");
  await db.query("UPDATE documents SET status='QUARANTINED',issue=NULL,updated_at=now() WHERE id=$1",[doc.id]);
  await event(db,id,actorId,"document.inspection_retried",key,{schemaVersion:1,documentId:doc.id,expectedVersion:input.expectedVersion,jobId:job.id,reference:randomUUID()});
 });
}
