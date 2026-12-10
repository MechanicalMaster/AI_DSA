import pg from "pg";
import { createHash } from "node:crypto";
import { WorkflowError } from "../../workflows/transition";
import { financialInput } from "../financials/snapshots";
import { FinancialResult,FinancialInput } from "../financials/engine";
import { EvidenceRef } from "./schema";
import { evaluatePolicy } from "../policy/engine";
import { VarianceResult } from "../credit/variance";
export const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export async function lockedCase(db:pg.Client,actorId:string,id:string,version?:number) {
  const app=(await db.query("SELECT a.*,COALESCE(a.business_name,b.display_name) AS display_name FROM applications a JOIN borrowers b ON b.id=a.borrower_id WHERE a.id=$1 FOR UPDATE OF a",[id])).rows[0];
  const actor=(await db.query("SELECT * FROM users WHERE id=$1 AND active",[actorId])).rows[0];
  if(!app||!actor||actor.role!=="ANALYST"||app.analyst_id!==actorId||app.tenant_id!==actor.tenant_id) throw new WorkflowError(404,"Case unavailable.");
  if(version!==undefined&&app.version!==version) throw new WorkflowError(409,"Case changed. Refresh before continuing.");
  return app;
}
export async function loadContext(db:pg.Client,id:string) {
  const app=(await db.query("SELECT a.*,COALESCE(a.business_name,b.display_name) AS display_name FROM applications a JOIN borrowers b ON b.id=a.borrower_id WHERE a.id=$1",[id])).rows[0];
  if(!app?.current_analysis_id) throw new WorkflowError(409,"Current analysis required.");
  const analysis=(await db.query("SELECT * FROM analyses WHERE id=$1 AND application_id=$2",[app.current_analysis_id,id])).rows[0];
  const current=await financialInput(db,id);
  if(current.hash!==analysis.input_hash) throw new WorkflowError(409,"Analysis is stale.");
  const evaluation=(await db.query(`SELECT e.*,p.content_hash,p.lender_name,p.version AS policy_version,p.terms_json FROM evaluations e JOIN policies p ON p.id=e.policy_id
    WHERE e.analysis_id=$1 AND e.application_id=$2 AND p.id=(SELECT id FROM policies ORDER BY version DESC,published_at DESC LIMIT 1)`,[analysis.id,id])).rows[0];
  if(!evaluation||evaluation.decision!=="PASS") throw new WorkflowError(422,"Current policy must pass.");
  const {assessment,resolutions,evidence}=await caseCamEvidence(db,id,analysis.id);
  const bindingHash=digest({analysisId:analysis.id,inputHash:analysis.input_hash,calcVersion:analysis.calc_version,evaluationId:evaluation.id,policyHash:evaluation.content_hash,results:evaluation.results_json});
  return {schemaVersion:1,applicationId:id,borrower:app.display_name as string,analysisId:analysis.id as string,evaluationId:evaluation.id as string,bindingHash,
    input:current.input as FinancialInput,metrics:analysis.metrics_json as Omit<FinancialResult,"forecast">,forecast:analysis.forecast_json as FinancialResult["forecast"],
    assessment,resolutions,evidence,policy:{lender:evaluation.lender_name as string,version:evaluation.policy_version as number,terms:evaluation.terms_json as {annual_rate_pct:number;tenor_days:number},result:evaluation.results_json as ReturnType<typeof evaluatePolicy>}};
}
export type CamContext=Awaited<ReturnType<typeof loadContext>>;

export async function caseCamEvidence(db:pg.Client,id:string,analysisId:string) {
  const assessment=(await db.query("SELECT result_json FROM credit_assessments WHERE analysis_id=$1",[analysisId])).rows[0]?.result_json as VarianceResult;
  const resolutions=(await db.query("SELECT id,reason,resolution_method,evidence_id,adjustment_inr::text,residual_inr::text,basis_hash FROM query_resolutions WHERE application_id=$1 ORDER BY created_at,id",[id])).rows;
  const evidence=(await db.query(`SELECT e.id,e.document_id AS "documentId",(e.locator->>'page')::int AS page,e.quote,e.source_hash AS "sourceHash"
    FROM evidence e JOIN documents d ON d.id=e.document_id AND d.application_id=e.application_id
    WHERE e.application_id=$1 AND d.status='READY' AND d.type<>'BUREAU' AND d.declared_type IS DISTINCT FROM 'BUREAU' AND d.extraction_status='PARSED' AND d.sha256=e.source_hash
    AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id IN (d.id,d.parent_id)) ORDER BY e.id`,[id])).rows as EvidenceRef[];
  return {assessment,resolutions,evidence};
}
