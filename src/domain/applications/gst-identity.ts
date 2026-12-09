import {demoIdentityIn} from "./identity-warning";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction, event } from "../cam/service";
import { digest } from "../cam/context";
import { WorkflowError } from "../../workflows/transition";

export const gstinSchema = z.string().trim().transform(v=>v.toUpperCase()).pipe(z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "Enter a 15-character GSTIN."));
export async function confirmedGstin(db:pg.Client, applicationId:string):Promise<string|undefined> {
  const row=(await db.query(`SELECT value_json FROM facts WHERE application_id=$1 AND key='gstin' AND period='CURRENT'
    AND origin='DECLARED' AND (value_json->>'borrowerConfirmed'='true' OR value_json->>'identityConfirmed'='true')
    ORDER BY created_at DESC,id DESC LIMIT 1`,[applicationId])).rows[0];
  return row?.value_json?.value;
}
export async function confirmProfileGstin(actorId:string,applicationId:string,raw:unknown) {
  const input=z.object({expectedVersion:z.number().int().positive(),requestId:z.uuid(),gstin:gstinSchema,source:z.string().trim().min(10).max(500)}).strict().parse(raw);
  return transaction(async db=>{
    const app=(await db.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE",[z.uuid().parse(applicationId)])).rows[0];
    const actor=(await db.query("SELECT * FROM users WHERE id=$1 AND active",[actorId])).rows[0];
    if(!app||!actor||app.tenant_id!==actor.tenant_id||!(actor.role==='ADMIN'||actor.role==='ANALYST'&&app.analyst_id===actor.id)) throw new WorkflowError(404,"Case unavailable.");
    const key='gstin-confirmed/'+applicationId+'/'+input.requestId;
    const previous=(await db.query("SELECT payload,actor_id FROM workflow_events WHERE idempotency_key=$1",[key])).rows[0];
    if(previous) {
      if(previous.actor_id!==actorId||previous.payload.gstin!==input.gstin||previous.payload.source!==input.source) throw new WorkflowError(409,"Request key reused.");
      return;
    }
    if(app.version!==input.expectedVersion) throw new WorkflowError(409,"Case changed. Refresh before confirming.");
    if(!['DRAFT','ONBOARDING','COLLECTING','ASSESSING','CREDIT_REVIEW'].includes(app.state)) throw new WorkflowError(422,"Reopen for review before changing identity.");
    const evidenceId=randomUUID(),factId=randomUUID();
    await db.query(`INSERT INTO evidence(id,application_id,source_kind,source_id,source_hash,locator,quote)
      VALUES($1,$2,'INTERACTION',$3,$4,$5,$6)`,[evidenceId,applicationId,factId,digest({gstin:input.gstin,source:input.source,actorId}),{schemaVersion:1,actorId},'Staff confirmed GSTIN '+input.gstin+'; independent source: '+input.source]);
    await db.query(`INSERT INTO facts(id,application_id,key,entity_key,period,value_json,unit,origin,status,evidence_id)
      VALUES($1,$2::uuid,'gstin',$2::text,'CURRENT',$3,'TEXT','DECLARED','REVIEW_REQUIRED',$4)`,[factId,applicationId,{schemaVersion:1,value:input.gstin,identityConfirmed:true,confirmedBy:actorId},evidenceId]);
    await db.query("UPDATE applications SET version=version+1,current_analysis_id=NULL,updated_at=now() WHERE id=$1",[applicationId]);
    await event(db,applicationId,actorId,'borrower.gstin_confirmed',key,{schemaVersion:1,applicationId,gstin:input.gstin,source:input.source,factId},'analysis.requested');
  });
}

/** Legacy / previously parsed reports also need the current independent identity gate. */
export async function gstIdentityReady(db:pg.Client,applicationId:string) {
  const gstin=await confirmedGstin(db,applicationId);
  if(!gstin)return false;
  const rows=(await db.query(`SELECT d.id,COALESCE(a.business_name,b.display_name) AS display_name,f.key,f.value_json FROM documents d
    JOIN applications a ON a.id=d.application_id JOIN borrowers b ON b.id=a.borrower_id
    LEFT JOIN facts f ON f.evidence_id IN (SELECT id FROM evidence WHERE document_id=d.id) AND f.origin='EXTRACTED' AND f.period='CURRENT'
    WHERE d.application_id=$1 AND d.type='GST' AND d.status='READY' AND d.extraction_status='PARSED'
    AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id))`,[applicationId])).rows;
  const norm=(s:string)=>s.replace(/\s+/g,' ').trim().toLowerCase();
  const demo=await demoIdentityIn(db,applicationId);
  const ids=[...new Set(rows.map(r=>r.id))];
  return ids.length>0 && ids.every(id=>{
    const doc=rows.filter(r=>r.id===id);
    return doc.some(r=>r.key==='gst_entity_gstin'&&(demo||r.value_json.value===gstin))&&
      doc.some(r=>r.key==='gst_entity_name'&&typeof r.value_json.value==='string'&&r.value_json.value.length>0);
  });
}
