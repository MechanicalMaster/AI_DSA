import { requestOtp } from "../../../../../domain/borrower/service";
import { actionError } from "../../../../../server/action-request";
import { sameOrigin,borrowerClientKey,privateHeaders } from "../../../../../server/borrower-request";
export async function POST(request:Request,{params}:{params:Promise<{token:string}>}) {
 const requestId=crypto.randomUUID();
 try{sameOrigin(request);const data=await requestOtp((await params).token,await request.json(),borrowerClientKey(request));return Response.json({data,requestId},{headers:privateHeaders});}
 catch(error){return actionError(error,requestId);}
}
