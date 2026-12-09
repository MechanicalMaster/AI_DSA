import { borrowerReadiness, nextQuestion, requirementBasis } from "../intelligence/ledger";
import { requirementsIn } from "../intelligence/readiness";
import { release02Features } from "../release02/features";
import type pg from 'pg';import {randomUUID} from 'node:crypto';import {z} from 'zod';
import {lockedBorrower,declareAnswersIn,inputs} from '../onboarding/service';import{transaction,event}from'../cam/service';import{digest}from'../cam/context';import{WorkflowError}from'../../workflows/transition';
import{lookupBusiness,lookupPerson,directoryVersion,businessVintage}from'./directory';import{profileInput,locationSchema}from'./schema';import type{Profile}from'./types';import{normalizeAnswer}from'../onboarding/plan';import{intakeIn}from'./intake';
export async function profileIn(db:pg.Client,id:string){const row=(await db.query('SELECT * FROM borrower_profile_revisions WHERE application_id=$1 ORDER BY revision DESC LIMIT 1',[id])).rows[0];if(!row)return null;const {commandHash,...profile}=row.payload;return {id:row.id,revision:row.revision,completed:row.completed,profile:profile as Profile};}
async function previous(db:pg.Client,id:string,requestId:string,command:unknown){const row=(await db.query('SELECT payload FROM borrower_profile_revisions WHERE application_id=$1 AND request_id=$2',[id,requestId])).rows[0];if(row&&row.payload.commandHash!==digest(command))throw new WorkflowError(409,'Request key reused.');return Boolean(row);}
async function append(db:pg.Client,id:string,sessionId:string,requestId:string,profile:Profile,completed:boolean,command:unknown){const revision=(await db.query('SELECT coalesce(max(revision),0)+1 AS n FROM borrower_profile_revisions WHERE application_id=$1',[id])).rows[0].n;await db.query('INSERT INTO borrower_profile_revisions(id,application_id,session_id,revision,request_id,payload,completed) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),id,sessionId,revision,requestId,{...profile,commandHash:digest(command)},completed]);}
function requireVersion(app:{version:number},expected:number){if(app.version!==expected)throw new WorkflowError(409,'Your application changed. Refresh to use the latest saved profile.');}
function business(raw:string){try{return lookupBusiness(raw);}catch(e){throw new WorkflowError(422,e instanceof Error?e.message:'Demo lookup unavailable.');}}
export async function readBorrowerProfile(token:string,id:string){return transaction(async db=>{
 const {app}=await lockedBorrower(db,token,id,false),saved=await profileIn(db,id),legacy=await inputs(db,id),receipt=(await db.query("SELECT id,occurred_at,payload FROM workflow_events WHERE application_id=$1 AND type='borrower.review_requested' ORDER BY occurred_at DESC,id DESC LIMIT 1",[id])).rows[0]??null;
 const editable=['ONBOARDING','COLLECTING'].includes(app.state)||Boolean(app.borrower_profile_ready&&['ASSESSING','CREDIT_REVIEW'].includes(app.state));
 const intake=await intakeIn(db,id);
 const readiness=release02Features().INTELLIGENCE_02A ? borrowerReadiness(await requirementsIn(db,id,saved,legacy,intake,editable)) : null;
 return {version:app.version,state:app.state,editable,saved,legacy:legacy.confirmed,candidates:legacy.candidates,bankSummaries:legacy.bankSummaries,intake,readiness,receipt:receipt?{id:receipt.id,at:new Date(receipt.occurred_at).toISOString(),callback:receipt.payload.callbackRequested===true}:null};
});}
const base={requestId:z.uuid(),expectedVersion:z.number().int().positive()};
const deferInput = z.object({ ...base, requirementId: z.string().max(40) }).strict();

export async function deferRequirement(token: string, id: string, raw: unknown) {
 if (!release02Features().INTELLIGENCE_02A) throw new WorkflowError(404, "Readiness unavailable.");
 const input = deferInput.parse(raw);
 return transaction(async db => {
  const {app, session} = await lockedBorrower(db, token, id);
  const key = "requirement-deferred/" + id + "/" + input.requestId;
  const prior = (await db.query("SELECT payload FROM workflow_events WHERE application_id=$1 AND idempotency_key=$2", [id, key])).rows[0];
  if (prior) {
   if (prior.payload.requirementId !== input.requirementId || prior.payload.sessionId !== session.id) {
    throw new WorkflowError(409, "Request key reused.");
   }
   return {saved: true};
  }
  requireVersion(app, input.expectedVersion);
  const next = nextQuestion(await requirementsIn(db, id, await profileIn(db, id), await inputs(db, id), await intakeIn(db, id), true));
  if (next?.id !== input.requirementId) throw new WorkflowError(409, "Your next step changed. Refresh to continue.");
  await event(db, id, null, "borrower.requirement_deferred", key, {
   schemaVersion: 1, requirementId: input.requirementId, basis: requirementBasis(next),
   actorType: "BORROWER", sessionId: session.id,
  });
  await db.query("UPDATE applications SET version=version+1,updated_at=now() WHERE id=$1", [id]);
  return {saved: true};
 });
}

export async function profileLookup(token:string,id:string,raw:unknown){
 const input=z.discriminatedUnion('action',[z.object({...base,action:z.literal('PAN'),pan:z.string().max(20)}).strict(),z.object({...base,action:z.literal('PARTNER'),pan:z.string().max(20)}).strict(),z.object({...base,action:z.literal('REMOVE_PARTNER'),pan:z.string().max(20)}).strict()]).parse(raw);
 return transaction(async db=>{const {app,session}=await lockedBorrower(db,token,id);if(await previous(db,id,input.requestId,input))return {saved:true};requireVersion(app,input.expectedVersion);const current=await profileIn(db,id);let profile:Profile;
 if(input.action==='PAN'){const identity=business(input.pan);profile=current?.profile.identity.pan===identity.pan?current.profile:{schemaVersion:1,mode:'STUB',directoryVersion,identity,partners:[]};if(identity.registrations.length===1){profile.selectedGstin=identity.registrations[0].gstin;profile.businessName=identity.registrations[0].tradeName;}}
 else{if(!current)throw new WorkflowError(422,'Look up the business PAN first.');profile=current.profile;if(!profile.identity.requiredPartners)throw new WorkflowError(422,'This constitution does not require partner PANs in this demo.');let person;try{person=lookupPerson(input.pan);}catch(e){throw new WorkflowError(422,e instanceof Error?e.message:'Partner lookup unavailable.');}
  if(input.action==='PARTNER'){if(profile.partners.some(p=>p.pan===person.pan))throw new WorkflowError(409,'This partner has already been added.');if(profile.partners.length>=20)throw new WorkflowError(422,'Partner limit reached.');profile.partners.push(person);}else profile.partners=profile.partners.filter(p=>p.pan!==person.pan);
 }
 await append(db,id,session.id,input.requestId,profile,false,input);await db.query('UPDATE applications SET version=version+1,updated_at=now() WHERE id=$1',[id]);await event(db,id,null,'borrower.profile_draft','profile-draft/'+id+'/'+input.requestId,{schemaVersion:1,actorType:'BORROWER',lookupMode:'STUB',action:input.action});return {saved:true};
 });
}
export async function saveProfile(token:string,id:string,raw:unknown){const input=profileInput.parse(raw);return transaction(async db=>{
 const {app,session}=await lockedBorrower(db,token,id);if(await previous(db,id,input.requestId,input))return {saved:true};requireVersion(app,input.expectedVersion);
 const identity=business(input.pan),registration=identity.registrations.find(r=>r.gstin===input.gstin);
 if(!registration||registration.gstin.slice(2,12)!==identity.pan)throw new WorkflowError(422,'Select a GST registration linked to this business PAN.');
 const name=(v:string)=>v.replace(/\s+/g,' ').trim().toLowerCase();if(name(input.businessName)!==name(registration.tradeName))throw new WorkflowError(422,'The firm name does not match the selected GST trade name. Choose the correct GST registration or request a callback.');
 let partners;try{partners=input.partnerPans.map(lookupPerson);}catch{throw new WorkflowError(422,'Use the synthetic partner PAN directory.');}
 if(new Set(partners.map(p=>p.pan)).size!==partners.length||partners.length<identity.requiredPartners||!identity.requiredPartners&&partners.length)throw new WorkflowError(422,identity.requiredPartners?'Add at least two distinct demo partners.':'A proprietor/company profile does not need partner PANs.');
 const current=await profileIn(db,id),profile:Profile={schemaVersion:1,mode:'STUB',directoryVersion,identity,selectedGstin:registration.gstin,businessName:registration.tradeName,partners,location:input.location,affirmedAt:new Date().toISOString(),...(current?.profile.identity.pan===identity.pan&&current.profile.funding?{funding:current.profile.funding}:{})};
 await append(db,id,session.id,input.requestId,profile,true,input);await db.query('UPDATE applications SET business_name=$2,borrower_profile_ready=true,version=version+1,current_analysis_id=NULL,updated_at=now() WHERE id=$1',[id,profile.businessName]);
 await declareAnswersIn(db,token,id,{constitution:identity.constitution,gstin:registration.gstin,category:identity.category,vintage_years:String(businessVintage(identity.incorporatedOn))});
 await event(db,id,null,'borrower.profile_saved','profile-saved/'+id+'/'+input.requestId,{schemaVersion:1,actorType:'BORROWER',source:'SYNTHETIC_LOOKUP',profileBusinessName:profile.businessName});return {saved:true};
});}
const fundingInput = z.object({...base,purpose:z.enum(['Inventory','Working capital','Equipment','Other']),requestedAmount:z.string().max(30),ccStatus:z.enum(['NONE','EXISTING','UNKNOWN']),limit:z.string().max(30).optional(),outstanding:z.string().max(30).optional(),affirmed:z.literal(true),
 sourceFacts:z.object({requested_amount:z.uuid().optional(),cc_limit:z.uuid().optional(),cc_outstanding:z.uuid().optional()}).strict().optional()}).strict();

export function saveFunding(token: string, id: string, raw: unknown) {
 return transaction(db => saveFundingIn(db, token, id, fundingInput.parse(raw)));
}

export async function saveFundingIn(db: pg.Client, token: string, id: string, input: z.infer<typeof fundingInput>) {
 const {app,session}=await lockedBorrower(db,token,id);if(await previous(db,id,input.requestId,input))return {saved:true};requireVersion(app,input.expectedVersion);const current=await profileIn(db,id);if(!current?.completed)throw new WorkflowError(422,'Save the business profile first.');
 let requestedAmount:string,limit:string|null=null,outstanding:string|null=null;try{requestedAmount=normalizeAnswer('requested_amount',input.requestedAmount);if(input.ccStatus==='NONE'){limit='0.00';outstanding='0.00';}if(input.ccStatus==='EXISTING'){limit=normalizeAnswer('cc_limit',input.limit??'');outstanding=normalizeAnswer('cc_outstanding',input.outstanding??'');}}catch(e){throw new WorkflowError(400,e instanceof Error?e.message:'Enter valid INR amounts.');}
 if(input.sourceFacts&&(!release02Features().INTELLIGENCE_02A||
    input.ccStatus!=='EXISTING'&&(input.sourceFacts.cc_limit||input.sourceFacts.cc_outstanding))) {
  throw new WorkflowError(422,"Review the selected sources for these funding details.");
 }
 const profile=current.profile;profile.funding={purpose:input.purpose,requestedAmount,ccStatus:input.ccStatus,limit,outstanding};await append(db,id,session.id,input.requestId,profile,true,input);
 await declareAnswersIn(db,token,id,{funding_purpose:input.purpose,requested_amount:requestedAmount,...(limit!==null&&outstanding!==null?{cc_limit:limit,cc_outstanding:outstanding}:{})},input.sourceFacts);return {saved:true};
}
export async function suggestLocation(token:string,id:string,raw:unknown){const input=z.object({gstin:z.string().max(20),latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180),accuracy:z.number().nonnegative().max(1000000),consent:z.literal(true)}).strict().parse(raw);return transaction(async db=>{await lockedBorrower(db,token,id);const current=await profileIn(db,id);const registration=current?.profile.identity.registrations.find(r=>r.gstin===input.gstin);if(!registration)throw new WorkflowError(422,'Choose a linked GST registration before capturing location.');return {mode:'STUB_ADDRESS',address:registration.address,city:registration.city,pin:registration.pin,source:'browser',latitude:input.latitude,longitude:input.longitude,accuracy:input.accuracy,consent:true};});}
