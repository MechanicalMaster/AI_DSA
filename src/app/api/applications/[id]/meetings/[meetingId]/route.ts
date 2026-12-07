import { boundedJson } from "../../../../../../server/bounded-json";
import { cookies } from "next/headers";
import { staffFromTicket } from "../../../../../../server/staff";
import { actionStaff,actionError } from "../../../../../../server/action-request";
import { meetingDetail,meetingCommand } from "../../../../../../domain/meetings/service";
import { WorkflowError } from "../../../../../../workflows/transition";
export async function GET(_request:Request,{params}:{params:Promise<{id:string;meetingId:string}>}){const requestId=crypto.randomUUID();try{const actor=await staffFromTicket((await cookies()).get('staff')?.value);if(!actor)throw new WorkflowError(401,'Sign in required.');const p=await params;return Response.json({data:await meetingDetail(actor.id,p.id,p.meetingId),requestId},{headers:{'Cache-Control':'no-store'}});}catch(e){return actionError(e,requestId);}}
export async function POST(request:Request,{params}:{params:Promise<{id:string;meetingId:string}>}){const requestId=crypto.randomUUID();try{const actor=await actionStaff(request),p=await params;return Response.json({data:await meetingCommand(actor.id,p.id,p.meetingId,await boundedJson(request)),requestId},{headers:{'Cache-Control':'no-store'}});}catch(e){return actionError(e,requestId);}}
