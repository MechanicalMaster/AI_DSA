import { cookies } from "next/headers";
import { verifyOtp } from "../../../../../domain/borrower/service";
import { actionError } from "../../../../../server/action-request";
import { sameOrigin,borrowerClientKey,borrowerCookie,privateHeaders } from "../../../../../server/borrower-request";
export async function POST(request:Request,{params}:{params:Promise<{token:string}>}) {
 const requestId=crypto.randomUUID();
 try{
  sameOrigin(request);const result=await verifyOtp((await params).token,await request.json(),borrowerClientKey(request));
  (await cookies()).set("borrower",result.token,borrowerCookie());
  return Response.json({data:{applicationId:result.applicationId},requestId},{headers:privateHeaders});
 }catch(error){return actionError(error,requestId);}
}
