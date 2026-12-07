import WebSocket from "ws";
import { randomUUID } from "node:crypto";
import { transaction } from "../cam/service";
import { appendProviderTranscript } from "./capture";
import { hangupVoice,voiceMode } from "../../adapters/voice";
const sockets=new Map<string,WebSocket>();
export async function pollMeetingControllers(){
 const expired=await transaction(async db=>(await db.query(`UPDATE meeting_captures c SET status='ERROR',retention_consent=false,ended_at=now(),issue='Capture expired, consent ended or analyst access changed. Start a new session explicitly.'
  WHERE c.status IN ('CONNECTING','ACTIVE') AND (c.expires_at<=now() OR c.auth_expires_at<=now() OR c.client_until<=now() OR c.controller_token IS NOT NULL AND c.lease_until<=now()
   OR NOT EXISTS(SELECT 1 FROM merchant_meetings m JOIN applications a ON a.id=m.application_id JOIN users u ON u.id=c.analyst_id WHERE m.id=c.meeting_id AND m.status='IN_PROGRESS' AND a.analyst_id=c.analyst_id AND u.active AND u.role='ANALYST')) RETURNING c.provider_id,c.mode`)).rows);
 for(const c of expired)if(c.mode==='live'&&c.provider_id)void hangupVoice(c.provider_id).catch(()=>{});
 if(voiceMode()!=='live'||sockets.size>=4)return;
 const c=await transaction(async db=>{const row=(await db.query("SELECT * FROM meeting_captures WHERE mode='live' AND status='ACTIVE' AND provider_id IS NOT NULL AND controller_token IS NULL AND expires_at>now() AND client_until>now() AND auth_expires_at>now() ORDER BY started_at FOR UPDATE SKIP LOCKED LIMIT 1")).rows[0];if(!row)return null;row.controller_token=randomUUID();await db.query("UPDATE meeting_captures SET controller_token=$2,lease_until=now()+interval '30 seconds' WHERE id=$1",[row.id,row.controller_token]);return row;});
 if(!c)return;
 const socket=new WebSocket('wss://api.openai.com/v1/realtime?call_id='+encodeURIComponent(c.provider_id),{headers:{Authorization:'Bearer '+process.env.LLM_API_KEY},maxPayload:1024*1024,handshakeTimeout:15000});sockets.set(c.id,socket);
 let closing=false,chain=Promise.resolve();const offsets=new Map<string,number>();
 const finish=async()=>{if(closing)return;closing=true;await transaction(async db=>{await db.query("UPDATE meeting_captures SET status='ERROR',retention_consent=false,controller_ready=false,ended_at=now(),issue='Transcription connection closed. Review saved entries; restart explicitly if needed.' WHERE id=$1 AND status='ACTIVE' AND controller_token=$2",[c.id,c.controller_token]);}).catch(()=>{});await hangupVoice(c.provider_id).catch(()=>{});socket.close();};
 const heartbeat=setInterval(()=>{void transaction(async db=>{
  const row=(await db.query(`UPDATE meeting_captures c SET lease_until=now()+interval '30 seconds' WHERE c.id=$1 AND c.status='ACTIVE' AND c.controller_token=$2 AND c.lease_until>now() AND c.expires_at>now() AND c.client_until>now() AND c.auth_expires_at>now() AND c.retention_consent
   AND EXISTS(SELECT 1 FROM applications a JOIN merchant_meetings m ON m.application_id=a.id JOIN users u ON u.id=c.analyst_id WHERE a.id=c.application_id AND m.id=c.meeting_id AND m.status='IN_PROGRESS' AND a.analyst_id=c.analyst_id AND u.active AND u.role='ANALYST') RETURNING c.id`,[c.id,c.controller_token])).rows[0];if(!row)void finish();
 }).catch(()=>void finish());},5000);
 socket.on('open',()=>{void transaction(async db=>{const r=await db.query("UPDATE meeting_captures SET controller_ready=true WHERE id=$1 AND status='ACTIVE' AND controller_token=$2 AND expires_at>now() AND client_until>now() AND auth_expires_at>now() RETURNING id",[c.id,c.controller_token]);if(!r.rowCount)void finish();}).catch(()=>void finish());});
 socket.on('message',data=>{chain=chain.then(async()=>{
  const m=JSON.parse(data.toString());
  if(m.type==='input_audio_buffer.speech_started'&&typeof m.item_id==='string'&&Number.isInteger(m.audio_start_ms)){if(offsets.size>500)offsets.clear();offsets.set(m.item_id,m.audio_start_ms);}
  if(m.type==='conversation.item.input_audio_transcription.completed'&&!closing){await appendProviderTranscript(c.id,c.controller_token,{itemId:String(m.item_id??m.event_id),text:String(m.transcript),offsetMs:offsets.get(m.item_id)??null},'provider');offsets.delete(m.item_id);}
  if(m.type==='error'&&m.error?.code!=='input_audio_buffer_commit_empty'||m.type==='conversation.item.input_audio_transcription.failed')await finish();
 }).catch(()=>void finish());});
 socket.on('error',()=>void finish());socket.on('close',()=>{clearInterval(heartbeat);sockets.delete(c.id);void finish();});
}
export function stopMeetingControllers(){for(const s of sockets.values())s.close();}
