import { cookies } from "next/headers";
import { borrowerSession } from "../../../../domain/borrower/service";
import { privateHeaders } from "../../../../server/borrower-request";
export async function GET() {
 const requestId=crypto.randomUUID(),session=await borrowerSession((await cookies()).get("borrower")?.value);
 if(!session)return Response.json({error:{code:"BORROWER_AUTH",message:"Verify your invitation email to continue."},requestId},{status:401,headers:privateHeaders});
 return Response.json({data:{applicationId:session.applicationId,business:session.business,state:session.state,email:session.email},requestId},{headers:privateHeaders});
}
