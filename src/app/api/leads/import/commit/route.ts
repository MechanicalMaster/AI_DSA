import { actionStaff,actionError } from "../../../../../server/action-request";
import { commitLeads } from "../../../../../domain/leads/service";
export async function POST(request:Request) {
 const requestId=crypto.randomUUID();try{const staff=await actionStaff(request);const data=await commitLeads(staff.id,await request.json());return Response.json({data,requestId},{headers:{"Cache-Control":"private, no-store"}});}catch(error){return actionError(error,requestId);}
}
