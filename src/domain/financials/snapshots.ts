import { evaluateCurrentPolicy } from "../policy/store";
import { syncCreditReview } from "../credit/review";
import { randomUUID, createHash } from "node:crypto";
import pg from "pg";
import { z } from "zod";
import { jobConnection } from "../../workflows/document-jobs";
import { assumptionsSchema, FinancialInput, calculateFinancials, calculationVersion, FinancialResult } from "./engine";
import { WorkflowError } from "../../workflows/transition";

export async function financialInput(db: pg.Client, applicationId: string) {
  const rows = (await db.query(`SELECT f.id AS "factId",f.key,f.period,f.unit,f.value_json,
    e.id AS "evidenceId",d.id AS "documentId",e.locator,m.mode AS "sourceMode",d.sha256 AS "sourceHash",d.version AS "documentVersion"
    FROM fact_selections s JOIN facts f ON f.id=s.fact_id AND f.application_id=s.application_id
    JOIN evidence e ON e.id=f.evidence_id AND e.application_id=f.application_id
    JOIN documents d ON d.id=e.document_id AND d.application_id=f.application_id
    JOIN applications a ON a.id=d.application_id
    LEFT JOIN model_runs m ON m.id=f.model_run_id AND m.case_id=f.application_id
    JOIN document_pages p ON p.document_id=d.id AND p.page=(e.locator->>'page')::int AND p.source_hash=d.sha256
    WHERE s.application_id=$1 AND s.key=f.key AND s.period=f.period AND s.entity_key=f.entity_key
    AND (a.business_name IS NULL OR lower(btrim(regexp_replace(d.entity,'\\s+',' ','g')))=lower(btrim(regexp_replace(a.business_name,'\\s+',' ','g'))))
    AND f.origin='REVIEWED' AND f.status='REVIEWED' AND d.status='READY' AND d.extraction_status='PARSED'
    AND e.source_hash=d.sha256 AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id=d.id)
    ORDER BY f.key,f.period,f.id`, [applicationId])).rows;
  const facts: FinancialInput["facts"] = rows.map(row => ({
    key:row.key,period:row.period,unit:row.unit,value:typeof row.value_json?.value === "string" ? row.value_json.value : null,
    factId:row.factId,evidenceId:row.evidenceId,documentId:row.documentId,page:row.locator.page,
    sourceHash:row.sourceHash,sourceMode:row.sourceMode ?? "unknown",documentVersion:row.documentVersion,
  }));
  const assumption = (await db.query("SELECT id,values_json FROM financial_assumptions WHERE application_id=$1 ORDER BY revision DESC LIMIT 1",[applicationId])).rows[0];
  const documents = (await db.query("SELECT id,sha256,version,status,extraction_status,replaces_id FROM documents WHERE application_id=$1 ORDER BY id",[applicationId])).rows;
  const resolutions=(await db.query("SELECT id,basis_hash,evidence_id,source_hash FROM query_resolutions WHERE application_id=$1 ORDER BY id",[applicationId])).rows;
  const documentReviews=(await db.query("SELECT r.id,r.document_id,r.source_hash FROM document_reviews r JOIN documents d ON d.id=r.document_id WHERE d.application_id=$1 ORDER BY r.id",[applicationId])).rows;
  const gstIdentity=(await db.query(`SELECT id,value_json FROM facts WHERE application_id=$1 AND key='gstin' AND period='CURRENT'
    AND origin='DECLARED' AND (value_json->>'borrowerConfirmed'='true' OR value_json->>'identityConfirmed'='true')
    ORDER BY created_at DESC,id DESC LIMIT 1`,[applicationId])).rows[0];
  const input = {schemaVersion:2,gstIdentity:gstIdentity ? {factId:gstIdentity.id,gstin:gstIdentity.value_json.value} : null,resolutions,documentReviews,facts,assumptions:assumption ? assumptionsSchema.parse(assumption.values_json) : null,
    assumptionRevisionId:assumption?.id ?? null,documents};
  const hash = createHash("sha256").update(JSON.stringify({calculationVersion,...input})).digest("hex");
  return {input,hash};
}

async function authorized(db: pg.Client, actorId: string, applicationId: string, analystOnly = false) {
  const actor = (await db.query("SELECT * FROM users WHERE id=$1 AND active",[actorId])).rows[0];
  const app = (await db.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE",[applicationId])).rows[0];
  if (!actor || !app || app.tenant_id !== actor.tenant_id ||
      (analystOnly ? actor.role !== "ANALYST" || app.analyst_id !== actor.id : actor.role !== "ADMIN" && app.analyst_id !== actor.id))
    throw new WorkflowError(404,"Case unavailable.");
  if (!["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW","HOLD","REJECTED","CREDIT_APPROVED","CAM_DRAFT","CAM_APPROVED"].includes(app.state))
    throw new WorkflowError(422,"Current review required.");
  return app;
}

export async function saveAssumptions(actorId: string, applicationId: string, expectedVersion: number, requestId: string, raw: unknown) {
  z.object({applicationId:z.uuid(),requestId:z.uuid(),expectedVersion:z.number().int().positive()}).parse({applicationId,requestId,expectedVersion});
  const values = assumptionsSchema.parse(raw);
  const db = await jobConnection();
  try {
    await db.query("BEGIN");
    const app = await authorized(db,actorId,applicationId,true);
    const key = "assumptions/" + applicationId + "/" + requestId;
    const previous = (await db.query("SELECT actor_id,payload FROM workflow_events WHERE idempotency_key=$1",[key])).rows[0];
    if (previous) {
      if (previous.actor_id !== actorId || JSON.stringify(assumptionsSchema.parse(previous.payload.values)) !== JSON.stringify(values))
        throw new WorkflowError(409,"Request already used.");
      await db.query("COMMIT"); return;
    }
    if (app.version !== expectedVersion) throw new WorkflowError(409,"Case changed. Refresh before confirming.");
    const revision = Number((await db.query("SELECT COALESCE(MAX(revision),0)+1 AS next FROM financial_assumptions WHERE application_id=$1",[applicationId])).rows[0].next);
    const id = randomUUID(),eventId = randomUUID();
    await db.query("INSERT INTO financial_assumptions(id,application_id,revision,actor_id,values_json) VALUES($1,$2,$3,$4,$5)",[id,applicationId,revision,actorId,values]);
    await db.query("UPDATE applications SET version=version+1,current_analysis_id=NULL,updated_at=now() WHERE id=$1",[applicationId]);
    await db.query("INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,payload,idempotency_key) VALUES($1,$2,$3,'financial.assumptions_confirmed',$4,$5,$6)",
      [eventId,applicationId,actorId,requestId,{schemaVersion:1,assumptionsId:id,values},key]);
    await db.query("INSERT INTO jobs(id,event_id,type,payload,idempotency_key) VALUES($1,$2,'analysis.requested',$3,$4)",[randomUUID(),eventId,{schemaVersion:1,applicationId},key]);
    await db.query("COMMIT");
  } catch(error) {await db.query("ROLLBACK");throw error;}
  finally {await db.end();}
}

export async function requestAnalysis(actorId: string, applicationId: string) {
  z.uuid().parse(applicationId);
  const db = await jobConnection();
  try {
    await db.query("BEGIN");
    await authorized(db,actorId,applicationId);
    const {hash} = await financialInput(db,applicationId);
    const key = "analysis-request/" + applicationId + "/" + hash;
    const eventId = randomUUID();
    await db.query(`INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,payload,idempotency_key)
      VALUES($1,$2,$3,'analysis.requested',$4,$5,$6) ON CONFLICT(idempotency_key) DO NOTHING`,
      [eventId,applicationId,actorId,randomUUID(),{schemaVersion:1,applicationId},key]);
    await db.query(`INSERT INTO jobs(id,event_id,type,payload,idempotency_key)
      SELECT $1,id,'analysis.requested',$2,$3 FROM workflow_events WHERE idempotency_key=$3
      ON CONFLICT(idempotency_key) DO NOTHING`,[randomUUID(),{schemaVersion:1,applicationId},key]);
    await db.query("COMMIT");
  } catch(error) {await db.query("ROLLBACK");throw error;}
  finally {await db.end();}
}

export async function currentFinancials(applicationId: string) {
  const db = await jobConnection();
  try {
    const {input,hash} = await financialInput(db,applicationId);
    const pinned=(await db.query("SELECT current_analysis_id FROM applications WHERE id=$1 AND state='SUBMITTED'",[applicationId])).rows[0];
    if(pinned?.current_analysis_id) {
      const sent=(await db.query("SELECT * FROM analyses WHERE id=$1 AND application_id=$2",[pinned.current_analysis_id,applicationId])).rows[0];
      if(sent) return {input:sent.inputs_json as typeof input,hash:sent.input_hash as string,snapshot:{id:sent.id,result:{...sent.metrics_json,forecast:sent.forecast_json} as FinancialResult}};
    }
    const snapshot = (await db.query("SELECT * FROM analyses WHERE application_id=$1 AND input_hash=$2 AND calc_version=$3",[applicationId,hash,calculationVersion])).rows[0];
    return {input,hash,snapshot: snapshot ? {id:snapshot.id,result:{...snapshot.metrics_json,forecast:snapshot.forecast_json} as FinancialResult} : null};
  } finally {await db.end();}
}

export async function claimFinancialJob(db: pg.Client) {
  await db.query("UPDATE jobs SET status='MANUAL_REVIEW',lease_token=NULL,lease_until=NULL,last_error='Analysis lease exhausted' WHERE type IN ('fact.selected','document.parsed','analysis.requested') AND status='RUNNING' AND lease_until<now() AND attempt>=3");
  return (await db.query(`WITH candidate AS (
    SELECT id FROM jobs WHERE type IN ('fact.selected','document.parsed','analysis.requested') AND attempt<3 AND
    ((status='PENDING' AND run_after<=now()) OR (status='RUNNING' AND lease_until<now()))
    ORDER BY run_after,id FOR UPDATE SKIP LOCKED LIMIT 1)
    UPDATE jobs SET status='RUNNING',attempt=attempt+1,lease_token=$1,lease_until=now()+interval '60 seconds'
    FROM candidate WHERE jobs.id=candidate.id RETURNING jobs.*`,[randomUUID()])).rows[0];
}

export async function processFinancialJob(job: {id:string;lease_token:string}) {
  const db = await jobConnection();
  try {
    await db.query("BEGIN");
    const owned = (await db.query(`SELECT e.application_id,e.actor_id,e.correlation_id,e.id AS event_id FROM jobs j
      JOIN workflow_events e ON e.id=j.event_id WHERE j.id=$1 AND j.lease_token=$2 AND j.status='RUNNING'
      AND j.lease_until>clock_timestamp() FOR UPDATE OF j`,[job.id,job.lease_token])).rows[0];
    if (!owned) {await db.query("ROLLBACK");return;}
    const app = (await db.query("SELECT state FROM applications WHERE id=$1 FOR UPDATE",[owned.application_id])).rows[0];
    if (["CREDIT_APPROVED","CAM_DRAFT","CAM_APPROVED","SUBMITTED"].includes(app.state)) throw new Error("Pinned review state");
    const {input,hash} = await financialInput(db,owned.application_id);
    const {forecast,...metrics} = calculateFinancials({facts:input.facts,assumptions:input.assumptions});
    await db.query(`INSERT INTO analyses(id,application_id,input_hash,inputs_json,metrics_json,forecast_json,calc_version)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(application_id,input_hash,calc_version) DO NOTHING`,
      [randomUUID(),owned.application_id,hash,input,metrics,JSON.stringify(forecast),calculationVersion]);
    const analysis = (await db.query("SELECT id FROM analyses WHERE application_id=$1 AND input_hash=$2 AND calc_version=$3",[owned.application_id,hash,calculationVersion])).rows[0];
    await db.query("UPDATE applications SET current_analysis_id=$1 WHERE id=$2",[analysis.id,owned.application_id]);
    await syncCreditReview(db,owned.application_id,analysis.id);
    await evaluateCurrentPolicy(db,owned.application_id,analysis.id,{facts:input.facts,assumptions:input.assumptions},metrics);
    const eventKey = "analysis-completed/" + analysis.id;
    await db.query(`INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,causation_id,payload,idempotency_key)
      VALUES($1,$2,$3,'analysis.completed',$4,$5,$6,$7) ON CONFLICT(idempotency_key) DO NOTHING`,
      [randomUUID(),owned.application_id,owned.actor_id,owned.correlation_id,owned.event_id,{schemaVersion:1,analysisId:analysis.id,executor:"WORKER"},eventKey]);
    await db.query(`INSERT INTO jobs(id,event_id,type,payload,idempotency_key)
      SELECT $1,id,'analysis.completed',$2,$3 FROM workflow_events WHERE idempotency_key=$3
      ON CONFLICT(idempotency_key) DO NOTHING`,[randomUUID(),{schemaVersion:1,analysisId:analysis.id},eventKey]);
    const finished = await db.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2 AND lease_until>clock_timestamp()",[job.id,job.lease_token]);
    if (finished.rowCount !== 1) throw new Error("Lease expired");
    await db.query("COMMIT");
  } catch {
    await db.query("ROLLBACK");
    await db.query(`UPDATE jobs SET status=CASE WHEN attempt>=3 THEN 'MANUAL_REVIEW' ELSE 'PENDING' END,
      run_after=now()+interval '10 seconds',lease_token=NULL,lease_until=NULL,last_error='Analysis failed. Check current reviewed inputs.'
      WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now()`,[job.id,job.lease_token]);
  } finally {await db.end();}
}
