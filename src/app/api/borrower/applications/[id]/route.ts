import { cookies } from "next/headers";
import { borrowerSession } from "../../../../../domain/borrower/service";
import { privateHeaders } from "../../../../../server/borrower-request";
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID(),session=await borrowerSession((await cookies()).get("borrower")?.value);
 if(!session)return Response.json({error:{code:"BORROWER_AUTH",message:"Email verification required."},requestId},{status:401,headers:privateHeaders});
 if(session.applicationId!==(await params).id)return Response.json({error:{code:"CASE_UNAVAILABLE",message:"Case unavailable."},requestId},{status:404,headers:privateHeaders});
 return Response.json({data:{applicationId:session.applicationId,business:session.business,state:session.state},requestId},{headers:privateHeaders});
}
