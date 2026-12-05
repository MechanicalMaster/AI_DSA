import pg from "pg";
import { randomUUID } from "node:crypto";
import { EmailAdapter,emailAdapter,EmailRejected } from "../../adapters/email";
import { jobConnection } from "../../workflows/document-jobs";
import { transaction,event } from "../cam/service";
import { sendPrerequisites } from "./service";
export async function claimSubmissionJob(db:pg.Client) {
 // A crash after the dispatch marker is ambiguous. Never reclaim it for another send.
 await db.query(`WITH expired AS (
   UPDATE jobs SET status='MANUAL_REVIEW',lease_token=NULL,lease_until=NULL,last_error='Dispatch interrupted; reconcile manually'
   WHERE type='submission.send' AND status='RUNNING' AND lease_until<now() RETURNING payload
 ) UPDATE submissions SET status='UNKNOWN_DELIVERY',issue='Worker stopped after claiming dispatch. Do not resend.',updated_at=now()
 WHERE status IN ('PENDING','SENDING') AND id::text IN (SELECT payload->>'submissionId' FROM expired)`);
 await db.query("INSERT INTO manual_tasks(id,application_id,kind) SELECT gen_random_uuid(),application_id,'UNKNOWN_EMAIL_DELIVERY' FROM submissions WHERE status='UNKNOWN_DELIVERY' ON CONFLICT DO NOTHING");
 return (await db.query(`WITH candidate AS (SELECT id FROM jobs WHERE type='submission.send' AND status='PENDING' AND attempt<3 AND run_after<=now()
   ORDER BY run_after,id FOR UPDATE SKIP LOCKED LIMIT 1)
 UPDATE jobs SET status='RUNNING',attempt=attempt+1,lease_until=now()+interval '60 seconds',lease_token=$1,updated_at=now()
 FROM candidate WHERE jobs.id=candidate.id RETURNING jobs.*`,[randomUUID()])).rows[0];
}
export async function processSubmissionJob(job:{id:string;lease_token:string},adapter:EmailAdapter=emailAdapter) {
 const db=await jobConnection();let dispatched=false;
 const heartbeat=setInterval(()=>{void db.query("UPDATE jobs SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now()",[job.id,job.lease_token]).catch(()=>{});},15000);
 try {
  const prepared=await transaction(async tx=>{
   const owned=(await tx.query("SELECT * FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE",[job.id,job.lease_token])).rows[0];
   if(!owned)return null;
   const submission=(await tx.query("SELECT * FROM submissions WHERE id::text=$1 FOR UPDATE",[owned.payload.submissionId])).rows[0];
   if(!submission||submission.status!=="PENDING") {
    await tx.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL WHERE id=$1",[job.id]);return null;
   }
   const {cam,pdf}=await sendPrerequisites(tx,submission.actor_id,submission.cam_id,submission.recipient,submission.consent_id,submission.mode);
   await tx.query("UPDATE submissions SET status='SENDING',dispatch_at=now(),updated_at=now() WHERE id=$1",[submission.id]);
   return {submission,cam,pdf,attempt:owned.attempt};
  });
  if(!prepared)return;
  dispatched=true;
  const {submission,cam,pdf}=prepared;
  const result=await adapter({submissionId:submission.id,applicationId:submission.application_id,revision:cam.revision,recipient:submission.recipient,sha256:submission.sha256,pdf,idempotencyKey:submission.idempotency_key,mode:submission.mode});
  if(result.mode!==submission.mode||!result.providerId)throw new Error("Invalid provider acknowledgement");
  await transaction(async tx=>{
   // Lock application before updating the submission so its approval epoch stays pinned.
   await tx.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE",[submission.application_id]);
   const owned=(await tx.query("SELECT * FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE",[job.id,job.lease_token])).rowCount;
   if(!owned)return;
   await tx.query("UPDATE submissions SET status=$1,provider_message_id=$2,sent_at=now(),issue=NULL,updated_at=now() WHERE id=$3 AND status='SENDING'",[result.mode==="live"?"ACCEPTED":"REPLAY_ACCEPTED",result.providerId,submission.id]);
   if(result.mode==="live")await tx.query("UPDATE applications SET state='SUBMITTED',version=version+1 WHERE id=$1",[submission.application_id]);
   await event(tx,submission.application_id,submission.actor_id,result.mode==="live"?"submission.sent":"submission.replayed","submission-accepted/"+submission.id,{schemaVersion:1,submissionId:submission.id,providerId:result.providerId,sha256:submission.sha256,mode:result.mode});
   await tx.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL WHERE id=$1",[job.id]);
  });
 }catch(error) {
  await transaction(async tx=>{
   const owned=(await tx.query("SELECT * FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' FOR UPDATE",[job.id,job.lease_token])).rows[0];
   if(!owned)return;
   const rejected=error instanceof EmailRejected,canRetry=rejected&&error.retryable&&owned.attempt<3;
   const status=!dispatched?"CANCELLED":rejected?(canRetry?"PENDING":"FAILED"):"UNKNOWN_DELIVERY";
   const issue=!dispatched?"Current send prerequisites failed. Review approval, consent, allowlist and artifact.":rejected?"Provider explicitly rejected this request.":"Provider acceptance is uncertain. Reconcile manually; do not resend.";
   await tx.query("UPDATE submissions SET status=$1,issue=$2,updated_at=now() WHERE id::text=$3 AND status IN ('PENDING','SENDING')",[status,issue,owned.payload.submissionId]);
   if(status==="UNKNOWN_DELIVERY")await tx.query("INSERT INTO manual_tasks(id,application_id,kind) SELECT $1,application_id,'UNKNOWN_EMAIL_DELIVERY' FROM submissions WHERE id::text=$2 ON CONFLICT DO NOTHING",[randomUUID(),owned.payload.submissionId]);
   await tx.query("UPDATE jobs SET status=$1,last_error=$2,lease_token=NULL,lease_until=NULL,run_after=now()+interval '30 seconds' WHERE id=$3",[canRetry?"PENDING":"MANUAL_REVIEW",issue,job.id]);
  });
 }finally{clearInterval(heartbeat);await db.end();}
}
