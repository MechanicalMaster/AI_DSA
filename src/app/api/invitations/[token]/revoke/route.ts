import { z } from "zod";
import { revokeInvitation } from "../../../../../domain/borrower/service";
import { actionStaff,actionError } from "../../../../../server/action-request";
export async function POST(request:Request,{params}:{params:Promise<{token:string}>}) {
 const requestId=crypto.randomUUID();
 try{const staff=await actionStaff(request);const body=z.object({expectedVersion:z.number().int().positive(),requestId:z.uuid()}).strict().parse(await request.json());await revokeInvitation(staff.id,(await params).token,body.expectedVersion);return Response.json({data:{revoked:true},requestId});}
 catch(error){return actionError(error,requestId);}
}
