import { requestProfileReview } from "../../../../../../domain/borrower-profile/review";
import { submitForReview } from "../../../../../../domain/onboarding/service";
import { onboardingToken } from "../../../../../../server/onboarding-request";
import { actionError } from "../../../../../../server/action-request";
import { privateHeaders } from "../../../../../../server/borrower-request";
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID();try{const id=(await params).id,token=await onboardingToken(request,id);const body=await request.json();const data=body?.flow==="PROFILE_V2"?await requestProfileReview(token,id,body):await submitForReview(token,id,body);return Response.json({data,requestId},{headers:privateHeaders});}catch(error){return actionError(error,requestId);}
}
