import { onboarding } from "../../../../../../domain/onboarding/service";
import { onboardingToken } from "../../../../../../server/onboarding-request";
import { actionError } from "../../../../../../server/action-request";
import { privateHeaders } from "../../../../../../server/borrower-request";
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID();try{const id=(await params).id,token=await onboardingToken(request,id,false);const data=await onboarding(token,id);return Response.json({data,requestId},{headers:privateHeaders});}catch(error){return actionError(error,requestId);}
}
