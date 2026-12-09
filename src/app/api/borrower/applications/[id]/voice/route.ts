import { transcribeAnswer } from "../../../../../../domain/onboarding/voice";
import { onboardingToken } from "../../../../../../server/onboarding-request";
import { actionError } from "../../../../../../server/action-request";
import { privateHeaders } from "../../../../../../server/borrower-request";
import { WorkflowError } from "../../../../../../workflows/transition";
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID();
 try {
  const id=(await params).id,token=await onboardingToken(request,id);
  if(Number(request.headers.get("content-length"))>6*1024*1024+16384)throw new WorkflowError(413,"Recording is too large. Use a shorter answer.");
  // Bound the body even when no Content-Length header is supplied.
  const reader=request.body?.getReader();if(!reader)throw new WorkflowError(400,"Recording required.");
  let size=0;const parts:Uint8Array[]=[];
  while(true){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;if(size>6*1024*1024+16384){await reader.cancel();throw new WorkflowError(413,"Recording is too large.");}parts.push(chunk.value);}
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
  const form=await new Response(bytes,{headers:{"content-type":request.headers.get("content-type")??""}}).formData();
  const audio=form.get("audio");if(!(audio instanceof File))throw new WorkflowError(400,"Audio recording required.");
  const data=await transcribeAnswer(token,id,{requestId:form.get("requestId"),expectedVersion:Number(form.get("expectedVersion")),field:form.get("field"),language:form.get("language"),consent:form.get("consent"),checkpointVersion:form.has("checkpointVersion")?Number(form.get("checkpointVersion")):undefined},audio);
  return Response.json({data,requestId},{headers:privateHeaders});
 }catch(error){const response=actionError(error,requestId);response.headers.set("Cache-Control","no-store");return response;}
}
