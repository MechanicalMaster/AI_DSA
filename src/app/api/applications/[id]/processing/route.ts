import { cookies } from "next/headers";
import { staffFromTicket } from "../../../../../server/staff";
import { actionStaff,actionError } from "../../../../../server/action-request";
import { processing,retryExtractionCommand } from "../../../../../domain/documents/processing";
import { WorkflowError } from "../../../../../workflows/transition";
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID();try{const actor=await staffFromTicket((await cookies()).get("staff")?.value);if(!actor)throw new WorkflowError(401,"Sign in required.");return Response.json({data:await processing(actor.id,(await params).id),requestId},{headers:{"Cache-Control":"no-store"}});}catch(e){return actionError(e,requestId);}
}
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID();try{const actor=await actionStaff(request);return Response.json({data:await retryExtractionCommand(actor.id,(await params).id,await request.json()),requestId},{headers:{"Cache-Control":"no-store"}});}catch(e){return actionError(e,requestId);}
}
