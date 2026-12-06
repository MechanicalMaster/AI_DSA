import { cookies } from "next/headers";
import { logoutBorrower } from "../../../../domain/borrower/service";
import { actionError } from "../../../../server/action-request";
import { sameOrigin,borrowerCookie,privateHeaders } from "../../../../server/borrower-request";
export async function POST(request:Request) {
 const requestId=crypto.randomUUID();
 try{sameOrigin(request);const jar=await cookies();await logoutBorrower(jar.get("borrower")?.value);jar.set("borrower","",{...borrowerCookie(),maxAge:0});return Response.json({data:{signedOut:true},requestId},{headers:privateHeaders});}
 catch(error){return actionError(error,requestId);}
}
