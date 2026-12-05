import { cookies } from "next/headers";
import { staffFromTicket } from "./staff";
import { replayConfig } from "./config";
import { WorkflowError } from "../workflows/transition";
export async function actionStaff(request:Request) {
  const staff=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!staff) throw new WorkflowError(401,"Sign in required.");
  if(request.headers.get("origin")!==new URL(replayConfig().APP_BASE_URL).origin) throw new WorkflowError(403,"Same-origin action required.");
  return staff;
}
export function actionError(error:unknown,requestId:string) {
  return Response.json({error:{code:"ACTION_BLOCKED",message:error instanceof WorkflowError?error.message:"Invalid request or unavailable prerequisite."},requestId},{status:error instanceof WorkflowError?error.status:400});
}
