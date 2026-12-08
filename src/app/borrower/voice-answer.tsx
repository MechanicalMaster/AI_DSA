"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2 } from "lucide-react";
import { Button } from "../../components/ui/button";
import { VoiceActions, VoiceLanguage, VoiceStatus } from "../../components/voice-controls";
import type { Field } from "../../domain/onboarding/definitions";
const hindi:Record<Field,string>={constitution:"आपके व्यवसाय का कानूनी स्वरूप क्या है?",vintage_years:"आपका व्यवसाय कितने पूरे वर्षों से चल रहा है?",category:"आपका व्यवसाय क्या बेचता है या क्या सेवा देता है?",funding_purpose:"आपको धन किस काम के लिए चाहिए?",requested_amount:"आपको कितने रुपये की फंडिंग चाहिए?",cc_limit:"आपकी स्वीकृत कैश क्रेडिट सीमा कितने रुपये है? यदि नहीं है तो शून्य बताएं।",cc_outstanding:"आपकी कैश क्रेडिट सीमा में अभी कितने रुपये बकाया हैं? यदि नहीं हैं तो शून्य बताएं।",gstin:"आपके व्यवसाय का जी एस टी आई एन क्या है? कृपया अपने पंजीकरण रिकॉर्ड से पढ़ें।"};
export function VoiceAnswer({id,field,version,question,onAnswer}:{id:string;field:Field;version:number;question:string;onAnswer:(value:string)=>void}) {
 const [language,setLanguage]=useState<"en" | "hi">("en"),[consent,setConsent]=useState(false),[recording,setRecording]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[seconds,setSeconds]=useState(0),[supported,setSupported]=useState(false);
 const recorder=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),clock=useRef<ReturnType<typeof setInterval>|null>(null),abort=useRef<AbortController|null>(null),mounted=useRef(true);
 const cleanup=()=>{if(clock.current)clearInterval(clock.current);clock.current=null;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;};
 useEffect(()=>{
  mounted.current=true;setSupported(typeof navigator.mediaDevices?.getUserMedia==="function"&&typeof window.MediaRecorder!=="undefined");
  return ()=>{mounted.current=false;abort.current?.abort();if(recorder.current?.state==="recording"){recorder.current.onstop=null;recorder.current.stop();}cleanup();window.speechSynthesis?.cancel();};
 },[]);
 function readQuestion(){
  if(!window.speechSynthesis){setMessage("Question playback is unavailable on this device. You can still record or type.");return;}
  window.speechSynthesis.cancel();const text=new SpeechSynthesisUtterance(language==="hi"?hindi[field]:question);text.lang=language==="hi"?"hi-IN":"en-IN";
  const voice=window.speechSynthesis.getVoices().find(v=>v.lang.startsWith(language));if(voice)text.voice=voice;
  text.onerror=()=>{if(mounted.current)setMessage("Question playback is unavailable. Read the question above and record or type your answer.");};window.speechSynthesis.speak(text);
 }
 async function start(){
  if(!consent||busy||recording)return;setMessage("");setBusy(true);
  try{
   window.speechSynthesis?.cancel();const media=await navigator.mediaDevices.getUserMedia({audio:true});
   if(!mounted.current){media.getTracks().forEach(t=>t.stop());return;}stream.current=media;
   const mime=["audio/webm;codecs=opus","audio/mp4","audio/ogg;codecs=opus"].find(t=>MediaRecorder.isTypeSupported(t));
   if(!mime)throw new Error("This browser cannot record a supported audio format. Please type your answer.");
   const r=new MediaRecorder(media,{mimeType:mime});recorder.current=r;const chunks:Blob[]=[];let length=0;
   r.ondataavailable=e=>{if(e.data.size){length+=e.data.size;chunks.push(e.data);if(length>6*1024*1024&&r.state==="recording")r.stop();}};
   r.onerror=()=>{cleanup();if(mounted.current){setRecording(false);setBusy(false);setMessage("Recording failed. Please type your answer.");}};
   r.onstop=async()=>{
    cleanup();if(!mounted.current)return;setRecording(false);setBusy(true);setMessage("Transcribing your answer…");
    try{
     const audio=new Blob(chunks,{type:mime});if(!audio.size||audio.size>6*1024*1024)throw new Error("Record a shorter answer and try again.");
     const form=new FormData();form.set("audio",audio,"answer");form.set("requestId",crypto.randomUUID());form.set("expectedVersion",String(version));form.set("field",field);form.set("language",language);form.set("consent","borrower-audio-v1");
     const controller=new AbortController();abort.current=controller;
     const response=await fetch("/api/borrower/applications/"+id+"/voice",{method:"POST",body:form,signal:controller.signal});const result=await response.json();
     if(!response.ok)throw new Error(result.error?.message??"Speech recognition unavailable. Please type your answer.");
     if(mounted.current){onAnswer(result.data.value);setMessage(result.data.valid?"Transcribed. Review the answer below, correct it if needed, then save.":"We heard: “"+result.data.transcript+"”. Edit the answer below into the requested format before saving.");}
    }catch(e){if(mounted.current)setMessage(e instanceof Error?e.message:"Voice unavailable. Please type your answer.");}finally{if(mounted.current)setBusy(false);}
   };
   r.start(1000);setSeconds(0);setRecording(true);setBusy(false);let elapsed=0;
   clock.current=setInterval(()=>{elapsed++;setSeconds(elapsed);if(elapsed>=45&&r.state==="recording")r.stop();},1000);
  }catch(e){cleanup();if(mounted.current){setBusy(false);setMessage(e instanceof Error?e.message:"Microphone unavailable. Please type your answer.");}}
 }
 return <details className="voice-panel"><summary><Mic size={16} aria-hidden="true"/> Talk through your application</summary>
  <p>Hear this question, speak your answer, then review and save it. You can switch to typing at any time.</p>
  <VoiceLanguage label="Voice language" value={language} disabled={recording || busy} onChange={setLanguage} />
  <VoiceActions>
    <Button type="button" variant="outline" disabled={recording || busy} onClick={readQuestion}>
      <Volume2 size={16} aria-hidden="true" /> Hear question
    </Button>
    <Button type="button" variant="outline" disabled={recording || busy} onClick={() => window.speechSynthesis?.cancel()}>
      Stop playback
    </Button>
  </VoiceActions>
  <label className="check-label"><input type="checkbox" checked={consent} disabled={recording||busy} onChange={e=>setConsent(e.target.checked)}/>I agree to OpenAI processing this recording and transcribing my answer. CreditOS does not store raw audio; the answer is saved only when I confirm it below.</label>
  {recording?<Button type="button" variant="outline" onClick={()=>recorder.current?.stop()}><Square size={16} aria-hidden="true"/> Stop and transcribe · {seconds}s / 45s</Button>:<Button type="button" variant="outline" disabled={!consent||busy||!supported} onClick={start}><Mic size={16} aria-hidden="true"/>{busy?"Processing recording…":"Record answer"}</Button>}
  {!supported&&<p>Voice recording is unavailable in this browser. Please type your answer.</p>}
  <VoiceStatus>{message}</VoiceStatus>
 </details>;
}
