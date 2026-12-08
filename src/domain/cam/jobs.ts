import pg from "pg";
import { randomUUID,createHash } from "node:crypto";
import { z } from "zod";
import { CamAdapter,camAdapter,camPromptVersion } from "../../adapters/cam-narrative";
import { storePdf } from "../../adapters/private-storage";
import { jobConnection } from "../../workflows/document-jobs";
import { requireCurrentApproval } from "../credit/review";
import { loadContext,lockedCase,digest } from "./context";
import { validateNarrative,Narrative } from "./schema";
import { renderCam } from "./render";
import { event,transaction } from "./service";

export async function claimCamJob(db:pg.Client) {
  await db.query("UPDATE jobs SET status='MANUAL_REVIEW',lease_token=NULL,lease_until=NULL,last_error='CAM lease exhausted' WHERE type='cam.generate' AND status='RUNNING' AND lease_until<now() AND attempt>=3");
  return (await db.query(`WITH candidate AS (SELECT id FROM jobs WHERE type='cam.generate' AND attempt<3 AND
    ((status='PENDING' AND run_after<=now()) OR (status='RUNNING' AND lease_until<now())) ORDER BY run_after,id FOR UPDATE SKIP LOCKED LIMIT 1)
    UPDATE jobs SET status='RUNNING',attempt=attempt+1,lease_until=now()+interval '60 seconds',lease_token=$1,updated_at=now()
    FROM candidate WHERE jobs.id=candidate.id RETURNING jobs.*`,[randomUUID()])).rows[0];
}
export async function processCamJob(job:{id:string;lease_token:string;payload:unknown},adapter:CamAdapter=camAdapter) {
  const db=await jobConnection();let runId:string|undefined;
  const started=Date.now();
  const heartbeat=setInterval(()=>{void db.query("UPDATE jobs SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now()",[job.id,job.lease_token]).catch(()=>{});},15000);
  try {
    const payload=z.object({applicationId:z.uuid(),actorId:z.uuid(),creditApprovalId:z.uuid(),bindingHash:z.string(),version:z.number(),sourceCamId:z.uuid().nullable(),sections:z.unknown()}).passthrough().parse(job.payload);
    const prepared=await transaction(async tx=>{
      const app=await lockedCase(tx,payload.actorId,payload.applicationId,payload.version);
      if(app.state!=="CAM_DRAFT") throw new Error("Stale CAM request");
      const context=await loadContext(tx,app.id),approval=await requireCurrentApproval(tx,app.id,"CREDIT",context.bindingHash);
      if(approval.id!==payload.creditApprovalId||context.bindingHash!==payload.bindingHash) throw new Error("Stale credit approval");
      const revision=Number((await tx.query("SELECT coalesce(max(revision),0)+1 AS revision FROM cams WHERE application_id=$1",[app.id])).rows[0].revision);
      return {context,revision};
    });
    const owned=(await db.query("SELECT id FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now()",[job.id,job.lease_token])).rowCount;
    if(!owned)return;
    let narrative:Narrative;
    if(payload.sourceCamId) narrative=validateNarrative(payload.sections,prepared.context.evidence);
    else {
      runId=randomUUID();
      await db.query("INSERT INTO model_runs(id,case_id,purpose,model,mode,prompt_version,schema_version,input_hash,status) VALUES($1,$2,'CAM',$3,$4,$5,1,$6,'RUNNING')",
        [runId,payload.applicationId,process.env.MODE==="live"?process.env.LLM_MODEL??"unconfigured":"explicit-replay",process.env.MODE==="live"?"live":"replay",camPromptVersion,digest(prepared.context)]);
      let validated:Narrative|undefined;
      for(let attempt=0;attempt<2;attempt++) {
        try{const output=await adapter({hash:digest(prepared.context),context:prepared.context,retry:attempt>0});
        await db.query("UPDATE model_runs SET provider_id=$1 WHERE id=$2",[output.providerId,runId]);
        validated=validateNarrative(output.raw,prepared.context.evidence);break;}catch(error){if(attempt===1)throw error;}
      }
      narrative=validated!;
    }
    const bytes=await renderCam(prepared.context,narrative,prepared.revision,{actorId:payload.actorId,creditApprovalId:payload.creditApprovalId});
    const sha256=createHash("sha256").update(bytes).digest("hex"),objectKey=payload.applicationId+"/"+sha256+".pdf";
    await storePdf(objectKey,bytes);
    await transaction(async tx=>{
      const app=await lockedCase(tx,payload.actorId,payload.applicationId,payload.version);
      const lease=(await tx.query("SELECT id FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE",[job.id,job.lease_token])).rowCount;
      if(!lease)return;
      const context=await loadContext(tx,app.id),approval=await requireCurrentApproval(tx,app.id,"CREDIT",context.bindingHash);
      if(app.state!=="CAM_DRAFT"||approval.id!==payload.creditApprovalId||context.bindingHash!==payload.bindingHash) throw new Error("Stale CAM request");
      const camId=randomUUID();
      await tx.query(`INSERT INTO cams(id,application_id,analysis_id,evaluation_id,credit_approval_id,revision,sections_json,context_json,binding_hash,object_key,sha256,mode,model_run_id,actor_id,source_cam_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,[camId,app.id,context.analysisId,context.evaluationId,approval.id,prepared.revision,narrative,prepared.context,context.bindingHash,objectKey,sha256,process.env.MODE==="live"?"live":"replay",runId??null,payload.actorId,payload.sourceCamId]);
      await tx.query("UPDATE applications SET current_cam_id=$1,version=version+1 WHERE id=$2",[camId,app.id]);
      if(runId) await tx.query("UPDATE model_runs SET status='SUCCEEDED',duration_ms=$1 WHERE id=$2",[Date.now()-started,runId]);
      await event(tx,app.id,payload.actorId,"cam.generated","cam-generated/"+job.id,{schemaVersion:1,camId,revision:prepared.revision,sha256,mode:process.env.MODE==="live"?"live":"replay"});
      await tx.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL WHERE id=$1",[job.id]);
    });
  } catch(error) {
    const text=error instanceof Error?error.message:'';
    const code=/stale|changed|version|approval/i.test(text)?'CAM_STALE':/evidence|quotation|Source claim/i.test(text)?'CAM_SOURCE_EVIDENCE_INVALID':/narrative|Numbers|controlled|claim|sections/i.test(text)?'CAM_NARRATIVE_INVALID':/model|response|configuration|fetch|timeout/i.test(text)?'CAM_PROVIDER_UNAVAILABLE':'CAM_GENERATION_FAILED';
    const detail=code==='CAM_SOURCE_EVIDENCE_INVALID'?'A source quotation could not be bound to indexed evidence. Request a new draft.':code==='CAM_STALE'?'Case inputs or approval changed. Review current credit approval before requesting a new draft.':code==='CAM_NARRATIVE_INVALID'?'The model narrative failed the controlled content checks. Request a new draft.':code==='CAM_PROVIDER_UNAVAILABLE'?'The model did not complete a valid response. Check model access or retry.':'CAM rendering or generation failed. Check the worker and request a new draft.';
    if(runId) await db.query("UPDATE model_runs SET status='ERROR',duration_ms=$1,issue_code=$3,issue_message=$4 WHERE id=$2 AND status='RUNNING'",[Date.now()-started,runId,code,detail]);
    await db.query("UPDATE jobs SET status='MANUAL_REVIEW',last_error=$3,lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2 AND status='RUNNING'",[job.id,job.lease_token,code+": "+detail]);
  } finally {clearInterval(heartbeat);await db.end();}
}
