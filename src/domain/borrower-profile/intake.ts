import {demoIdentityIn,identityWarning} from "../applications/identity-warning";
import type pg from 'pg';
export function consecutiveMonths(months:string[]){const values=[...new Set(months.filter(m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m)).map(m=>Number(m.slice(0,4))*12+Number(m.slice(5))-1))].sort((a,b)=>a-b);let best=0,run=0,last=-2;for(const value of values){run=value===last+1?run+1:1;best=Math.max(best,run);last=value;}return best;}
export async function intakeIn(db:pg.Client,id:string){
 const documents=(await db.query(`SELECT d.id,d.entity,d.type,d.declared_type,d.status,d.extraction_status,d.issue,d.version,d.parent_id,d.first_page,d.last_page,m.issue_code,
 (SELECT count(*)::int FROM facts f JOIN evidence e ON e.id=f.evidence_id WHERE e.document_id=d.id AND f.origin='EXTRACTED') AS fact_count
 FROM documents d LEFT JOIN LATERAL(SELECT issue_code FROM model_runs WHERE document_id=d.id ORDER BY created_at DESC,id DESC LIMIT 1)m ON true
 WHERE d.application_id=$1 AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id)) ORDER BY d.created_at,d.id`,[id])).rows;
 const identity=(await db.query("SELECT business_name FROM applications WHERE id=$1",[id])).rows[0];
 const gstin=(await db.query("SELECT value_json->>'value' AS value FROM facts WHERE application_id=$1 AND key='gstin' AND period='CURRENT' AND origin='DECLARED' ORDER BY created_at DESC,id DESC LIMIT 1",[id])).rows[0]?.value;
 const gstFacts=(await db.query("SELECT e.document_id,f.value_json->>'value' AS value FROM facts f JOIN evidence e ON e.id=f.evidence_id WHERE f.application_id=$1 AND f.key='gst_entity_gstin' AND f.origin='EXTRACTED'",[id])).rows;
 const norm=(v:string)=>v.replace(/\s+/g,' ').trim().toLowerCase();
 const banks=(await db.query(`SELECT b.document_id,b.payload->'statement'->>'account' AS account,b.payload->'months' AS months FROM bank_statement_extractions b JOIN documents d ON d.id=b.document_id WHERE d.application_id=$1 AND d.status='READY' AND d.extraction_status='PARSED' AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id))`,[id])).rows;
 const groups=new Map<string,string[]>();for(const b of banks){const key=b.account||b.document_id;groups.set(key,[...(groups.get(key)??[]),...b.months.filter((m:{complete:boolean})=>m.complete).map((m:{month:string})=>m.month)]);}
 const bankMonths=Math.max(0,...[...groups.values()].map(consecutiveMonths));
 const issues:{code:string;documentId:string|null;message:string}[]=[];
 const demo=await demoIdentityIn(db,id),warnings:{documentId:string;message:string}[]=[];
 for(const d of documents){const sourceGstin=gstFacts.find(f=>f.document_id===d.id)?.value;const hint=d.entity&&identity.business_name?identityWarning(d.entity,identity.business_name,sourceGstin,gstin,demo):d.issue_code==='ENTITY_MISMATCH'?'Previous name check was not an exact match. This is now a warning; retry extraction to continue.':null;if(hint)warnings.push({documentId:d.id,message:hint});if(!demo&&(d.issue_code==='GSTIN_MISMATCH'||d.extraction_status==='PARSED'&&gstin&&sourceGstin&&sourceGstin!==gstin))issues.push({code:'GSTIN_MISMATCH',documentId:d.id,message:'The GSTIN in this report differs from your selected GST registration. Select the correct GSTIN or replace the report.'});}

 if(banks.length&&bankMonths<6)issues.push({code:'BANK_COVERAGE_SHORT',documentId:banks[0].document_id,message:`The bank statement covers ${bankMonths} consecutive complete months. Please provide at least six months, or request reviewer assistance.`});
 const types=['FINANCIALS','BANK','GST'].map(type=>({type,received:documents.some(d=>(d.type==='UNKNOWN'?d.declared_type:d.type)===type),processed:documents.some(d=>d.type===type&&d.status==='READY'&&d.extraction_status==='PARSED')}));
 return {warnings,documents,types,bankMonths: banks.length?bankMonths:null,issues,pending:documents.some(d=>d.status==='QUARANTINED'||d.status==='READY'&&d.extraction_status==='PENDING'),needsTeamReview:documents.some(d=>d.status==='MANUAL_REVIEW'||d.status==='REJECTED'||d.extraction_status==='MANUAL_REVIEW')};
}
