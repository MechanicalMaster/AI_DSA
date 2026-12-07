import { createHash } from "node:crypto";
import { z } from "zod";
import { WorkflowError } from "../workflows/transition";
import { voiceMode } from "./voice";
export type MeetingTranscriptionAdapter=(input:{id:string;sdp:string;language:'en'|'hi'})=>Promise<{providerId:string;sdp:string;model:string}>;
export const meetingTranscriptionAdapter:MeetingTranscriptionAdapter=async input=>{
 if(voiceMode()!=='live'||!process.env.LLM_API_KEY)throw new WorkflowError(503,"Live transcription requires VOICE_MODE=live and the server OpenAI key. Notes and scheduling remain available.");
 const model=process.env.VOICE_TRANSCRIBE_MODEL||'gpt-4o-mini-transcribe',form=new FormData();form.set('sdp',input.sdp);
 form.set('session',JSON.stringify({type:'transcription',audio:{input:{transcription:{model,language:input.language},turn_detection:{type:'server_vad',threshold:0.5,prefix_padding_ms:300,silence_duration_ms:700}}}}));
 let response:Response;
 try{response=await fetch('https://api.openai.com/v1/realtime/calls',{method:'POST',headers:{Authorization:'Bearer '+process.env.LLM_API_KEY,'OpenAI-Safety-Identifier':createHash('sha256').update(input.id).digest('hex')},body:form,signal:AbortSignal.timeout(30000)});}catch{throw new WorkflowError(503,"Transcription connection failed. Stop this capture and try a new session explicitly.");}
 if(!response.ok)throw new WorkflowError(503,"The transcription provider rejected this session. Check model access, billing and configuration.");
 const location=new URL(response.headers.get('location')??'','https://api.openai.com');
 if(location.origin!=='https://api.openai.com'||!/^\/v1\/realtime\/calls\/[A-Za-z0-9_-]+$/.test(location.pathname))throw new WorkflowError(503,"Invalid transcription session acknowledgement.");
 return {providerId:location.pathname.split('/').at(-1)!,sdp:z.string().startsWith('v=0').max(131072).parse(await response.text()),model};
};
