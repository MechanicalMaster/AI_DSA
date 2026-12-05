import { cookies } from "next/headers";
import { staffFromTicket } from "../../../../../server/staff";
import { resolveQuery } from "../../../../../domain/credit/review";
import { WorkflowError } from "../../../../../workflows/transition";
import { replayConfig } from "../../../../../server/config";

export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
  const requestId=crypto.randomUUID();
  try {
    const staff=await staffFromTicket((await cookies()).get("staff")?.value);
    if(!staff) throw new WorkflowError(401,"Sign in required.");
    if(request.headers.get("origin")!==new URL(replayConfig().APP_BASE_URL).origin) throw new WorkflowError(403,"Same-origin action required.");
    await resolveQuery(staff.id,(await params).id,await request.json());
    return Response.json({data:{status:"RESOLVED"},requestId});
  } catch(error) {
    return Response.json({error:{code:"RESOLUTION_BLOCKED",message:error instanceof WorkflowError?error.message:"Reason, source evidence and current case version are required."},requestId},
      {status:error instanceof WorkflowError?error.status:422});
  }
}
