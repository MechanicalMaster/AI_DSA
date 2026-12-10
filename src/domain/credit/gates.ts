import { gstIdentityReady } from "../applications/gst-identity";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { jobConnection } from "../../workflows/document-jobs";
import { WorkflowError } from "../../workflows/transition";
import { financialInput } from "../financials/snapshots";
import { FinancialResult } from "../financials/engine";

export async function reviewDocument(actorId:string,documentId:string,expectedVersion:number) {
  z.uuid().parse(documentId);
  const db=await jobConnection();
  try {
    await db.query("BEGIN");
    const document=(await db.query("SELECT * FROM documents WHERE id=$1",[documentId])).rows[0];
    if(!document) throw new WorkflowError(404,"Document unavailable.");
    const app=(await db.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE",[document.application_id])).rows[0];
    const actor=(await db.query("SELECT * FROM users WHERE id=$1 AND active",[actorId])).rows[0];
    if(!actor||actor.role!=="ANALYST"||app.analyst_id!==actor.id||app.tenant_id!==actor.tenant_id) throw new WorkflowError(404,"Document unavailable.");
    if(app.version!==expectedVersion) throw new WorkflowError(409,"Case changed. Refresh before review.");
    if(!["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW"].includes(app.state)||
       document.status!=="READY"||document.extraction_status!=="PARSED"||["COMPOSITE","BUREAU"].includes(document.type)) throw new WorkflowError(422,"Parsed current document required.");
    if((await db.query("SELECT id FROM documents WHERE replaces_id IN ($1,$2)",[documentId,document.parent_id])).rowCount) throw new WorkflowError(422,"Document replaced.");
    const reviewed=await db.query("INSERT INTO document_reviews(id,document_id,source_hash,actor_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id",[randomUUID(),documentId,document.sha256,actorId]);
    if(reviewed.rowCount) {
      await db.query("UPDATE applications SET version=version+1,current_analysis_id=NULL WHERE id=$1",[app.id]);
      const eventId=randomUUID(),key="document-reviewed/"+documentId+"/"+document.sha256;
      await db.query("INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,payload,idempotency_key) VALUES($1,$2,$3,'document.reviewed',$4,$5,$6)",[eventId,app.id,actorId,randomUUID(),{schemaVersion:1,documentId},key]);
      await db.query("INSERT INTO jobs(id,event_id,type,payload,idempotency_key) VALUES($1,$2,'analysis.requested',$3,$4)",[randomUUID(),eventId,{schemaVersion:1,applicationId:app.id},key]);
    }
    await db.query("COMMIT");
  } catch(error) {await db.query("ROLLBACK");throw error;} finally {await db.end();}
}

export async function creditReadiness(actorId:string,applicationId:string,analysisId:string,expectedVersion:number) {
  const db=await jobConnection();
  try {
    await db.query("BEGIN");
    return await creditReadinessIn(db,actorId,applicationId,analysisId,expectedVersion);
  } finally {await db.query("ROLLBACK");await db.end();}
}

export async function creditReadinessIn(db:pg.Client,actorId:string,applicationId:string,analysisId:string,expectedVersion:number,policy:"legacy"|"catalog-bank-a"|"catalog"="legacy") {
    const app=(await db.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE",[applicationId])).rows[0];
    const actor=(await db.query("SELECT * FROM users WHERE id=$1 AND active",[actorId])).rows[0];
    if(!app||!actor||actor.role!=="ANALYST"||app.analyst_id!==actor.id||app.tenant_id!==actor.tenant_id) throw new WorkflowError(404,"Case unavailable.");
    if(app.version!==expectedVersion) throw new WorkflowError(409,"Case changed.");
    const {input,hash}=await financialInput(db,applicationId);
    const analysis=(await db.query("SELECT * FROM analyses WHERE id=$1 AND application_id=$2",[analysisId,applicationId])).rows[0];
    const blockers:string[]=[];
    if(!analysis||analysis.input_hash!==hash||app.current_analysis_id!==analysisId) blockers.push("A current saved analysis is required.");
    if(["HOLD","REJECTED"].includes(app.state)||(app.state==="SUBMITTED"&&policy==="legacy")) blockers.push("Reopen the case for current credit review.");
    const assessment=(await db.query("SELECT result_json FROM credit_assessments WHERE analysis_id=$1",[analysisId])).rows[0]?.result_json;
    if(!assessment||assessment.status==="UNKNOWN") blockers.push("Aligned GST and audited revenue evidence is incomplete.");
    const open=(await db.query("SELECT id FROM credit_findings WHERE application_id=$1 AND status<>'RESOLVED'",[applicationId])).rowCount;
    if(open) blockers.push("Resolve all material credit queries with evidence.");
    const reviewed=(await db.query(`SELECT DISTINCT d.type FROM documents d JOIN document_reviews r ON r.document_id=d.id AND r.source_hash=d.sha256
      WHERE d.application_id=$1 AND d.status='READY' AND d.extraction_status='PARSED'
      AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id IN (d.id,d.parent_id))`,[applicationId])).rows.map(r=>r.type);
    if(!["FINANCIALS","BANK","GST"].every(t=>reviewed.includes(t))) blockers.push("Review financials, bank and GST documents.");
    if(!await gstIdentityReady(db,applicationId)) blockers.push("Confirm borrower GSTIN and match the GST Entity Profile to the borrower before approval.");
    if(!input.facts.some(f=>f.key==="constitution"&&f.value!==null&&f.unit==="TEXT")) blockers.push("Confirm constitution and critical identity facts.");
    if(!input.assumptions?.inventoryPurposeVerified) blockers.push("Confirm funding purpose.");
    if(analysis) {
      const metrics=analysis.metrics_json as Omit<FinancialResult,"forecast">;
      if(metrics.recommendation.decision!=="INDICATIVE_INVENTORY_FINANCE") blockers.push("Complete and review the financial proposal.");
    }
    if (policy!=="catalog") {
    const evaluation=(await db.query(`SELECT e.decision FROM evaluations e JOIN policies p ON p.id=e.policy_id
      WHERE e.analysis_id=$1 AND e.application_id=$2 AND p.id=(SELECT id FROM policies ORDER BY version DESC,published_at DESC LIMIT 1)`,[analysisId,applicationId])).rows[0];
    if(!evaluation||evaluation.decision!=="PASS") blockers.push("All five rules of the current lender policy must pass.");
    }
    if(analysis) {
      const metrics=analysis.metrics_json as Omit<FinancialResult,"forecast">;
      if(Object.values(metrics.ratios).some(v=>v===null)||analysis.forecast_json.length!==6||analysis.forecast_json.some((f:{closing:string|null})=>f.closing===null)) blockers.push("All five ratios and six forecast buckets are required.");
    }
    return blockers;
}
