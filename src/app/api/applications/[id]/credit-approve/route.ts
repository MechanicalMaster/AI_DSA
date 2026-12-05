import { cookies } from "next/headers";
import { z } from "zod";
import { staffFromTicket } from "../../../../../server/staff";
import { creditReadiness } from "../../../../../domain/credit/gates";
import { WorkflowError } from "../../../../../workflows/transition";
import { replayConfig } from "../../../../../server/config";

export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
  const requestId=crypto.randomUUID();
  try {
    const staff=await staffFromTicket((await cookies()).get("staff")?.value);
    if(!staff) throw new WorkflowError(401,"Sign in required.");
    if(request.headers.get("origin")!==new URL(replayConfig().APP_BASE_URL).origin) throw new WorkflowError(403,"Same-origin action required.");
    const id=z.uuid().parse((await params).id);
    const input=z.object({analysisId:z.uuid(),expectedVersion:z.number().int().positive()}).strict().parse(await request.json());
    const blockers=await creditReadiness(staff.id,id,input.analysisId,input.expectedVersion);
    return Response.json({error:{code:"CREDIT_PREREQUISITES",message:"Credit approval requires current reviewed prerequisites.",details:blockers.length?blockers:["Credit approval action is available in T09."]},requestId},{status:422});
  } catch(error) {
    return Response.json({error:{code:"CREDIT_BLOCKED",message:error instanceof WorkflowError?error.message:"Invalid request."},requestId},
      {status:error instanceof WorkflowError?error.status:400});
  }
}
