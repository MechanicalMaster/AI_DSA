import { cookies } from "next/headers";
import { borrowerSession } from "../domain/borrower/service";
import { sameOrigin } from "./borrower-request";
import { WorkflowError } from "../workflows/transition";
export async function onboardingToken(request:Request,id:string,write=true) {
 if(write)sameOrigin(request);
 const token=(await cookies()).get("borrower")?.value;
 const session=await borrowerSession(token);if(!session||!token)throw new WorkflowError(401,"Verify your invitation email first.");
 if(session.applicationId!==id)throw new WorkflowError(404,"Case unavailable.");return token;
}
