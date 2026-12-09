import { release02Features } from "../release02/features";
import { handoffBriefIn } from "../intelligence/readiness";
import{z}from'zod';import{randomUUID}from'node:crypto';import{transaction,event}from'../cam/service';import{digest}from'../cam/context';import{lockedBorrower}from'../onboarding/service';import{profileIn}from'./service';import{intakeIn}from'./intake';import{WorkflowError}from'../../workflows/transition';
export async function requestProfileReview(token:string,id:string,raw:unknown){
 const input=z.object({flow:z.literal('PROFILE_V2'),requestId:z.uuid(),expectedVersion:z.number().int().positive(),confirmed:z.literal(true),callbackRequested:z.boolean(),callbackWindow:z.enum(['Any time','Morning','Afternoon','Evening']).default('Any time'),phone:z.string().trim().max(20).refine(v=>!v||/^\+?[0-9][0-9 ()-]{6,19}$/.test(v),'Enter a valid callback contact number.'),note:z.string().trim().max(2000).default('')}).strict().parse(raw);
 return transaction(async db=>{const {app,session}=await lockedBorrower(db,token,id,false),key='borrower-review/'+id+'/'+input.requestId;
 const prior=(await db.query('SELECT id,payload FROM workflow_events WHERE idempotency_key=$1',[key])).rows[0];if(prior){if(prior.payload.commandHash!==digest(input))throw new WorkflowError(409,'Request key reused.');return {receiptId:prior.id};}
 if(!['ONBOARDING','COLLECTING','ASSESSING','CREDIT_REVIEW'].includes(app.state))throw new WorkflowError(422,'Your application is already in a protected review stage. Use assistance for further changes.');
 if(app.version!==input.expectedVersion)throw new WorkflowError(409,'Your application changed. Refresh before sending.');
 const saved=await profileIn(db,id),intake=await intakeIn(db,id),complete=Boolean(saved?.completed);
 if(!input.callbackRequested&&(!complete||intake.issues.length))throw new WorkflowError(422,'Save your business profile and correct the highlighted details, or request review with a callback.');
 await db.query("UPDATE applications SET state=CASE WHEN $2 AND state IN ('ONBOARDING','COLLECTING') THEN 'ASSESSING' ELSE state END,version=version+1,updated_at=now() WHERE id=$1",[id,complete]);
 await db.query("INSERT INTO manual_tasks(id,application_id,kind) VALUES($1,$2,'BORROWER_REVIEW') ON CONFLICT(application_id,kind) DO UPDATE SET status='OPEN'",[randomUUID(),id]);
 let helpRequestId:string|undefined;
 if(input.callbackRequested){
  helpRequestId=randomUUID();const task=(await db.query("INSERT INTO manual_tasks(id,application_id,kind) VALUES($1,$2,'BORROWER_CALLBACK') ON CONFLICT(application_id,kind) DO UPDATE SET status='OPEN' RETURNING id",[randomUUID(),id])).rows[0];
  await db.query('INSERT INTO borrower_help_requests(id,application_id,session_id,task_id,note,request_id) VALUES($1,$2,$3,$4,$5,$6)',[helpRequestId,id,session.id,task.id,`Callback requested. Preferred time: ${input.callbackWindow} IST. Contact: ${input.phone||'use the verified invitation email to arrange contact'}. ${input.note}`,input.requestId]);
 }
 const brief=helpRequestId&&release02Features().INTELLIGENCE_02A?await handoffBriefIn(db,id):undefined;
 await event(db,id,null,'borrower.review_requested',key,{schemaVersion:2,actorType:'BORROWER',flow:'PROFILE_V2',commandHash:digest(input),expectedVersion:input.expectedVersion,profileComplete:complete,callbackRequested:input.callbackRequested,callbackWindow:input.callbackWindow,documentIds:intake.documents.map(d=>d.id),intakeIssues:intake.issues.map(i=>({code:i.code,documentId:i.documentId})),processingPending:intake.pending,missingTypes:intake.types.filter(t=>!t.received).map(t=>t.type),...(brief?{brief,helpRequestId}:{})});
 const receipt=(await db.query('SELECT id FROM workflow_events WHERE idempotency_key=$1',[key])).rows[0];return {receiptId:receipt.id};
 });
}
