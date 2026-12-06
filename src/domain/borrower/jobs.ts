import pg from "pg";
import { randomUUID } from "node:crypto";
import { jobConnection } from "../../workflows/document-jobs";
import { transaction,event } from "../cam/service";
import { AuthEmailAdapter,authEmailAdapter,authBodySchema } from "../../adapters/auth-email";
import { allowedRecipient,EmailRejected } from "../../adapters/email";
import { openMail,authHash,equalHash } from "./crypto";
export async function claimAuthMailJob(db:pg.Client) {
 await db.query(`WITH expired AS (UPDATE jobs SET status='MANUAL_REVIEW',lease_token=NULL,lease_until=NULL,last_error='Authentication mail interrupted; do not blindly resend'
  WHERE type='auth_mail.send' AND status='RUNNING' AND lease_until<now() RETURNING payload)
  UPDATE auth_mail SET status='UNKNOWN_DELIVERY',issue='Acceptance uncertain. Revoke/reissue the invitation or request a new code.',updated_at=now()
  WHERE id::text IN (SELECT payload->>'mailId' FROM expired) AND status IN ('PENDING','SENDING')`);
 return (await db.query(`WITH candidate AS (SELECT id FROM jobs WHERE type='auth_mail.send' AND status='PENDING' AND attempt<3 AND run_after<=now()
  ORDER BY run_after,id FOR UPDATE SKIP LOCKED LIMIT 1)
  UPDATE jobs SET status='RUNNING',attempt=attempt+1,lease_until=now()+interval '60 seconds',lease_token=$1,updated_at=now()
  FROM candidate WHERE jobs.id=candidate.id RETURNING jobs.*`,[randomUUID()])).rows[0];
}
export async function processAuthMailJob(job:{id:string;lease_token:string},adapter:AuthEmailAdapter=authEmailAdapter) {
 const db=await jobConnection();let dispatched=false;
 const heartbeat=setInterval(()=>{void db.query("UPDATE jobs SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now()",[job.id,job.lease_token]).catch(()=>{});},15000);
 try {
  const prepared=await transaction(async tx=>{
   const owned=(await tx.query("SELECT * FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE",[job.id,job.lease_token])).rows[0];
   if(!owned)return null;
   const mail=(await tx.query(`SELECT m.*,i.revoked_at,i.email AS confirmed_email,i.token_hash,i.expires_at AS invitation_expiry,c.consumed_at,c.code_hash,c.expires_at AS code_expiry,
    (m.expires_at>now() AND i.expires_at>now() AND (m.kind<>'OTP' OR (c.id IS NOT NULL AND c.expires_at>now()))) AS valid_time
    FROM auth_mail m JOIN invitations i ON i.id=m.invitation_id LEFT JOIN otp_challenges c ON c.id=m.challenge_id AND c.invitation_id=m.invitation_id WHERE m.id::text=$1 FOR UPDATE OF m`,[owned.payload.mailId])).rows[0];
   if(!mail||mail.status!=="PENDING"||mail.revoked_at||!mail.valid_time||mail.consumed_at) {
    if(mail&&mail.status==="PENDING")await tx.query("UPDATE auth_mail SET status='CANCELLED',issue='Expired, revoked or superseded credential.' WHERE id=$1",[mail.id]);
    await tx.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL WHERE id=$1",[job.id]);return null;
   }
   allowedRecipient(mail.recipient);
   const body=authBodySchema.parse(openMail(mail.id,mail.encrypted_body));
   if(body.kind!==mail.kind||mail.recipient!==mail.confirmed_email)throw new Error("Credential mail binding mismatch");
   if(body.kind==="INVITATION"?!equalHash(authHash("invite",body.token),mail.token_hash):!equalHash(authHash("otp/"+mail.challenge_id,body.code),mail.code_hash))throw new Error("Credential source mismatch");
   await tx.query("UPDATE auth_mail SET status='SENDING',updated_at=now() WHERE id=$1",[mail.id]);
   return {mail,body};
  });
  if(!prepared)return;
  dispatched=true;
  const result=await adapter({id:prepared.mail.id,recipient:prepared.mail.recipient,mode:prepared.mail.mode,body:prepared.body});
  if(result.mode!==prepared.mail.mode||!result.providerId)throw new Error("Invalid mail acknowledgement");
  await transaction(async tx=>{
   const owned=(await tx.query("SELECT id FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE",[job.id,job.lease_token])).rowCount;
   if(!owned)return;
   await tx.query("UPDATE auth_mail SET status=$1,provider_message_id=$2,sent_at=now(),issue=NULL,updated_at=now() WHERE id=$3 AND status='SENDING'",[result.mode==="live"?"ACCEPTED":"REPLAY_ACCEPTED",result.providerId,prepared.mail.id]);
   await event(tx,prepared.mail.application_id,null,"auth_mail.accepted","auth-mail-accepted/"+prepared.mail.id,{schemaVersion:1,actorType:"SYSTEM",mailId:prepared.mail.id,providerId:result.providerId,mode:result.mode});
   await tx.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL WHERE id=$1",[job.id]);
  });
 }catch(error) {
  await transaction(async tx=>{
   const owned=(await tx.query("SELECT * FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' FOR UPDATE",[job.id,job.lease_token])).rows[0];if(!owned)return;
   const rejected=error instanceof EmailRejected,retry=rejected&&error.retryable&&owned.attempt<3;
   const status=!dispatched?"CANCELLED":rejected?(retry?"PENDING":"FAILED"):"UNKNOWN_DELIVERY";
   const issue="Authentication mail unavailable. Revoke/reissue the invitation or request a new code; uncertain sends are not retried.";
   await tx.query("UPDATE auth_mail SET status=$1,issue=$2,updated_at=now() WHERE id::text=$3 AND status IN ('PENDING','SENDING')",[status,issue,owned.payload.mailId]);
   await tx.query("UPDATE jobs SET status=$1,last_error=$2,lease_token=NULL,lease_until=NULL,run_after=now()+interval '30 seconds' WHERE id=$3",[retry?"PENDING":"MANUAL_REVIEW",issue,job.id]);
  });
 }finally{clearInterval(heartbeat);await db.end();}
}
