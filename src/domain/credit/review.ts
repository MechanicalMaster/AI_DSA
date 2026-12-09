import { gstIdentityReady } from "../applications/gst-identity";
import pg from "pg";
import { randomUUID,createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { z } from "zod";
import { jobConnection } from "../../workflows/document-jobs";
import { WorkflowError } from "../../workflows/transition";
import { assessVariance,VarianceFact,VarianceResult } from "./variance";

async function rawVariance(db:pg.Client,applicationId:string) {
  const rows=(await db.query(`SELECT f.id,f.key,f.period,f.value_json,e.locator,e.id AS "evidenceId",d.id AS "documentId",d.sha256 AS "sourceHash"
    FROM facts f JOIN evidence e ON e.id=f.evidence_id AND e.application_id=f.application_id
    JOIN documents d ON d.id=e.document_id AND d.application_id=f.application_id
    WHERE f.application_id=$1 AND f.origin='EXTRACTED' AND f.unit='INR' AND ((f.key='revenue' AND d.type='FINANCIALS') OR (f.key='gst_total' AND d.type='GST'))
    AND d.status='READY' AND d.extraction_status='PARSED' AND d.sha256=e.source_hash
    AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id IN (d.id,d.parent_id))`,[applicationId])).rows;
  return assessVariance(rows.map(r=>({id:r.id,key:r.key,period:r.period,value:r.value_json?.value??null,
    evidenceId:r.evidenceId,page:r.locator.page,documentId:r.documentId,sourceHash:r.sourceHash})) as VarianceFact[]);
}

async function validResolution(db:pg.Client,findingId:string,basisHash:string) {
  return (await db.query(`SELECT r.* FROM query_resolutions r JOIN credit_queries q ON q.id=r.query_id
    JOIN evidence e ON e.id=r.evidence_id AND e.application_id=r.application_id
    LEFT JOIN documents d ON d.id=e.document_id AND d.application_id=r.application_id
    WHERE q.finding_id=$1 AND r.basis_hash=$2 AND ((r.resolution_method='COMMENT' AND e.source_kind='INTERACTION' AND e.source_hash=r.source_hash) OR (r.resolution_method='DOCUMENT' AND r.source_hash=d.sha256 AND e.source_hash=d.sha256 AND d.status='READY' AND d.extraction_status='PARSED' AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id IN (d.id,d.parent_id))))
    ORDER BY r.created_at DESC LIMIT 1`,[findingId,basisHash])).rows[0];
}

export async function syncCreditReview(db:pg.Client,applicationId:string,analysisId:string) {
  const variance=await rawVariance(db,applicationId);
  await db.query("INSERT INTO credit_assessments(analysis_id,application_id,result_json) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[analysisId,applicationId,variance]);
  if(!variance.period) return variance;
  const fingerprint="GST_REVENUE/"+variance.period;
  let finding=(await db.query("SELECT * FROM credit_findings WHERE application_id=$1 AND fingerprint=$2",[applicationId,fingerprint])).rows[0];
  if(!finding && variance.status==="MATERIAL") {
    finding=(await db.query(`INSERT INTO credit_findings(id,application_id,fingerprint,analysis_id,basis_hash,status)
      VALUES($1,$2,$3,$4,$5,'OPEN') RETURNING *`,[randomUUID(),applicationId,fingerprint,analysisId,variance.basisHash])).rows[0];
    await db.query("INSERT INTO credit_queries(id,finding_id,question) VALUES($1,$2,$3)",[randomUUID(),finding.id,"Explain the GST/accounting revenue basis difference. Resolve with an analyst comment or optional reconciliation PDF. Internal analyst query; external communication requires a separate approved action."]);
  }
  if(finding) {
    const resolution=await validResolution(db,finding.id,variance.basisHash);
    const status=variance.status==="UNKNOWN"?"UNKNOWN":resolution?"RESOLVED":"OPEN";
    await db.query(`UPDATE credit_findings SET analysis_id=$1,basis_hash=$2,status=$3,
      version=version+CASE WHEN analysis_id<>$1 OR basis_hash<>$2 OR status<>$3 THEN 1 ELSE 0 END,updated_at=now()
      WHERE id=$4`,[analysisId,variance.basisHash,status,finding.id]);
    if(status!=="RESOLVED") await db.query(`UPDATE applications SET state='CREDIT_REVIEW',version=version+1
      WHERE id=$1 AND state IN ('DRAFT','ONBOARDING','COLLECTING','ASSESSING')`,[applicationId]);
  }
  return variance;
}

export async function resolveQuery(actorId:string,queryId:string,raw:unknown) {
  const input=z.object({reason:z.string().trim().min(10).max(2000),evidenceId:z.uuid().optional(),expectedVersion:z.number().int().positive()}).strict().parse(raw);
  z.uuid().parse(queryId);
  const db=await jobConnection();
  try {
    await db.query("BEGIN");
    const query=(await db.query("SELECT q.*,f.application_id,f.id AS finding_id FROM credit_queries q JOIN credit_findings f ON f.id=q.finding_id WHERE q.id=$1",[queryId])).rows[0];
    if(!query) throw new WorkflowError(404,"Query unavailable.");
    const app=(await db.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE",[query.application_id])).rows[0];
    const actor=(await db.query("SELECT * FROM users WHERE id=$1 AND active",[actorId])).rows[0];
    if(!actor||actor.role!=="ANALYST"||actor.tenant_id!==app.tenant_id||app.analyst_id!==actor.id) throw new WorkflowError(404,"Query unavailable.");
    if(app.version!==input.expectedVersion) throw new WorkflowError(409,"Case changed. Refresh before resolving.");
    if(!["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW"].includes(app.state)) throw new WorkflowError(422,"Reopen the case for credit review.");
    const variance=await rawVariance(db,app.id);
    if(variance.amount===null||variance.period===null) throw new WorkflowError(422,"Aligned source values are required.");
    const assessment=app.current_analysis_id ? (await db.query("SELECT result_json FROM credit_assessments WHERE analysis_id=$1",[app.current_analysis_id])).rows[0]?.result_json : null;
    const finding=(await db.query("SELECT fingerprint FROM credit_findings WHERE id=$1",[query.finding_id])).rows[0];
    if(!assessment||assessment.basisHash!==variance.basisHash||finding.fingerprint!=="GST_REVENUE/"+variance.period)
      throw new WorkflowError(409,"Wait for a current comparison before resolving.");
    if(input.evidenceId){
    const adjustment=(await db.query(`SELECT f.*,d.sha256 FROM facts f
      JOIN evidence e ON e.id=f.evidence_id AND e.application_id=f.application_id
      JOIN documents d ON d.id=e.document_id AND d.application_id=f.application_id
      WHERE f.application_id=$1 AND f.evidence_id=$2 AND f.key='reconciliation_adjustment' AND f.period=$3
      AND f.origin='EXTRACTED' AND f.unit='INR' AND d.type='RECONCILIATION' AND d.status='READY'
      AND d.extraction_status='PARSED' AND e.source_hash=d.sha256 AND (f.value_json->>'confidence')::numeric>=0.9
      AND EXISTS(SELECT 1 FROM facts rf JOIN evidence re ON re.id=rf.evidence_id
        WHERE rf.application_id=f.application_id AND re.document_id=d.id AND rf.key='reconciliation_residual'
        AND rf.period=f.period AND rf.unit='INR' AND (rf.value_json->>'value')::numeric=0)
      AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id IN (d.id,d.parent_id)) LIMIT 1`,[app.id,input.evidenceId,variance.period])).rows[0];
    if(!adjustment||adjustment.value_json?.value===null) throw new WorkflowError(422,"Current case reconciliation evidence is required.");
    const amount=new Prisma.Decimal(adjustment.value_json.value);
    const residual=new Prisma.Decimal(variance.amount).sub(amount);
    if(!residual.eq(0)) throw new WorkflowError(422,"Reconciliation must identify a zero residual.");
    await db.query(`INSERT INTO query_resolutions(id,query_id,application_id,basis_hash,reason,evidence_id,source_hash,adjustment_fact_id,adjustment_inr,residual_inr,actor_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10) ON CONFLICT(query_id,basis_hash,evidence_id) DO NOTHING`,
      [randomUUID(),queryId,app.id,variance.basisHash,input.reason,input.evidenceId,adjustment.sha256,adjustment.id,amount.toFixed(2),actorId]);
    }else{
      const evidenceId=randomUUID(),resolutionId=randomUUID(),hash=createHash('sha256').update(JSON.stringify({queryId,basisHash:variance.basisHash,actorId,reason:input.reason})).digest('hex');
      await db.query("INSERT INTO evidence(id,application_id,source_kind,source_id,source_hash,locator,quote) VALUES($1,$2,'INTERACTION',$3,$4,$5,$6)",[evidenceId,app.id,resolutionId,hash,{schemaVersion:1,resolutionMethod:'COMMENT',actorId,queryId},input.reason]);
      await db.query("INSERT INTO query_resolutions(id,query_id,application_id,basis_hash,reason,evidence_id,source_hash,actor_id,resolution_method) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'COMMENT')",[resolutionId,queryId,app.id,variance.basisHash,input.reason,evidenceId,hash,actorId]);
    }
    await db.query("UPDATE credit_findings SET status='RESOLVED',basis_hash=$1,version=version+1 WHERE id=$2",[variance.basisHash,query.finding_id]);
    await db.query("UPDATE applications SET version=version+1,current_analysis_id=NULL WHERE id=$1",[app.id]);
    const eventId=randomUUID(),key="query-resolved/"+queryId+"/"+variance.basisHash+"/"+(input.evidenceId??randomUUID());
    await db.query(`INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,payload,idempotency_key)
      VALUES($1,$2,$3,'query.resolved',$4,$5,$6) ON CONFLICT DO NOTHING`,[eventId,app.id,actorId,randomUUID(),{schemaVersion:2,queryId,evidenceId:input.evidenceId??null,resolutionMethod:input.evidenceId?'DOCUMENT':'COMMENT'},key]);
    await db.query(`INSERT INTO jobs(id,event_id,type,payload,idempotency_key)
      SELECT $1,id,'analysis.requested',$2,$3 FROM workflow_events WHERE idempotency_key=$3 ON CONFLICT DO NOTHING`,[randomUUID(),{schemaVersion:1,applicationId:app.id},key]);
    await db.query("COMMIT");
  } catch(error) {await db.query("ROLLBACK");throw error;}
  finally {await db.end();}
}

export async function requireCurrentApproval(db:pg.Client,applicationId:string,kind:"CREDIT"|"CAM",snapshotHash:string) {
  if(!await gstIdentityReady(db,applicationId)) throw new WorkflowError(422,"Current borrower GSTIN and GST Entity Profile match required.");
  const approval=(await db.query(`SELECT p.* FROM approvals p JOIN applications a ON a.id=p.application_id
    WHERE p.application_id=$1 AND p.kind=$2 AND p.snapshot_hash=$3 AND p.status='ACTIVE'
    AND p.input_version=a.material_version AND
    ((p.kind='CREDIT' AND a.state IN ('CREDIT_APPROVED','CAM_DRAFT','CAM_APPROVED')) OR (p.kind='CAM' AND a.state='CAM_APPROVED'))
    ORDER BY p.created_at DESC LIMIT 1`,[applicationId,kind,snapshotHash])).rows[0];
  if(!approval) throw new WorkflowError(409,"Approval is missing or stale.");
  return approval;
}
