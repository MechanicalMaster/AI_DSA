import { meetingSourceSupports } from "./source";
import type pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { staffCase } from "../analyst/access";
import { transaction,event } from "../cam/service";
import { digest } from "../cam/context";
import { WorkflowError } from "../../workflows/transition";
import { fields,definitions,type Field } from "../onboarding/definitions";
import { normalizeAnswer } from "../onboarding/plan";
import { voiceMode } from "../../adapters/voice";
import { suggestedQuestions } from "./questions";
const schedule={title:z.string().trim().min(3).max(160),purpose:z.string().trim().min(10).max(2000),location:z.string().trim().max(500),start:z.iso.datetime({offset:true}),end:z.iso.datetime({offset:true}),merchantConfirmed:z.boolean()};
function checkSchedule(input:{start:string;end:string}){const duration=Date.parse(input.end)-Date.parse(input.start);if(duration<=0||duration>8*3600000)throw new WorkflowError(400,"Choose an end time after the start, within eight hours.");}
export async function meetingIn(db:pg.Client,actorId:string,appId:string,id:string,editing=false){
 const access=await staffCase(db,actorId,z.uuid().parse(appId),editing);
 const meeting=(await db.query("SELECT * FROM merchant_meetings WHERE id=$1 AND application_id=$2 FOR UPDATE",[z.uuid().parse(id),appId])).rows[0];
 if(!meeting)throw new WorkflowError(404,"Meeting unavailable.");return {...access,meeting};
}
async function repeat(db:pg.Client,appId:string,key:string,actorId:string,command:unknown){const previous=(await db.query("SELECT * FROM workflow_events WHERE application_id=$1 AND idempotency_key=$2",[appId,key])).rows[0];if(previous&&(previous.actor_id!==actorId||previous.payload.commandHash!==digest(command)))throw new WorkflowError(409,"Request key reused.");return previous?.payload.result;}
export async function meetingContext(db:pg.Client,appId:string,meetingId:string){
 const rows=(await db.query("SELECT DISTINCT ON(key) key,status FROM facts WHERE application_id=$1 AND period='CURRENT' AND origin='DECLARED' AND value_json->>'value' IS NOT NULL ORDER BY key,created_at DESC,id DESC",[appId])).rows;
 const docs=(await db.query(`SELECT d.id,d.status,d.extraction_status,m.issue_code FROM documents d LEFT JOIN LATERAL(SELECT issue_code FROM model_runs WHERE document_id=d.id ORDER BY created_at DESC LIMIT 1)m ON true WHERE d.application_id=$1 AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id))`,[appId])).rows;
 const finding=(await db.query("SELECT id FROM credit_findings WHERE application_id=$1 AND status<>'RESOLVED' LIMIT 1",[appId])).rowCount;
 const asked=(await db.query("SELECT body FROM meeting_entries WHERE meeting_id=$1 AND kind='QUESTION'",[meetingId])).rows.map(r=>r.body.split("\n")[0]);
 return suggestedQuestions({missing:fields.filter(f=>!rows.some(r=>r.key===f&&r.status!=='CONFLICTED')),blocked:docs.filter(d=>d.status==='MANUAL_REVIEW'||d.status==='REJECTED'||d.extraction_status==='MANUAL_REVIEW').length,identityIssue:docs.some(d=>['ENTITY_MISMATCH','GST_IDENTITY_MISMATCH'].includes(d.issue_code)),finding:Boolean(finding),asked});
}
export async function meetings(actorId:string,appId:string){return transaction(async db=>{const {app,actor}=await staffCase(db,actorId,appId);const rows=(await db.query("SELECT * FROM merchant_meetings WHERE application_id=$1 ORDER BY scheduled_start DESC,id LIMIT 100",[appId])).rows;return {version:app.version,editable:actor.role==='ANALYST',meetings:rows};});}
export async function meetingDetail(actorId:string,appId:string,id:string){return transaction(async db=>{
 const {app,actor,meeting}=await meetingIn(db,actorId,appId,id);
 const entries=(await db.query("SELECT e.*,u.auth_subject AS author,c.mode AS capture_mode FROM meeting_entries e LEFT JOIN users u ON u.id=e.author_id LEFT JOIN meeting_captures c ON c.id=e.capture_id WHERE e.meeting_id=$1 ORDER BY e.created_at,e.id LIMIT 500",[id])).rows;
 const tasks=(await db.query("SELECT * FROM meeting_followups WHERE meeting_id=$1 ORDER BY due_at,id",[id])).rows;
 const capture=(await db.query("SELECT id,status,mode,language,controller_ready,started_at,expires_at,issue,consent_note,consent_version,retention_consent FROM meeting_captures WHERE meeting_id=$1 ORDER BY started_at DESC,id DESC LIMIT 1",[id])).rows[0]??null;
 const facts=(await db.query("SELECT occurred_at,payload FROM workflow_events WHERE application_id=$1 AND type='meeting.fact_confirmed' AND payload->>'meetingId'=$2 ORDER BY occurred_at",[appId,id])).rows;
 return {liveAvailable:voiceMode()==='live'&&Boolean(process.env.LLM_API_KEY),applicationVersion:app.version,editable:actor.role==='ANALYST',meeting,entries,tasks,capture,facts,questions:await meetingContext(db,appId,id)};
});}
export async function createMeeting(actorId:string,appId:string,raw:unknown){
 const input=z.object({...schedule,expectedVersion:z.number().int().positive(),requestId:z.uuid()}).strict().parse(raw);checkSchedule(input);
 return transaction(async db=>{const {app}=await staffCase(db,actorId,appId,true),key="meeting-create/"+appId+"/"+input.requestId,prior=await repeat(db,appId,key,actorId,input);if(prior)return prior as {id:string};if(app.version!==input.expectedVersion)throw new WorkflowError(409,"Application changed. Refresh before scheduling.");
 const id=randomUUID();await db.query("INSERT INTO merchant_meetings(id,application_id,analyst_id,title,purpose,location,scheduled_start,scheduled_end,merchant_confirmed) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[id,appId,actorId,input.title,input.purpose,input.location,input.start,input.end,input.merchantConfirmed]);
 const result={id};await event(db,appId,actorId,"meeting.scheduled",key,{schemaVersion:1,meetingId:id,commandHash:digest(input),result});return result;});
}
const base={expectedVersion:z.number().int().positive(),requestId:z.uuid()};
const commandSchema=z.discriminatedUnion('action',[
 z.object({...base,action:z.literal('RESCHEDULE'),...schedule}).strict(),
 z.object({...base,action:z.enum(['START','COMPLETE','CANCEL']),reason:z.string().trim().min(10).max(2000)}).strict(),
 z.object({...base,action:z.literal('NOTE'),body:z.string().trim().min(3).max(8000)}).strict(),
 z.object({...base,action:z.literal('QUESTION'),questionId:z.string().max(100)}).strict(),
 z.object({...base,action:z.literal('FOLLOWUP'),title:z.string().trim().min(3).max(300),dueAt:z.iso.datetime({offset:true})}).strict(),
 z.object({...base,action:z.literal('TASK'),taskId:z.uuid(),taskVersion:z.number().int().positive(),status:z.enum(['OPEN','DONE'])}).strict(),
]);
export async function meetingCommand(actorId:string,appId:string,id:string,raw:unknown):Promise<{id:string;entryId?:string}>{
 const input=commandSchema.parse(raw);
 return transaction(async db=>{const {meeting}=await meetingIn(db,actorId,appId,id,true),key='meeting-command/'+id+'/'+input.requestId,prior=await repeat(db,appId,key,actorId,input);if(prior)return prior as {id:string};if(meeting.version!==input.expectedVersion)throw new WorkflowError(409,"Meeting changed. Refresh before saving.");
 let entryId:string|undefined;
 if(input.action==='RESCHEDULE'){if(meeting.status!=='SCHEDULED')throw new WorkflowError(422,"Only a scheduled meeting can be rescheduled.");checkSchedule(input);await db.query("UPDATE merchant_meetings SET title=$2,purpose=$3,location=$4,scheduled_start=$5,scheduled_end=$6,merchant_confirmed=$7,analyst_id=$8 WHERE id=$1",[id,input.title,input.purpose,input.location,input.start,input.end,input.merchantConfirmed,actorId]);}
 if(['START','COMPLETE','CANCEL'].includes(input.action)){
  const allowed=input.action==='START'?meeting.status==='SCHEDULED':input.action==='COMPLETE'?meeting.status==='IN_PROGRESS':['SCHEDULED','IN_PROGRESS'].includes(meeting.status);
  if(!allowed)throw new WorkflowError(422,"This meeting cannot make that status transition.");
  const status=input.action==='START'?'IN_PROGRESS':input.action==='COMPLETE'?'COMPLETED':'CANCELLED';
  await db.query("UPDATE merchant_meetings SET status=$2,analyst_id=$3,started_at=CASE WHEN $2='IN_PROGRESS' THEN now() ELSE started_at END,ended_at=CASE WHEN $2 IN ('COMPLETED','CANCELLED') THEN now() ELSE ended_at END WHERE id=$1",[id,status,actorId]);
  if(status!=='IN_PROGRESS')await db.query("UPDATE meeting_captures SET status='STOPPED',retention_consent=false,ended_at=now() WHERE meeting_id=$1 AND status IN ('CONNECTING','ACTIVE')",[id]);
 }
 if(input.action==='NOTE'||input.action==='QUESTION'){
  let body=input.action==='NOTE'?input.body:'';
  if(input.action==='QUESTION'){const q=(await meetingContext(db,appId,id)).find(q=>q.id===input.questionId);if(!q)throw new WorkflowError(409,"Question is no longer pending. Refresh suggestions.");body=q.id+'\n'+q.question;}
  const size=(await db.query("SELECT count(*)::int AS n FROM meeting_entries WHERE meeting_id=$1",[id])).rows[0];if(size.n>=500)throw new WorkflowError(422,"Meeting history limit reached. Create a follow-up meeting.");
  entryId=randomUUID();await db.query("INSERT INTO meeting_entries(id,meeting_id,application_id,author_id,kind,body) VALUES($1,$2,$3,$4,$5,$6)",[entryId,id,appId,actorId,input.action==='NOTE'?'NOTE':'QUESTION',body]);
 }
 if(input.action==='FOLLOWUP')await db.query("INSERT INTO meeting_followups(id,meeting_id,application_id,created_by,title,due_at) VALUES($1,$2,$3,$4,$5,$6)",[randomUUID(),id,appId,actorId,input.title,input.dueAt]);
 if(input.action==='TASK'){const changed=await db.query("UPDATE meeting_followups SET status=$3,version=version+1,updated_at=now() WHERE id=$1 AND meeting_id=$2 AND version=$4 RETURNING id",[input.taskId,id,input.status,input.taskVersion]);if(!changed.rowCount)throw new WorkflowError(409,"Follow-up changed or is unavailable.");}
 await db.query("UPDATE merchant_meetings SET version=version+1,updated_at=now() WHERE id=$1",[id]);
 const result={id,...(entryId?{entryId}:{})};await event(db,appId,actorId,'meeting.'+input.action.toLowerCase(),key,{schemaVersion:1,meetingId:id,commandHash:digest(input),result,...('reason'in input?{reason:input.reason}:{})});return result;
 });
}
export async function confirmMeetingFact(actorId:string,appId:string,id:string,raw:unknown){
 const input=z.object({...base,expectedApplicationVersion:z.number().int().positive(),field:z.enum(fields),value:z.string().max(160),entryId:z.uuid(),quote:z.string().trim().min(1).max(2000),reason:z.string().trim().min(10).max(2000),merchantConfirmed:z.literal(true),sourceReviewed:z.literal(true),independentGstin:z.boolean().optional()}).strict().parse(raw);
 let value:string;try{value=normalizeAnswer(input.field,input.value);}catch{throw new WorkflowError(400,"Enter a valid value for the selected business field.");}
 return transaction(async db=>{const {app,meeting}=await meetingIn(db,actorId,appId,id,true),key='meeting-fact/'+id+'/'+input.requestId,prior=await repeat(db,appId,key,actorId,input);if(prior)return prior as {factId:string};
 if(meeting.version!==input.expectedVersion||app.version!==input.expectedApplicationVersion)throw new WorkflowError(409,"Case or meeting changed. Refresh before confirming.");
 if(!['DRAFT','ONBOARDING','COLLECTING','ASSESSING','CREDIT_REVIEW'].includes(app.state)||meeting.status==='CANCELLED')throw new WorkflowError(422,"Reopen the case for review before confirming meeting facts.");
 if(input.field==='gstin'&&!input.independentGstin)throw new WorkflowError(422,"Independently verify GSTIN from the registration record.");
 const entry=(await db.query("SELECT * FROM meeting_entries WHERE id=$1 AND meeting_id=$2 AND application_id=$3 AND kind IN ('NOTE','TRANSCRIPT')",[input.entryId,id,appId])).rows[0];
 if(!entry||!entry.body.includes(input.quote))throw new WorkflowError(422,"Choose an exact quote from this meeting's note or transcript.");
 if(!meetingSourceSupports(input.field,value,input.quote))throw new WorkflowError(422,"The selected value must appear in the source quote. Add a precise note if spoken wording needs clarification.");
 const evidenceId=randomUUID(),factId=randomUUID();
 await db.query("INSERT INTO evidence(id,application_id,source_kind,source_id,source_hash,locator,quote) VALUES($1,$2,'INTERACTION',$3,$4,$5,$6)",[evidenceId,appId,entry.id,digest({id:entry.id,body:entry.body}),{schemaVersion:1,meetingId:id,entryId:entry.id,captureId:entry.capture_id,confirmedBy:actorId},input.quote]);
 const conflict=(await db.query(`SELECT f.id FROM facts f LEFT JOIN evidence e ON e.id=f.evidence_id LEFT JOIN documents d ON d.id=e.document_id
 WHERE f.application_id=$1 AND f.key=$2 AND f.period='CURRENT' AND f.value_json->>'value' IS NOT NULL AND f.value_json->>'value'<>$3
 AND (f.origin='DECLARED' AND f.id=(SELECT id FROM facts WHERE application_id=$1 AND key=$2 AND period='CURRENT' AND origin='DECLARED' ORDER BY created_at DESC,id DESC LIMIT 1)
 OR f.origin='EXTRACTED' AND d.status='READY' AND d.extraction_status='PARSED' AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id))) LIMIT 1`,[appId,input.field,value])).rowCount;
 await db.query("INSERT INTO facts(id,application_id,key,entity_key,period,value_json,unit,origin,status,evidence_id) VALUES($1,$2::uuid,$3,$2::text,'CURRENT',$4,$5,'DECLARED',$6,$7)",[factId,appId,input.field,{schemaVersion:1,value,meetingConfirmed:true,identityConfirmed:input.field==='gstin',confirmedBy:actorId},definitions[input.field].unit,conflict?'CONFLICTED':'REVIEW_REQUIRED',evidenceId]);
 await db.query("UPDATE applications SET version=version+1,current_analysis_id=NULL,updated_at=now() WHERE id=$1",[appId]);
 await event(db,appId,actorId,'meeting.fact_confirmed',key,{schemaVersion:1,applicationId:appId,meetingId:id,entryId:entry.id,factId,field:input.field,value,reason:input.reason,commandHash:digest(input),result:{factId}},'analysis.requested');return {factId};
 });
}
