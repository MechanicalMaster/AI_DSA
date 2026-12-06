import { cookies } from "next/headers";
import { borrowerSession } from "../../domain/borrower/service";
import { BorrowerSignout } from "./signout";
export const metadata={title:"CreditOS borrower application",referrer:"no-referrer" as const,robots:{index:false,follow:false}};
export default async function Borrower() {
 const session=await borrowerSession((await cookies()).get("borrower")?.value);
 return <main style={{maxWidth:700,margin:"48px auto",padding:24,fontFamily:"system-ui",lineHeight:1.7}}>
  <p>CreditOS · Synthetic demo</p><h1>Your application</h1>
  {session?<><p>Email verified: {session.email}</p><h2>{session.business}</h2><p>Application ID: {session.applicationId}</p><p>Status: {session.state}</p>
   <p>Your application is saved. Return to this page to resume. After inactivity or expiry, use your invitation and verify your email again.</p><BorrowerSignout/>
  </>:<><p>Your session is missing or expired. Open your secure invitation email and verify a new code to resume.</p><p>Contact your CreditOS representative if your link has expired or was revoked.</p></>}
 </main>;
}
