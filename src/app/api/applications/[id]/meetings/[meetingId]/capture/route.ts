import { boundedJson } from "../../../../../../../server/bounded-json";
import { cookies } from "next/headers";
import { z } from "zod";
import { actionStaff,actionError } from "../../../../../../../server/action-request";
import { connectMeetingCapture,captureHeartbeat,stopMeetingCapture } from "../../../../../../../domain/meetings/capture";
import { WorkflowError } from "../../../../../../../workflows/transition";
export async function POST(request:Request,{params}:{params:Promise<{id:string;meetingId:string}>}){
 const requestId=crypto.randomUUID();try{
  const actor=await actionStaff(request),p=await params;if(Number(request.headers.get('content-length'))>150000)throw new WorkflowError(413,'Capture request too large.');
  const raw=await boundedJson(request,150000);
  if(raw.action==='HEARTBEAT'||raw.action==='STOP'){
   const input=z.object({action:z.enum(['HEARTBEAT','STOP']),captureId:z.uuid()}).strict().parse(raw);
   const data=input.action==='STOP'?await stopMeetingCapture(actor.id,p.id,p.meetingId,input.captureId):await captureHeartbeat(actor.id,p.id,p.meetingId,input.captureId);
   return Response.json({data,requestId},{headers:{'Cache-Control':'no-store'}});
  }
  const ticket=(await cookies()).get('staff')?.value??'',expiry=Number(ticket.split('.')[1]);
  const data=await connectMeetingCapture(actor.id,p.id,p.meetingId,raw,expiry);return Response.json({data,requestId},{headers:{'Cache-Control':'no-store'}});
 }catch(e){const r=actionError(e,requestId);r.headers.set('Cache-Control','no-store');return r;}
}
