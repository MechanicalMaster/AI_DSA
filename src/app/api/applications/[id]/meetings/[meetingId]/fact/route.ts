import { boundedJson } from "../../../../../../../server/bounded-json";
import { actionStaff,actionError } from "../../../../../../../server/action-request";
import { confirmMeetingFact } from "../../../../../../../domain/meetings/service";
export async function POST(request:Request,{params}:{params:Promise<{id:string;meetingId:string}>}){const requestId=crypto.randomUUID();try{const actor=await actionStaff(request),p=await params;return Response.json({data:await confirmMeetingFact(actor.id,p.id,p.meetingId,await boundedJson(request)),requestId},{headers:{'Cache-Control':'no-store'}});}catch(e){return actionError(e,requestId);}}
