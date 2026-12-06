import { issueInvitation } from "../../../../../domain/borrower/service";
import { actionStaff,actionError } from "../../../../../server/action-request";
import { privateHeaders } from "../../../../../server/borrower-request";
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID();
 try{const staff=await actionStaff(request);const data=await issueInvitation(staff.id,(await params).id,await request.json());return Response.json({data,requestId},{headers:privateHeaders});}
 catch(error){return actionError(error,requestId);}
}
