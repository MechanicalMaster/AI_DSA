import pg from "pg";
import { createHash,randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { allowedRecipient,emailPrerequisites,emailSetupMessage } from "../../adapters/email";
import { objectPath } from "../../adapters/private-storage";
import { WorkflowError } from "../../workflows/transition";
import { requireCurrentApproval } from "../credit/review";
import { loadContext,lockedCase } from "../cam/context";
import { event,transaction,latestConsent } from "../cam/service";
export async function sendPrerequisites(db:pg.Client,actorId:string,camId:string,recipient:string,consentId:string,mode:"live"|"replay") {
 const cam=(await db.query("SELECT * FROM cams WHERE id=$1",[camId])).rows[0];
 if(!cam)throw new WorkflowError(404,"CAM unavailable.");
 const app=await lockedCase(db,actorId,cam.application_id);
 const catalog=(await db.query("SELECT to_regclass('public.lender_packages') AS present")).rows[0].present;
 if(catalog&&(await db.query(`SELECT 1 FROM lender_packages lp JOIN lender_catalog_products p ON p.id=lp.product_id
   WHERE lp.application_id=$1 AND p.lender_name='Fictional Bank A'
   AND lp.status IN ('QUEUED','SENDING','ACCEPTED','REPLAY_ACCEPTED','UNKNOWN_DELIVERY') LIMIT 1`,[app.id])).rowCount)
   throw new WorkflowError(409,"Bank A already has a catalog package in dispatch or delivery review.");
 if(app.state!=="CAM_APPROVED"||app.current_cam_id!==cam.id)throw new WorkflowError(409,"Current approved CAM revision required.");
 const context=await loadContext(db,app.id);
 const credit=await requireCurrentApproval(db,app.id,"CREDIT",context.bindingHash);
 if(cam.binding_hash!==context.bindingHash||cam.credit_approval_id!==credit.id)throw new WorkflowError(409,"Credit snapshot changed.");
 const approval=await requireCurrentApproval(db,app.id,"CAM",cam.sha256);
 const signoff=(await db.query("SELECT * FROM cam_signoffs WHERE approval_id=$1 AND cam_id=$2",[approval.id,cam.id])).rows[0];
 const consent=await latestConsent(db,app.id);
 if(!signoff||signoff.consent_id!==consent.id||consent.id!==consentId)throw new WorkflowError(409,"Sharing consent changed; approve the current revision again.");
 try{allowedRecipient(recipient);emailPrerequisites();}catch(error){throw new WorkflowError(422,emailSetupMessage(error));}
 if(mode==="live"&&(process.env.MODE!=="live"||cam.mode!=="live"||context.input.facts.some(f=>f.sourceMode!=="live")))throw new WorkflowError(422,"Live submission requires live model/extraction artifacts.");
 const pdf=await readFile(objectPath(cam.object_key));
 if(createHash("sha256").update(pdf).digest("hex")!==cam.sha256)throw new WorkflowError(409,"Approved PDF integrity check failed.");
 return {app,cam,pdf};
}
export async function requestSubmission(actorId:string,camId:string,raw:unknown) {
 const input=z.object({recipient:z.email(),consentId:z.uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/),expectedVersion:z.number().int().positive(),requestId:z.uuid(),retry:z.boolean().default(false)}).strict().parse(raw);
 return transaction(async db=>{
  const cam=(await db.query("SELECT * FROM cams WHERE id=$1",[camId])).rows[0];
  if(!cam)throw new WorkflowError(404,"CAM unavailable.");
  const app=await lockedCase(db,actorId,cam.application_id),recipient=input.recipient.toLowerCase();
  const existing=(await db.query("SELECT * FROM submissions WHERE application_id=$1 AND (cam_id=$2 OR status NOT IN ('FAILED','CANCELLED')) ORDER BY created_at DESC LIMIT 1",[app.id,cam.id])).rows[0];
  if(existing) {
   if(app.current_cam_id!==cam.id||(app.state!=="CAM_APPROVED"&&!(app.state==="SUBMITTED"&&existing.status==="ACCEPTED")))throw new WorkflowError(409,"Submission snapshot is stale.");
   if(existing.cam_id!==cam.id||existing.recipient!==recipient||existing.consent_id!==input.consentId||existing.sha256!==input.sha256)throw new WorkflowError(409,"A submission already exists; reconcile it before any further send.");
   if(input.retry&&["FAILED","CANCELLED"].includes(existing.status)) {
    if(app.version!==input.expectedVersion)throw new WorkflowError(409,"Case changed.");
    await sendPrerequisites(db,actorId,camId,recipient,input.consentId,existing.mode);
    await db.query("UPDATE submissions SET status='PENDING',issue=NULL WHERE id=$1",[existing.id]);
    await event(db,app.id,actorId,"submission.retry_requested","submission-retry/"+existing.id+"/"+input.requestId,{schemaVersion:1,submissionId:existing.id},"submission.send");
    return {submissionId:existing.id,status:"PENDING"};
   }
   if(input.retry&&existing.status==="UNKNOWN_DELIVERY")throw new WorkflowError(409,"Unknown delivery requires manual reconciliation; resend blocked.");
   if(existing.status==="PENDING")await sendPrerequisites(db,actorId,camId,recipient,input.consentId,existing.mode);
   return {submissionId:existing.id,status:existing.status};
  }
  if(app.version!==input.expectedVersion||cam.sha256!==input.sha256)throw new WorkflowError(409,"Case or CAM changed.");
  const mode=process.env.MODE==="live"?"live":"replay";
  await sendPrerequisites(db,actorId,camId,recipient,input.consentId,mode);
  const id=randomUUID(),key="submission/"+id;
  await db.query("INSERT INTO submissions(id,application_id,cam_id,recipient,consent_id,actor_id,idempotency_key,sha256,mode) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[id,app.id,cam.id,recipient,input.consentId,actorId,key,cam.sha256,mode]);
  await event(db,app.id,actorId,"submission.requested","submission-request/"+app.id+"/"+input.requestId,{schemaVersion:1,submissionId:id},"submission.send");
  return {submissionId:id,status:"PENDING"};
 });
}
export async function recordReceipt(actorId:string,submissionId:string,raw:unknown) {
 const input=z.object({sha256:z.string().regex(/^[a-f0-9]{64}$/),note:z.string().trim().min(10).max(2000),expectedVersion:z.number().int().positive(),requestId:z.uuid()}).strict().parse(raw);
 return transaction(async db=>{
  const submission=(await db.query("SELECT * FROM submissions WHERE id=$1",[submissionId])).rows[0];
  if(!submission)throw new WorkflowError(404,"Submission unavailable.");
  const app=await lockedCase(db,actorId,submission.application_id,input.expectedVersion);
  if(submission.mode!=="live"||submission.status!=="ACCEPTED")throw new WorkflowError(422,"Mailbox receipt requires an actual accepted live submission.");
  if(submission.sha256!==input.sha256)throw new WorkflowError(409,"Received attachment hash differs from the approved PDF.");
  const prior=(await db.query("SELECT id FROM mailbox_receipts WHERE submission_id=$1",[submission.id])).rows[0];
  if(prior)return {verified:true};
  await db.query("INSERT INTO mailbox_receipts(id,submission_id,sha256,note,actor_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(submission_id) DO NOTHING",[randomUUID(),submission.id,input.sha256,input.note,actorId]);
  await event(db,app.id,actorId,"submission.receipt_verified","receipt/"+submission.id,{schemaVersion:1,submissionId,sha256:input.sha256});
  return {verified:true};
 });
}
// Read-only provider lookup happens outside the transaction. A supplied ID alone is not acceptance evidence.
export async function reconcileSubmission(actorId:string,submissionId:string,raw:unknown) {
 const input=z.object({providerId:z.uuid(),expectedVersion:z.number().int().positive(),requestId:z.uuid()}).strict().parse(raw);
 const snapshot=await transaction(async db=>{
  const submission=(await db.query("SELECT s.*,c.revision FROM submissions s JOIN cams c ON c.id=s.cam_id WHERE s.id=$1",[submissionId])).rows[0];
  if(!submission)throw new WorkflowError(404,"Submission unavailable.");
  await lockedCase(db,actorId,submission.application_id,input.expectedVersion);
  if(submission.mode!=="live"||submission.status!=="UNKNOWN_DELIVERY")throw new WorkflowError(422,"Only uncertain live delivery can be reconciled.");
  return submission;
 });
 const {retrieveSentEmail}=await import("../../adapters/email");
 const sent=await retrieveSentEmail(input.providerId);
 const acceptedAt=new Date(sent.created_at);
 if(sent.from.toLowerCase()!==process.env.EMAIL_FROM?.toLowerCase()||sent.id!==input.providerId||sent.to.length!==1||sent.to[0].toLowerCase()!==snapshot.recipient||sent.cc.length||sent.bcc.length||
   sent.subject!==`CreditOS TEST | ${snapshot.application_id} | CAM v${snapshot.revision}`||!sent.text?.includes(snapshot.sha256)||
   !sent.tags.some(t=>t.name==="submission_id"&&t.value===snapshot.id)||!Number.isFinite(acceptedAt.getTime())||acceptedAt.getTime()<new Date(snapshot.created_at).getTime()-60000||acceptedAt.getTime()>Date.now()+300000)throw new WorkflowError(422,"Provider record does not match the pinned submission.");
 return transaction(async db=>{
  const app=await lockedCase(db,actorId,snapshot.application_id,input.expectedVersion);
  const submission=(await db.query("SELECT * FROM submissions WHERE id=$1 FOR UPDATE",[submissionId])).rows[0];
  if(submission.status!=="UNKNOWN_DELIVERY")throw new WorkflowError(409,"Delivery state changed.");
  const cam=(await db.query("SELECT * FROM cams WHERE id=$1",[submission.cam_id])).rows[0];
  if(app.current_analysis_id!==cam.analysis_id||app.current_cam_id!==cam.id)await db.query("INSERT INTO manual_tasks(id,application_id,kind) VALUES($1,$2,'AMENDMENT_AFTER_SUBMISSION') ON CONFLICT DO NOTHING",[randomUUID(),app.id]);
  await db.query("UPDATE submissions SET status='ACCEPTED',provider_message_id=$1,sent_at=$2,issue=NULL WHERE id=$3",[sent.id,acceptedAt,submissionId]);
  await db.query("UPDATE applications SET state='SUBMITTED',current_analysis_id=$1,current_cam_id=$2,version=version+1 WHERE id=$3",[cam.analysis_id,cam.id,app.id]);
  await event(db,app.id,actorId,"submission.reconciled","submission-reconciled/"+submissionId,{schemaVersion:1,submissionId,providerId:sent.id,sha256:submission.sha256});
  return {accepted:true};
 });
}
