import { cookies } from "next/headers";
import { staffFromTicket } from "../../../../../../server/staff";
import { actionError } from "../../../../../../server/action-request";
import { WorkflowError } from "../../../../../../workflows/transition";
import { readLenderCam } from "../../../../../../domain/lender-packages/service";
import { z } from "zod";

export async function GET(_request:Request,{params}:{params:Promise<{id:string;packageId:string}>}) {
  const requestId=crypto.randomUUID();
  try {
    const staff=await staffFromTicket((await cookies()).get("staff")?.value);
    if(!staff) throw new WorkflowError(401,"Sign in required.");
    const {id,packageId}=z.object({id:z.uuid(),packageId:z.uuid()}).parse(await params);
    const pdf=await readLenderCam(staff.id,id,packageId);
    return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=lender-CAM.pdf",
      "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  } catch(error){return actionError(error,requestId);}
}
