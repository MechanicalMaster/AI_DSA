import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction,event } from "../cam/service";
import { meetingIn } from "./service";
import { digest } from "../cam/context";
import { WorkflowError } from "../../workflows/transition";
import { meetingTranscriptionAdapter,type MeetingTranscriptionAdapter } from "../../adapters/meeting-transcription";
import { hangupVoice,voiceMode } from "../../adapters/voice";
export async function connectMeetingCapture(actorId:string,appId:string,meetingId:string,raw:unknown,authExpires:number,adapter:MeetingTranscriptionAdapter=meetingTranscriptionAdapter){
 const input=z.object({requestId:z.uuid(),expectedVersion:z.number().int().positive(),sdp:z.string().startsWith('v=0').max(131072),language:z.enum(['en','hi']),processingConsent:z.literal(true),retentionConsent:z.literal(true),syntheticDemo:z.literal(true),consentNote:z.string().trim().min(10).max(1000)}).strict().parse(raw);
 if(!Number.isFinite(authExpires)||authExpires<=Date.now())throw new WorkflowError(401,"Staff session expired. Sign in before recording.");
 const capture=await transaction(async db=>{const {meeting}=await meetingIn(db,actorId,appId,meetingId,true);
  if(meeting.status!=='IN_PROGRESS'||meeting.version!==input.expectedVersion)throw new WorkflowError(409,"Start the current meeting and refresh before recording.");
  const key='meeting-capture/'+meetingId+'/'+input.requestId;
  if((await db.query("SELECT id FROM workflow_events WHERE idempotency_key=$1",[key])).rowCount)throw new WorkflowError(409,"This capture was already requested. Stop it before starting a new one.");
  await db.query("UPDATE meeting_captures SET status='ERROR',retention_consent=false,ended_at=now(),issue='Capture expired. Start a new session explicitly.' WHERE analyst_id=$1 AND status IN ('CONNECTING','ACTIVE') AND (expires_at<=now() OR client_until<=now() OR auth_expires_at<=now())",[actorId]);
  if((await db.query("SELECT id FROM meeting_captures WHERE analyst_id=$1 AND status IN ('CONNECTING','ACTIVE')",[actorId])).rowCount)throw new WorkflowError(409,"You already have an active meeting capture. Stop it before starting another.");
  const rate=(await db.query("SELECT count(*)::int AS n FROM meeting_captures WHERE analyst_id=$1 AND started_at>now()-interval '1 hour'",[actorId])).rows[0];if(rate.n>=12)throw new WorkflowError(429,"Meeting capture limit reached. Continue with notes and try later.");
  const id=randomUUID();await db.query("INSERT INTO meeting_captures(id,meeting_id,application_id,analyst_id,status,mode,language,consent_version,consent_note,processing_consent,retention_consent,client_until,auth_expires_at,expires_at) VALUES($1,$2,$3,$4,'CONNECTING',$5,$6,'merchant-meeting-v1',$7,true,true,now()+interval '60 seconds',$8,LEAST(now()+interval '15 minutes',$8::timestamptz))",[id,meetingId,appId,actorId,voiceMode()==='live'?'live':'replay',input.language,input.consentNote,new Date(authExpires)]);
  await event(db,appId,actorId,'meeting.capture_consented',key,{schemaVersion:1,meetingId,captureId:id,consentVersion:'merchant-meeting-v1',language:input.language});return {id};
 });
 let providerId:string|undefined;
 try{
  const result=await adapter({id:capture.id,sdp:input.sdp,language:input.language});providerId=result.providerId;
  await transaction(async db=>{const {meeting}=await meetingIn(db,actorId,appId,meetingId,true);if(meeting.status!=='IN_PROGRESS')throw new WorkflowError(409,"Meeting ended while connecting.");
   const changed=await db.query("UPDATE meeting_captures SET status='ACTIVE',provider_id=$2,provider_model=$3,client_until=now()+interval '45 seconds' WHERE id=$1 AND status='CONNECTING' AND expires_at>now() AND auth_expires_at>now() AND client_until>now() RETURNING id",[capture.id,result.providerId,result.model]);if(!changed.rowCount)throw new WorkflowError(409,"Capture expired or was stopped while connecting.");
  });
  return {id:capture.id,sdp:result.sdp};
 }catch(error){if(providerId)await hangupVoice(providerId).catch(()=>{});await transaction(async db=>{await db.query("UPDATE meeting_captures SET status='ERROR',retention_consent=false,ended_at=now(),issue='Transcription connection failed or expired. No automatic reconnect.' WHERE id=$1 AND status IN ('CONNECTING','ACTIVE')",[capture.id]);});throw error;}
}
export async function captureHeartbeat(actorId:string,appId:string,meetingId:string,id:string){return transaction(async db=>{
 const {meeting}=await meetingIn(db,actorId,appId,meetingId,true);if(meeting.status!=='IN_PROGRESS')throw new WorkflowError(409,"Meeting is no longer in progress.");
 const row=(await db.query("UPDATE meeting_captures SET client_until=LEAST(now()+interval '45 seconds',auth_expires_at,expires_at) WHERE id=$1 AND meeting_id=$2 AND analyst_id=$3 AND status='ACTIVE' AND expires_at>now() AND auth_expires_at>now() AND client_until>now() AND retention_consent RETURNING id,controller_ready,expires_at",[z.uuid().parse(id),meetingId,actorId])).rows[0];if(!row)throw new WorkflowError(409,"Capture stopped or expired. Start a new one explicitly.");return row;
});}
export async function stopMeetingCapture(actorId:string,appId:string,meetingId:string,id:string){
 const row=await transaction(async db=>{
  await meetingIn(db,actorId,appId,meetingId,true);
  const previous=(await db.query("SELECT * FROM meeting_captures WHERE id=$1 AND meeting_id=$2 AND analyst_id=$3 FOR UPDATE",[z.uuid().parse(id),meetingId,actorId])).rows[0];if(!previous)throw new WorkflowError(404,"Capture unavailable.");
  if(['CONNECTING','ACTIVE'].includes(previous.status)){await db.query("UPDATE meeting_captures SET status='STOPPED',retention_consent=false,ended_at=now() WHERE id=$1",[id]);await event(db,appId,actorId,'meeting.capture_stopped','meeting-capture-stop/'+id,{schemaVersion:1,meetingId,captureId:id,prospectiveRetentionRevoked:true});}return previous;
 });
 if(row.mode==='live'&&row.provider_id)await hangupVoice(row.provider_id).catch(()=>{});return {stopped:true};
}
export async function appendProviderTranscript(captureId:string,controllerToken:string,raw:unknown,source:'provider'|'replay'){
 const input=z.object({itemId:z.string().min(1).max(200),text:z.string().trim().min(1).max(8000),offsetMs:z.number().int().min(0).max(3600000).nullable().optional()}).strict().parse(raw);
 return transaction(async db=>{
  // Match the same app→meeting→capture lock order as user commands.
  const binding=(await db.query("SELECT application_id,meeting_id FROM meeting_captures WHERE id=$1",[captureId])).rows[0];if(!binding)throw new WorkflowError(404,"Capture unavailable.");
  await db.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE",[binding.application_id]);await db.query("SELECT id FROM merchant_meetings WHERE id=$1 FOR UPDATE",[binding.meeting_id]);
  const c=(await db.query(`SELECT c.*,m.status AS meeting_status,a.analyst_id AS current_analyst,u.active AS actor_active FROM meeting_captures c JOIN merchant_meetings m ON m.id=c.meeting_id JOIN applications a ON a.id=c.application_id JOIN users u ON u.id=c.analyst_id WHERE c.id=$1 FOR UPDATE OF c`,[captureId])).rows[0];
  if(!c||c.status!=='ACTIVE'||!c.retention_consent||!c.processing_consent||c.meeting_status!=='IN_PROGRESS'||c.current_analyst!==c.analyst_id||!c.actor_active||[c.expires_at,c.auth_expires_at,c.client_until].some(t=>new Date(t).getTime()<=Date.now())||source==='provider'&&(c.mode!=='live'||c.controller_token!==controllerToken||!c.lease_until||new Date(c.lease_until).getTime()<=Date.now())||source==='replay'&&(c.mode!=='replay'||voiceMode()==='live'))throw new WorkflowError(409,"Active consented capture ownership required.");
  const prior=(await db.query("SELECT id,body FROM meeting_entries WHERE capture_id=$1 AND provider_item_id=$2",[captureId,input.itemId])).rows[0];if(prior){if(prior.body!==input.text)throw new WorkflowError(409,"Provider item changed.");return {id:prior.id,duplicate:true};}
  const count=(await db.query("SELECT count(*)::int AS n FROM meeting_entries WHERE meeting_id=$1",[c.meeting_id])).rows[0];if(count.n>=500)throw new WorkflowError(422,"Meeting history limit reached. Complete this meeting and start a follow-up meeting.");
  const id=randomUUID();await db.query("INSERT INTO meeting_entries(id,meeting_id,application_id,kind,body,capture_id,provider_item_id,offset_ms) VALUES($1,$2,$3,'TRANSCRIPT',$4,$5,$6,$7)",[id,c.meeting_id,c.application_id,input.text,captureId,input.itemId,input.offsetMs??null]);return {id,duplicate:false};
 });
}
