import pg from "pg";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { jobConnection } from "../../workflows/document-jobs";
import { WorkflowError } from "../../workflows/transition";
import { objectPath } from "../../adapters/private-storage";
import { creditReadinessIn } from "../credit/gates";
import { requireCurrentApproval } from "../credit/review";
import { lockedCase,loadContext,digest } from "./context";
import { validateNarrative } from "./schema";
export async function transaction<T>(fn:(db:pg.Client)=>Promise<T>) {
  const db=await jobConnection();
  try{await db.query("BEGIN");const result=await fn(db);await db.query("COMMIT");return result;}
  catch(error){await db.query("ROLLBACK");throw error;}finally{await db.end();}
}
export async function event(db:pg.Client,appId:string,actorId:string|null,type:string,key:string,payload:object,jobType?:string) {
  const id=randomUUID();
  await db.query("INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,payload,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7)",[id,appId,actorId,type,randomUUID(),payload,key]);
  if(jobType) await db.query("INSERT INTO jobs(id,event_id,type,payload,idempotency_key) VALUES($1,$2,$3,$4,$5)",[randomUUID(),id,jobType,payload,key]);
}
async function repeat(db:pg.Client,key:string,actorId:string,command:unknown) {
  const prior=(await db.query("SELECT * FROM workflow_events WHERE idempotency_key=$1",[key])).rows[0];
  if(prior&&(prior.actor_id!==actorId||prior.payload.commandHash!==digest(command))) throw new WorkflowError(409,"Idempotency key already used.");
  return prior?.payload.result;
}
export async function approveCredit(actorId:string,id:string,raw:unknown) {
  const input=z.object({analysisId:z.uuid(),evaluationId:z.uuid(),expectedVersion:z.number().int().positive(),requestId:z.uuid(),repaymentReview:z.string().trim().min(10).max(2000)}).strict().parse(raw);
  return transaction(async db=>{
    const app=await lockedCase(db,actorId,id),key="credit-approve/"+id+"/"+input.requestId;
    const prior=await repeat(db,key,actorId,input);if(prior)return prior as {approvalId:string};
    const blockers=await creditReadinessIn(db,actorId,id,input.analysisId,input.expectedVersion);
    if(blockers.length) throw new WorkflowError(422,blockers.join(" "));
    if(!["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW"].includes(app.state)) throw new WorkflowError(409,"Credit already approved; refresh.");
    const context=await loadContext(db,id);
    if(context.evaluationId!==input.evaluationId) throw new WorkflowError(409,"Policy evaluation changed.");
    const approvalId=randomUUID();
    await db.query("INSERT INTO approvals(id,application_id,kind,snapshot_hash,input_version,actor_id) VALUES($1,$2,'CREDIT',$3,$4,$5)",[approvalId,id,context.bindingHash,app.material_version,actorId]);
    await db.query("UPDATE applications SET state='CREDIT_APPROVED',version=version+1,updated_at=now() WHERE id=$1",[id]);
    const result={approvalId};
    await event(db,id,actorId,"credit.approved",key,{schemaVersion:1,commandHash:digest(input),result,analysisId:context.analysisId,evaluationId:context.evaluationId,repaymentReview:input.repaymentReview});
    return result;
  });
}
export async function shareConsent(actorId:string,id:string,raw:unknown) {
  const input=z.object({expectedVersion:z.number().int().positive(),requestId:z.uuid(),value:z.boolean(),note:z.string().trim().min(10).max(2000)}).strict().parse(raw);
  return transaction(async db=>{
    await lockedCase(db,actorId,id);const key="share-consent/"+id+"/"+input.requestId;
    const prior=await repeat(db,key,actorId,input);if(prior)return prior;
    await lockedCase(db,actorId,id,input.expectedVersion);
    const consentId=randomUUID();
    await db.query("INSERT INTO consents(id,application_id,purpose,value,channel,note,actor_id) VALUES($1,$2,'SHARE',$3,'ANALYST_ATTESTATION',$4,$5)",[consentId,id,input.value,input.note,actorId]);
    await db.query("UPDATE applications SET version=version+1 WHERE id=$1",[id]);
    await event(db,id,actorId,"consent.recorded",key,{schemaVersion:1,commandHash:digest(input),result:{consentId},value:input.value});
    return {consentId};
  });
}
export async function latestConsent(db:pg.Client,id:string) {
  const consent=(await db.query("SELECT * FROM consents WHERE application_id=$1 AND purpose='SHARE' ORDER BY created_at DESC,id DESC LIMIT 1",[id])).rows[0];
  if(!consent?.value) throw new WorkflowError(422,"Current explicit sharing consent is required.");
  return consent;
}
export async function requestCam(actorId:string,id:string,raw:unknown) {
  const input=z.object({expectedVersion:z.number().int().positive(),requestId:z.uuid(),creditApprovalId:z.uuid(),sourceCamId:z.uuid().optional(),sections:z.unknown().optional()}).strict().parse(raw);
  return transaction(async db=>{
    const app=await lockedCase(db,actorId,id),key="cam-request/"+id+"/"+input.requestId;
    const prior=await repeat(db,key,actorId,input);if(prior)return prior;
    if(app.version!==input.expectedVersion) throw new WorkflowError(409,"Case changed.");
    const context=await loadContext(db,id),approval=await requireCurrentApproval(db,id,"CREDIT",context.bindingHash);
    if(approval.id!==input.creditApprovalId) throw new WorkflowError(409,"Credit approval changed.");
    if(input.sourceCamId) {
      const old=(await db.query("SELECT * FROM cams WHERE id=$1 AND application_id=$2",[input.sourceCamId,id])).rows[0];
      if(!old||app.current_cam_id!==old.id||old.binding_hash!==context.bindingHash) throw new WorkflowError(409,"CAM revision changed.");
      validateNarrative(input.sections,context.evidence);
    } else if(input.sections!==undefined) throw new WorkflowError(400,"Edits require a source revision.");
    if((await db.query("SELECT id FROM jobs WHERE type='cam.generate' AND payload->>'applicationId'=$1 AND status IN ('PENDING','RUNNING')",[id])).rowCount) throw new WorkflowError(409,"CAM generation already queued.");
    await db.query("UPDATE approvals SET status='INVALIDATED',invalidated_at=now() WHERE application_id=$1 AND kind='CAM' AND status='ACTIVE'",[id]);
    await db.query("UPDATE applications SET state='CAM_DRAFT',version=version+1 WHERE id=$1",[id]);
    const result={queued:true};
    await event(db,id,actorId,"cam.requested",key,{schemaVersion:1,commandHash:digest(input),result,applicationId:id,actorId,creditApprovalId:approval.id,bindingHash:context.bindingHash,version:app.version+1,sourceCamId:input.sourceCamId??null,sections:input.sections??null},"cam.generate");
    return result;
  });
}
export async function approveCam(actorId:string,camId:string,raw:unknown) {
  const input=z.object({expectedVersion:z.number().int().positive(),requestId:z.uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/),consentId:z.uuid()}).strict().parse(raw);
  return transaction(async db=>{
    const cam=(await db.query("SELECT * FROM cams WHERE id=$1",[camId])).rows[0];
    if(!cam) throw new WorkflowError(404,"CAM unavailable.");
    const app=await lockedCase(db,actorId,cam.application_id),key="cam-approve/"+camId+"/"+input.requestId;
    const prior=await repeat(db,key,actorId,input);if(prior)return prior;
    if(app.version!==input.expectedVersion||app.current_cam_id!==camId||app.state!=="CAM_DRAFT"||cam.sha256!==input.sha256) throw new WorkflowError(409,"CAM revision or hash changed.");
    const context=await loadContext(db,app.id);
    const credit=await requireCurrentApproval(db,app.id,"CREDIT",context.bindingHash);
    if(cam.binding_hash!==context.bindingHash||cam.credit_approval_id!==credit.id) throw new WorkflowError(409,"CAM analysis changed.");
    validateNarrative(cam.sections_json,context.evidence);
    const consent=await latestConsent(db,app.id);
    if(consent.id!==input.consentId) throw new WorkflowError(409,"Sharing consent changed.");
    const bytes=await readFile(objectPath(cam.object_key));
    const {createHash}=await import("node:crypto");
    if(createHash("sha256").update(bytes).digest("hex")!==cam.sha256) throw new WorkflowError(409,"PDF integrity check failed.");
    const approvalId=randomUUID();
    await db.query("INSERT INTO approvals(id,application_id,kind,snapshot_hash,input_version,actor_id) VALUES($1,$2,'CAM',$3,$4,$5)",[approvalId,app.id,cam.sha256,app.material_version,actorId]);
    await db.query("INSERT INTO cam_signoffs(approval_id,cam_id,consent_id) VALUES($1,$2,$3)",[approvalId,cam.id,consent.id]);
    await db.query("UPDATE applications SET state='CAM_APPROVED',version=version+1 WHERE id=$1",[app.id]);
    await event(db,app.id,actorId,"cam.approved",key,{schemaVersion:1,commandHash:digest(input),result:{approvalId},camId,sha256:cam.sha256});
    return {approvalId};
  });
}
