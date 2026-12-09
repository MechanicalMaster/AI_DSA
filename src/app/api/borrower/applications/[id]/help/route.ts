import { requestHelp } from "../../../../../../domain/onboarding/service";
import { onboardingToken } from "../../../../../../server/onboarding-request";
import { boundedJson } from "../../../../../../server/bounded-json";
import { actionError } from "../../../../../../server/action-request";
import { privateHeaders } from "../../../../../../server/borrower-request";
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID();try{const id=(await params).id,token=await onboardingToken(request,id);const data=await requestHelp(token,id,await boundedJson(request));return Response.json({data,requestId},{headers:privateHeaders});}catch(error){return actionError(error,requestId);}
}
