import { reconcileSubmission } from "../../../../../domain/submissions/service";
import { actionStaff,actionError } from "../../../../../server/action-request";
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID();
 try{const staff=await actionStaff(request);const data=await reconcileSubmission(staff.id,(await params).id,await request.json());return Response.json({data,requestId});}
 catch(error){return actionError(error,requestId);}
}
