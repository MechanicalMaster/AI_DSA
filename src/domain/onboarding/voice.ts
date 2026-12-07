import { z } from "zod";
import { fields, definitions, normalizeAnswer, type Field } from "./plan";
import { transaction } from "../cam/service";
import { inputs, lockedBorrower } from "./service";
import { WorkflowError } from "../../workflows/transition";
export const voiceConsentVersion="borrower-audio-v1";
export const voiceInput=z.object({requestId:z.uuid(),expectedVersion:z.number().int().positive(),field:z.enum(fields),language:z.enum(["en","hi"]),consent:z.literal(voiceConsentVersion)}).strict();
export type VoiceTranscriber=(audio:File,language:"en"|"hi")=>Promise<string>;
export function voiceAnswer(field:Field,transcript:string) {
 let value=transcript.trim().replace(/[।.!?]+$/,"").trim().replace(/[०-९]/g,c=>String(c.charCodeAt(0)-0x0966));
 if(definitions[field].component==="amount")value=value.replace(/^(?:INR|Rs\.?|₹)\s*/i,"").replace(/\s*(?:rupees|रुपये)\s*$/i,"");
 if(["requested_amount","cc_limit","cc_outstanding"].includes(field)&&/^\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?$/.test(value))value=value.replaceAll(",","");
 if(field==="gstin")value=value.replace(/[\s.-]/g,"").toUpperCase();
 const hindiOptions:Partial<Record<Field,Record<string,string>>>={constitution:{"प्रोपराइटरशिप":"Proprietorship","एकल स्वामित्व":"Proprietorship","साझेदारी":"Partnership","पार्टनरशिप":"Partnership","प्राइवेट लिमिटेड कंपनी":"Private limited company","अन्य":"Other"},funding_purpose:{"इन्वेंटरी":"Inventory","कार्यशील पूंजी":"Working capital","वर्किंग कैपिटल":"Working capital","उपकरण":"Equipment","अन्य":"Other"}};
 value=hindiOptions[field]?.[value]??value;
 const option=definitions[field].options?.find(o=>o.toLowerCase()===value.toLowerCase());if(option)value=option;
 try{return {value:normalizeAnswer(field,value),valid:true};}catch{return {value:transcript.trim(),valid:false};}
}
export const openaiTranscribe:VoiceTranscriber=async(audio,language)=>{
 if((process.env.VOICE_MODE??process.env.MODE)!=="live"||!process.env.LLM_API_KEY)throw new WorkflowError(503,"Voice input is unavailable. Please type your answer.");
 const form=new FormData();form.set("file",audio,"answer."+(audio.type.includes("mp4")?"m4a":audio.type.includes("ogg")?"ogg":"webm"));
 form.set("model",process.env.VOICE_TRANSCRIBE_MODEL||"gpt-4o-mini-transcribe");form.set("language",language);
 let response:Response;try{response=await fetch("https://api.openai.com/v1/audio/transcriptions",{method:"POST",headers:{Authorization:"Bearer "+process.env.LLM_API_KEY},body:form,signal:AbortSignal.timeout(45000)});}catch{throw new WorkflowError(503,"Speech recognition could not connect. Please type your answer or try again later.");}
 if(!response.ok)throw new WorkflowError(503,"Speech recognition is unavailable. Please type your answer or try again later.");
 const result=z.object({text:z.string().trim().min(1).max(2000)}).safeParse(await response.json());
 if(!result.success)throw new WorkflowError(422,"No clear answer was heard. Try a shorter recording or type your answer.");return result.data.text;
};
export async function transcribeAnswer(token:string,id:string,raw:unknown,audio:File,transcriber:VoiceTranscriber=openaiTranscribe) {
 const input=voiceInput.parse(raw);
 if(!(audio instanceof File)||audio.size<1||audio.size>6*1024*1024||!["audio/webm","audio/mp4","audio/ogg","audio/wav"].includes(audio.type.split(";")[0]))throw new WorkflowError(400,"Record a short audio answer, up to 6 MB.");
 // Lock/rate-limit before paid provider work. Metadata is retained; audio/transcript are not.
 await transaction(async db=>{
  const {app,session}=await lockedBorrower(db,token,id);const data=await inputs(db,id);
  if(app.version!==input.expectedVersion||(data.question?.field!==input.field&&data.confirmed[input.field]===undefined&&!(app.borrower_profile_ready&&['funding_purpose','requested_amount','cc_limit','cc_outstanding'].includes(input.field))))throw new WorkflowError(409,"The question changed. Refresh before recording.");
  if((await db.query("SELECT id FROM borrower_voice_attempts WHERE id=$1",[input.requestId])).rowCount)throw new WorkflowError(409,"This recording has already been submitted. Record another answer if needed.");
  const rate=(await db.query("SELECT count(*) FILTER(WHERE created_at>now()-interval '1 minute')::int AS minute,count(*)::int AS day FROM borrower_voice_attempts WHERE application_id=$1 AND created_at>now()-interval '1 day'",[id])).rows[0];
  if(rate.minute>=8||rate.day>=80)throw new WorkflowError(429,"Voice limit reached. Continue by typing or try later.");
  await db.query("INSERT INTO borrower_voice_attempts(id,application_id,session_id,field,language,expected_version,model,consent_version) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",[input.requestId,id,session.id,input.field,input.language,input.expectedVersion,process.env.VOICE_TRANSCRIBE_MODEL||"gpt-4o-mini-transcribe",input.consent]);
 });
 const transcript=await transcriber(audio,input.language);
 if(!transcript.trim()||transcript.length>2000)throw new WorkflowError(422,"No clear short answer was heard. Please type it instead.");
 await transaction(async db=>{
  const {app}=await lockedBorrower(db,token,id);const data=await inputs(db,id);
  if(app.version!==input.expectedVersion||(data.question?.field!==input.field&&data.confirmed[input.field]===undefined&&!(app.borrower_profile_ready&&['funding_purpose','requested_amount','cc_limit','cc_outstanding'].includes(input.field))))throw new WorkflowError(409,"Your application changed while transcribing. Refresh and review the current question.");
 });
 return {transcript,...voiceAnswer(input.field,transcript)};
}
