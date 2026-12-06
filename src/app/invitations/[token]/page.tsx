import { Verification } from "./verify";
export const metadata={title:"CreditOS secure invitation",referrer:"no-referrer" as const,robots:{index:false,follow:false}};
export default async function Invitation({params}:{params:Promise<{token:string}>}) {
 return <main style={{maxWidth:650,margin:"48px auto",padding:24,fontFamily:"system-ui",lineHeight:1.7}}>
  <p>CreditOS · Synthetic demo</p><h1>Verify your invitation email</h1>
  <p>Your application details remain private until email verification. Invitation links expire after seventy-two hours and can be revoked.</p>
  <Verification token={(await params).token}/><p><a href="/borrower">Resume a verified application</a></p>
 </main>;
}
