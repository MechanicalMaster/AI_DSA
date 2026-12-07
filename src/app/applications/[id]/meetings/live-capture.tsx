"use client";
import { useEffect,useRef,useState } from "react";
import { Button } from "../../../../components/ui/button";
import { Mic,Pause,Square } from "lucide-react";
import type { MeetingData } from "./types";
export function LiveCapture({applicationId,data,onRefresh}:{applicationId:string;data:MeetingData;onRefresh:()=>Promise<void>}){
 const [language,setLanguage]=useState('en'),[processing,setProcessing]=useState(false),[retention,setRetention]=useState(false),[synthetic,setSynthetic]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[localCapture,setLocalCapture]=useState<string|null>(null),[draft,setDraft]=useState(''),[supported,setSupported]=useState(false),[turnActive,setTurnActive]=useState(false);
 const channelRef=useRef<RTCDataChannel|null>(null);
 const pc=useRef<RTCPeerConnection|null>(null),media=useRef<MediaStream|null>(null),captureId=useRef<string|null>(null),mounted=useRef(true),lastItem=useRef(''),base='/api/applications/'+applicationId+'/meetings/'+data.meeting.id+'/capture';
 const release=()=>{channelRef.current=null;pc.current?.close();pc.current=null;media.current?.getTracks().forEach(t=>t.stop());media.current=null;};
 async function command(body:object,keepalive=false){const r=await fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive});const b=await r.json();if(!r.ok)throw Error(b.error?.message??'Capture unavailable.');return b.data;}
 async function stop(label='Capture stopped. Finalized consented transcript entries remain saved; any unfinished draft was discarded.'){
  const id=captureId.current;captureId.current=null;release();setLocalCapture(null);setDraft('');setTurnActive(false);setRetention(false);setProcessing(false);
  if(id)try{await command({action:'STOP',captureId:id});setMessage(label);}catch{setMessage('Microphone stopped locally. Server capture will expire; refresh to verify saved history.');}await onRefresh();
 }
 useEffect(()=>{mounted.current=true;setSupported(typeof RTCPeerConnection!=='undefined'&&typeof navigator.mediaDevices?.getUserMedia==='function');const leave=()=>{const id=captureId.current;captureId.current=null;release();if(id)void fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'STOP',captureId:id}),keepalive:true}).catch(()=>{});};window.addEventListener('pagehide',leave);return()=>{mounted.current=false;window.removeEventListener('pagehide',leave);leave();};},[base]);
 useEffect(()=>{
  if(!localCapture)return;
  let working=false;const tick=async()=>{if(working)return;working=true;try{const result=await command({action:'HEARTBEAT',captureId:localCapture});if(result.controller_ready&&media.current){media.current.getAudioTracks().forEach(t=>t.enabled=true);setMessage('Live transcription active. Speak naturally. Use Finish spoken answer if a short answer is still pending.');}await onRefresh();}catch(e){release();captureId.current=null;setLocalCapture(null);setDraft('');setMessage(e instanceof Error?e.message:'Capture stopped.');}finally{working=false;}};
  void tick();const timer=setInterval(()=>void tick(),10000);return()=>clearInterval(timer);
 },[localCapture]);
 useEffect(()=>{if(localCapture&&(!data.editable||data.meeting.status!=='IN_PROGRESS'||data.capture?.id===localCapture&&!['ACTIVE','CONNECTING'].includes(data.capture.status))){void stop('Capture ended. Check the meeting status and saved history.');}},[data.capture?.status,data.meeting.status,data.editable]);
 async function start(){
  setBusy(true);setMessage('Requesting microphone access…');
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:true});if(!mounted.current){stream.getTracks().forEach(t=>t.stop());return;}media.current=stream;stream.getAudioTracks().forEach(t=>t.enabled=false);
   const peer=new RTCPeerConnection();pc.current=peer;stream.getTracks().forEach(track=>peer.addTrack(track,stream));const channel=peer.createDataChannel('oai-events');channelRef.current=channel;
   channel.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.type==='input_audio_buffer.speech_started')setTurnActive(true);if(m.type==='input_audio_buffer.committed')setTurnActive(false);if(m.type==='conversation.item.input_audio_transcription.delta'){if(lastItem.current!==m.item_id){lastItem.current=m.item_id;setDraft('');}setDraft(previous=>(previous+String(m.delta??'')).slice(-4000));}if(m.type==='conversation.item.input_audio_transcription.completed')setDraft('');}catch{}};
   peer.onconnectionstatechange=()=>{if(['failed','disconnected'].includes(peer.connectionState)&&captureId.current)void stop('Audio connection interrupted. Start a new capture explicitly.');};
   const offer=await peer.createOffer();await peer.setLocalDescription(offer);
   const result=await command({requestId:crypto.randomUUID(),expectedVersion:data.meeting.version,sdp:offer.sdp,language,processingConsent:processing,retentionConsent:retention,syntheticDemo:synthetic,consentNote:String((document.getElementById('meeting-consent-note') as HTMLTextAreaElement)?.value??'')});
   if(!mounted.current){void command({action:'STOP',captureId:result.id},true).catch(()=>{});release();return;}
   captureId.current=result.id;await peer.setRemoteDescription({type:'answer',sdp:result.sdp});setLocalCapture(result.id);setMessage('Connected. Waiting for the server transcription listener before enabling audio…');await onRefresh();
  }catch(e){const id=captureId.current;captureId.current=null;release();if(id)void command({action:'STOP',captureId:id}).catch(()=>{});setMessage(e instanceof Error?e.message:'Could not start transcription.');}finally{if(mounted.current)setBusy(false);}
 }
 const active=data.capture&&['ACTIVE','CONNECTING'].includes(data.capture.status);
 return <section id="meeting-live" className="workspace-panel meeting-capture"><h2><Mic size={18} aria-hidden="true"/>Live merchant Q&A</h2><p>The analyst and merchant speak through this browser. The app transcribes the conversation and suggests questions; only your explicit confirmations create business facts.</p><p className="field-hint">No raw audio is stored by CreditOS. Speaker identity and transcript accuracy require review. Each capture ends after 15 minutes or staff-session expiry.</p>
  {!data.liveAvailable&&<p className="processing-issue">Live audio is unavailable in this environment. Scheduling, notes and follow-ups remain available.</p>}
  {data.editable&&data.meeting.status==='IN_PROGRESS'&&<>
   {active?<div className="meeting-live-controls"><p className="live-indicator">{localCapture?'Microphone connected on this page':'Capture active on another page'} · {data.capture?.controller_ready?'Server listener ready':'Connecting listener'}</p><Button variant="outline" onClick={()=>void stop('Capture paused. Resume requires a new consented capture.')} disabled={!localCapture||busy}><Pause size={16} aria-hidden="true"/>Pause</Button><Button variant="outline" disabled={!localCapture||!turnActive||busy} onClick={()=>{if(channelRef.current?.readyState==='open'){channelRef.current.send(JSON.stringify({type:'input_audio_buffer.commit'}));setTurnActive(false);setMessage('Finalizing the spoken answer. The provider-confirmed transcript will appear in history.');}}}>Finish spoken answer</Button><Button variant="outline" onClick={()=>{if(!captureId.current&&data.capture)captureId.current=data.capture.id;void stop();}} disabled={busy}><Square size={16} aria-hidden="true"/>Stop capture and retention</Button></div>:<form onSubmit={e=>{e.preventDefault();void start();}}>
    <label>Transcription language<select value={language} onChange={e=>setLanguage(e.target.value)} disabled={busy}><option value="en">English</option><option value="hi">हिन्दी — Hindi</option></select></label>
    <label className="check-label"><input type="checkbox" checked={processing} onChange={e=>setProcessing(e.target.checked)} required disabled={busy}/>All participants agree to microphone audio being processed by OpenAI.</label>
    <label className="check-label"><input type="checkbox" checked={retention} onChange={e=>setRetention(e.target.checked)} required disabled={busy}/>All participants agree to retaining this conversation's transcript in this application. Stopping capture stops further retention.</label>
    <label className="check-label"><input type="checkbox" checked={synthetic} onChange={e=>setSynthetic(e.target.checked)} required disabled={busy}/>This is a consenting test conversation using fictional business information.</label>
    <label>Consent source and scope<textarea id="meeting-consent-note" required minLength={10} maxLength={1000} rows={2} disabled={busy}/></label>
    <Button disabled={busy||!supported||!data.liveAvailable||!processing||!retention||!synthetic}>{busy?'Connecting…':'Start live transcription'}</Button>
   </form>}
  </>}
  {data.meeting.status!=='IN_PROGRESS'&&<p>Start the meeting before enabling live transcription.</p>}
  {!supported&&<p>This browser cannot provide microphone/WebRTC access. Continue with typed notes.</p>}
  {data.capture&&<details className="meeting-consent-record"><summary>Capture and consent record</summary><p>{data.capture.mode==='live'?'Live provider capture':'Replay capture'} · {data.capture.status.replaceAll('_',' ')} · {data.capture.retention_consent?'Retention consent active':'Further retention stopped'}</p><p>{data.capture.consent_note}</p><p className="field-hint">Consent version: {data.capture.consent_version}</p></details>}
  {data.capture?.issue&&<p>{data.capture.issue}</p>}{message&&<p role="status">{message}</p>}{draft&&<p className="transcript-draft"><strong>Live draft:</strong> {draft}</p>}
 </section>;
}
