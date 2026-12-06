import { z } from "zod";
import { allowedRecipient,emailPrerequisites,EmailRejected } from "./email";
import { replayConfig } from "../server/config";
export const authBodySchema=z.discriminatedUnion("kind",[
 z.object({kind:z.literal("INVITATION"),token:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict(),
 z.object({kind:z.literal("OTP"),code:z.string().regex(/^\d{6}$/)}).strict(),
]);
export type AuthBody=z.infer<typeof authBodySchema>;
export type AuthEmailAdapter=(input:{id:string;recipient:string;mode:"live"|"replay";body:AuthBody})=>Promise<{providerId:string;mode:"live"|"replay"}>;
export const authEmailAdapter:AuthEmailAdapter=async input=>{
 allowedRecipient(input.recipient);emailPrerequisites();
 const config=replayConfig();
 if(input.mode==="replay")return {providerId:"replay-auth-"+input.id,mode:"replay"};
 if(config.MODE!=="live"||new URL(config.APP_BASE_URL).protocol!=="https:")throw new Error("Live invitations require HTTPS and live mode");
 const text=input.body.kind==="INVITATION"?`SYNTHETIC DEMO. You consented to receive this secure CreditOS invitation. Open ${new URL("/invitations/"+input.body.token,config.APP_BASE_URL).href} and verify your email. This link expires in 72 hours. Do not forward it. No passwords, banking credentials or OTPs will be requested by phone.`:
  `SYNTHETIC DEMO. Your CreditOS email verification code is ${input.body.code}. It expires in 10 minutes and can be used once. Do not share this code. If you did not request it, ignore this email.`;
 const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+process.env.EMAIL_API_KEY,"Content-Type":"application/json","Idempotency-Key":"auth-mail/"+input.id},
  body:JSON.stringify({from:process.env.EMAIL_FROM,to:[input.recipient],subject:input.body.kind==="INVITATION"?"CreditOS TEST | Secure application invitation":"CreditOS TEST | Email verification code",text})});
 if(!response.ok){if([400,401,403,404,413,422,429].includes(response.status))throw new EmailRejected(response.status===429);throw new Error("Auth email acceptance uncertain");}
 const data=z.object({id:z.string().min(1)}).parse(await response.json());return {providerId:data.id,mode:"live"};
};
