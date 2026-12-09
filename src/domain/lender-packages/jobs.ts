import type pg from "pg";
import { randomUUID } from "node:crypto";
import { emailAdapter, EmailRejected, type EmailAdapter } from "../../adapters/email";
import { release02Features } from "../release02/features";
import { event, transaction } from "../cam/service";
import { dispatchPrerequisites } from "./service";

export async function claimLenderSend(db:pg.Client) {
  if(!release02Features().LENDER_V2) return null;
  await db.query(`WITH expired AS (
    UPDATE jobs SET status='MANUAL_REVIEW',lease_token=NULL,lease_until=NULL,last_error='Lender dispatch interrupted'
    WHERE type='lender.send' AND status='RUNNING' AND lease_until<=now() RETURNING payload
  ) UPDATE lender_packages SET status=CASE WHEN status='SENDING' THEN 'UNKNOWN_DELIVERY' ELSE 'CANCELLED' END,
    issue='Dispatch interrupted. Verify delivery before any further action.',updated_at=now()
  WHERE status IN ('QUEUED','SENDING') AND id::text IN (SELECT payload->>'packageId' FROM expired)`);
  return (await db.query(`WITH next AS (
    SELECT id FROM jobs WHERE type='lender.send' AND status='PENDING' AND run_after<=now()
    ORDER BY run_after,id FOR UPDATE SKIP LOCKED LIMIT 1
  ) UPDATE jobs SET status='RUNNING',attempt=attempt+1,lease_token=$1,lease_until=now()+interval '90 seconds',updated_at=now()
  FROM next WHERE jobs.id=next.id RETURNING jobs.*`,[randomUUID()])).rows[0];
}

type Job = {id:string;lease_token:string;event_id:string;idempotency_key:string;payload:{applicationId:string;packageId:string}};

export async function processLenderSend(job:Job, adapter:EmailAdapter=emailAdapter) {
  const {applicationId,packageId}=job.payload;
  let dispatched=false;
  const lease=async(db:pg.Client)=>(await db.query(`SELECT id FROM jobs WHERE id=$1 AND lease_token=$2 AND type='lender.send'
    AND status='RUNNING' AND lease_until>now() FOR UPDATE`,[job.id,job.lease_token])).rowCount;
  try {
    const prepared=await transaction(async db=>{
      await db.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE",[applicationId]);
      if(!await lease(db)) return null;
      const actor=(await db.query("SELECT actor_id FROM workflow_events WHERE id=$1 AND application_id=$2",[job.event_id,applicationId])).rows[0];
      if(!actor?.actor_id) throw Error("Missing dispatch actor");
      const {row,pdf}=await dispatchPrerequisites(db,actor.actor_id,applicationId,packageId);
      if(row.status!=="QUEUED") throw Error("Package is not queued");
      await db.query("UPDATE lender_packages SET status='SENDING',updated_at=now() WHERE id=$1",[packageId]);
      const revision=(await db.query("SELECT revision FROM lender_catalog_versions WHERE id=$1",[row.publication_id])).rows[0].revision;
      return {row,pdf,actorId:actor.actor_id,revision};
    });
    if(!prepared) return;
    dispatched=true;
    const {row,pdf,actorId,revision}=prepared;
    const result=await adapter({submissionId:packageId,applicationId,revision,recipient:row.recipient,
      sha256:row.sha256,pdf,idempotencyKey:job.idempotency_key,mode:row.mode,lender:row.lender_name});
    if(!result.providerId||result.mode!==row.mode) throw Error("Uncertain provider response");
    await transaction(async db=>{
      await db.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE",[applicationId]);
      if(!await lease(db)) return;
      await db.query(`UPDATE lender_packages SET status=$2,provider_message_id=$3,sent_at=now(),updated_at=now()
        WHERE id=$1 AND status='SENDING'`,[packageId,result.mode==="live"?"ACCEPTED":"REPLAY_ACCEPTED",result.providerId]);
      await event(db,applicationId,actorId,"lender.send_result","lender-dispatched/"+packageId,
        {schemaVersion:1,packageId,mode:result.mode,providerId:result.providerId,sha256:row.sha256});
      await db.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL WHERE id=$1",[job.id]);
    });
  } catch(error) {
    const status=!dispatched?"CANCELLED":error instanceof EmailRejected?"FAILED":"UNKNOWN_DELIVERY";
    const issue=status==="CANCELLED"?"Send prerequisites changed.":status==="FAILED"?"Provider explicitly rejected the package.":"Delivery is uncertain. Reconcile before any further action.";
    await transaction(async db=>{
      await db.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE",[applicationId]);
      if(!await lease(db)) return;
      await db.query(`UPDATE lender_packages SET status=$2,issue=$3,updated_at=now() WHERE id=$1 AND status IN ('QUEUED','SENDING')`,
        [packageId,status,issue]);
      await db.query("UPDATE jobs SET status='MANUAL_REVIEW',lease_token=NULL,lease_until=NULL,last_error=$2 WHERE id=$1",[job.id,issue]);
    });
  }
}
