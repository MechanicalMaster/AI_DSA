import { bankSummariesIn } from "../banking/read";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { authHash,validToken } from "../borrower/crypto";
import { transaction,event } from "../cam/service";
import { digest } from "../cam/context";
import { WorkflowError } from "../../workflows/transition";
import { fields,Field,definitions,Candidate,nextField,normalizeAnswer } from "./plan";
export async function lockedBorrower(db:pg.Client,token:string,id:string,editing=true) {
 if(!validToken(token)||!z.uuid().safeParse(id).success)throw new WorkflowError(401,"Borrower verification required.");
 const app=(await db.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE",[id])).rows[0];
 const session=(await db.query(`UPDATE borrower_sessions s SET last_seen_at=now() FROM invitations i WHERE s.session_hash=$1 AND s.application_id=$2 AND s.invitation_id=i.id
  AND i.application_id=s.application_id AND s.verified_email=i.email AND s.revoked_at IS NULL AND s.expires_at>now() AND s.last_seen_at>now()-interval '30 minutes'
  AND i.revoked_at IS NULL AND i.expires_at>now() RETURNING s.*`,[authHash("session",token),id])).rows[0];
 if(!app||!session)throw new WorkflowError(404,"Case unavailable or session expired.");
 if(editing&&!["ONBOARDING","COLLECTING"].includes(app.state))throw new WorkflowError(422,"This case is with the analyst. Ask for assistance to make changes.");
 return {app,session};
}
async function inputs(db:pg.Client,id:string) {
 const rows=(await db.query(`SELECT f.id,f.key,f.unit,f.value_json,e.quote,e.locator,d.id AS document_id,d.sha256 FROM facts f JOIN evidence e ON e.id=f.evidence_id AND e.application_id=f.application_id
  JOIN documents d ON d.id=e.document_id AND d.application_id=f.application_id WHERE f.application_id=$1 AND f.origin='EXTRACTED' AND f.period='CURRENT'
  AND d.type='FINANCIALS' AND d.status='READY' AND d.extraction_status='PARSED' AND e.source_hash=d.sha256
  AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id=d.id) ORDER BY f.created_at,f.id`,[id])).rows;
 const candidates:Candidate[]=[];
 for(const row of rows) {
  if(!fields.includes(row.key)||row.unit!==definitions[row.key as Field].unit||row.value_json?.confidence<0.9||row.value_json?.value===null)continue;
  try{candidates.push({id:row.id,field:row.key,value:normalizeAnswer(row.key,row.value_json.value),documentId:row.document_id,page:row.locator.page,quote:row.quote,sourceHash:row.sha256});}catch{}
 }
 const basis=Object.fromEntries(fields.map(f=>[f,digest(candidates.filter(c=>c.field===f))])) as Record<Field,string>;
 const confirmations=(await db.query(`SELECT DISTINCT ON(c.field) c.*,f.value_json FROM borrower_confirmations c JOIN facts f ON f.id=c.fact_id AND f.application_id=c.application_id
  WHERE c.application_id=$1 ORDER BY c.field,c.revision DESC`,[id])).rows;
 const confirmed:Partial<Record<Field,string>>={};
 for(const row of confirmations)if(row.basis_hash===basis[row.field as Field])confirmed[row.field as Field]=row.value_json.value;
 const question=nextField(confirmed,candidates);
 const proposal=question?(await db.query("SELECT * FROM borrower_messages WHERE application_id=$1 AND field=$2 AND basis_hash=$3 ORDER BY created_at DESC,id DESC LIMIT 1",[id,question.field,basis[question.field]])).rows[0]:null;
 const documents=(await db.query(`SELECT id,type,status,extraction_status,issue FROM documents d WHERE application_id=$1 AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id=d.id) ORDER BY created_at`,[id])).rows;
 return {candidates,basis,confirmed,bankSummaries:await bankSummariesIn(db,id),question,proposal:proposal?{id:proposal.id,field:proposal.field,value:proposal.value}:null,documents};
}
export async function onboarding(token:string,id:string) {
 return transaction(async db=>{const {app}=await lockedBorrower(db,token,id,false);const data=await inputs(db,id);return {version:app.version,state:app.state,editable:["ONBOARDING","COLLECTING"].includes(app.state),...data,confirmedCount:Object.keys(data.confirmed).length,total:fields.length};});
}
export async function proposeAnswer(token:string,id:string,raw:unknown) {
 const input=z.object({clientMessageId:z.uuid(),expectedVersion:z.number().int().positive(),field:z.enum(fields),value:z.string().max(160)}).strict().parse(raw);
 let value:string;try{value=normalizeAnswer(input.field,input.value);}catch(error){throw new WorkflowError(400,error instanceof Error?error.message:"Invalid value.");}
 return transaction(async db=>{
  const {app,session}=await lockedBorrower(db,token,id);
  const previous=(await db.query("SELECT * FROM borrower_messages WHERE application_id=$1 AND client_message_id=$2",[id,input.clientMessageId])).rows[0];
  if(previous){if(previous.field!==input.field||previous.value!==value)throw new WorkflowError(409,"Message key reused.");return {proposalId:previous.id};}
  const data=await inputs(db,id);if(app.version!==input.expectedVersion||data.question?.field!==input.field)throw new WorkflowError(409,"Application changed. Refresh the current question.");
  const messageId=randomUUID();await db.query("INSERT INTO borrower_messages(id,application_id,session_id,client_message_id,field,value,basis_hash) VALUES($1,$2,$3,$4,$5,$6,$7)",[messageId,id,session.id,input.clientMessageId,input.field,value,data.basis[input.field]]);
  return {proposalId:messageId};
 });
}
export async function confirmAnswer(token:string,id:string,raw:unknown) {
 const input=z.object({requestId:z.uuid(),expectedVersion:z.number().int().positive(),field:z.enum(fields),sourceFactId:z.uuid().optional(),proposalId:z.uuid().optional()}).strict().refine(i=>Boolean(i.sourceFactId)!==Boolean(i.proposalId)).parse(raw);
 return transaction(async db=>{
  const {app,session}=await lockedBorrower(db,token,id);
  const previous=(await db.query("SELECT * FROM borrower_confirmations WHERE application_id=$1 AND request_id=$2",[id,input.requestId])).rows[0];
  if(previous){if(previous.field!==input.field||previous.source_fact_id!==(input.sourceFactId??null)||previous.message_id!==(input.proposalId??null))throw new WorkflowError(409,"Request key reused.");return {factId:previous.fact_id};}
  const data=await inputs(db,id);if(app.version!==input.expectedVersion||data.question?.field!==input.field)throw new WorkflowError(409,"Application changed. Refresh before confirming.");
  let value:string,evidenceId:string;
  if(input.sourceFactId) {
   const candidate=data.candidates.find(c=>c.id===input.sourceFactId&&c.field===input.field);if(!candidate)throw new WorkflowError(422,"Current document source required.");
   value=candidate.value;evidenceId=(await db.query("SELECT evidence_id FROM facts WHERE id=$1 AND application_id=$2",[candidate.id,id])).rows[0].evidence_id;
  }else{
   const message=(await db.query("SELECT * FROM borrower_messages WHERE id=$1 AND application_id=$2 AND field=$3 AND basis_hash=$4",[input.proposalId,id,input.field,data.basis[input.field]])).rows[0];
   if(!message)throw new WorkflowError(409,"Proposal changed or belongs to another case.");value=message.value;evidenceId=randomUUID();
   await db.query("INSERT INTO evidence(id,application_id,source_kind,source_id,source_hash,locator,quote) VALUES($1,$2,'INTERACTION',$3,$4,$5,$6)",[evidenceId,id,message.id,digest({id:message.id,field:message.field,value:message.value}),{schemaVersion:1,messageId:message.id},definitions[input.field].label+": "+value]);
  }
  if(input.field==="cc_outstanding"&&data.confirmed.cc_limit!==undefined) {
   const {Prisma}=await import("../../generated/prisma/client");if(new Prisma.Decimal(value).gt(data.confirmed.cc_limit))throw new WorkflowError(422,"Utilization exceeds the confirmed limit. Request assistance to resolve the conflict.");
  }
  const factId=randomUUID(),confirmationId=randomUUID();
  await db.query("INSERT INTO facts(id,application_id,key,entity_key,period,value_json,unit,origin,status,evidence_id) VALUES($1,$2::uuid,$3,$2::text,'CURRENT',$4,$5,'DECLARED',$7,$6)",[factId,id,input.field,{schemaVersion:1,value,borrowerConfirmed:true},definitions[input.field].unit,evidenceId,data.candidates.some(c=>c.field===input.field&&c.value!==value)?"CONFLICTED":"REVIEW_REQUIRED"]);
  await db.query(`INSERT INTO borrower_confirmations(id,application_id,session_id,field,fact_id,source_fact_id,message_id,basis_hash,revision,request_id)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,(SELECT coalesce(max(revision),0)+1 FROM borrower_confirmations WHERE application_id=$2 AND field=$4),$9)`,[confirmationId,id,session.id,input.field,factId,input.sourceFactId??null,input.proposalId??null,data.basis[input.field],input.requestId]);
  await db.query("UPDATE applications SET state='COLLECTING',version=version+1,current_analysis_id=NULL,updated_at=now() WHERE id=$1",[id]);
  await event(db,id,null,"borrower.fact_confirmed","borrower-confirmed/"+confirmationId,{schemaVersion:1,actorType:"BORROWER",applicationId:id,factId,field:input.field},"analysis.requested");
  return {factId};
 });
}
export async function requestHelp(token:string,id:string,raw:unknown) {
 const input=z.object({requestId:z.uuid(),note:z.string().trim().min(10).max(2000)}).strict().parse(raw);
 return transaction(async db=>{
  const {session}=await lockedBorrower(db,token,id,false);
  const previous=(await db.query("SELECT task_id,note FROM borrower_help_requests WHERE application_id=$1 AND request_id=$2",[id,input.requestId])).rows[0];
  if(previous){if(previous.note!==input.note)throw new WorkflowError(409,"Request key reused.");return {taskId:previous.task_id};}
  const task=(await db.query("INSERT INTO manual_tasks(id,application_id,kind) VALUES($1,$2,'BORROWER_ASSISTANCE') ON CONFLICT(application_id,kind) DO UPDATE SET kind=excluded.kind RETURNING id",[randomUUID(),id])).rows[0];
  const requestId=randomUUID();await db.query("INSERT INTO borrower_help_requests(id,application_id,session_id,task_id,note,request_id) VALUES($1,$2,$3,$4,$5,$6)",[requestId,id,session.id,task.id,input.note,input.requestId]);
  await event(db,id,null,"borrower.help_requested","borrower-help/"+requestId,{schemaVersion:1,actorType:"BORROWER",taskId:task.id});return {taskId:task.id};
 });
}
