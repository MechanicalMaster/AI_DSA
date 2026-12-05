import { z } from "zod";
export const recipientSchema=z.email().max(254).refine(v=>v===v.trim()&&!/[\r\n,;<>]/.test(v));
export function allowedRecipient(raw:string,env:Record<string,string|undefined>=process.env) {
 const recipient=recipientSchema.parse(raw).toLowerCase();
 const allowed=(env.TEST_EMAIL_ALLOWLIST??"").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean);
 if(!allowed.length||!allowed.every(s=>recipientSchema.safeParse(s).success)||!allowed.includes(recipient)) throw new Error("Recipient is not an exact allowlisted test mailbox");
 return recipient;
}
export function emailPrerequisites(env:Record<string,string|undefined>=process.env) {
 if(env.MODE!=="live")return;
 if(!env.EMAIL_API_KEY||!env.EMAIL_WEBHOOK_SECRET||!env.EMAIL_FROM||!recipientSchema.safeParse(env.EMAIL_FROM).success) throw new Error("Live email requires Resend API key, webhook secret and verified EMAIL_FROM mailbox");
 if(!(env.TEST_EMAIL_ALLOWLIST??"").trim()) throw new Error("Live email requires a test mailbox allowlist");
}
export type EmailInput={submissionId:string;applicationId:string;revision:number;recipient:string;sha256:string;pdf:Buffer;idempotencyKey:string;mode:"live"|"replay"};
export type EmailAdapter=(input:EmailInput)=>Promise<{providerId:string;mode:"live"|"replay"}>;
export class EmailRejected extends Error {constructor(public retryable:boolean){super("Email provider rejected the request");}}
export const emailAdapter:EmailAdapter=async input=>{
 allowedRecipient(input.recipient);emailPrerequisites();
 if(input.mode!=="live")return {providerId:"replay-"+input.submissionId,mode:"replay"};
 if(process.env.MODE!=="live")throw new Error("Live email requires live mode");
 // No CC/BCC, arbitrary URLs, supplied subject/body or model-directed recipients.
 const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+process.env.EMAIL_API_KEY,"Content-Type":"application/json","Idempotency-Key":input.idempotencyKey},
 body:JSON.stringify({from:process.env.EMAIL_FROM,to:[input.recipient],subject:`CreditOS TEST | ${input.applicationId} | CAM v${input.revision}`,
 text:`SYNTHETIC DEMO / DSA draft for independent lender review. Approved CAM revision ${input.revision}. Attachment SHA256: ${input.sha256}. This is not a sanction or a real lender submission.`,
 attachments:[{filename:`CAM-v${input.revision}.pdf`,content:input.pdf.toString("base64")}],tags:[{name:"submission_id",value:input.submissionId}]})});
 if(!response.ok) {
  // Explicit validation/auth/rate-limit rejection is distinguishable from uncertain transport/server errors.
  if([400,401,403,404,413,422,429].includes(response.status))throw new EmailRejected(response.status===429);
  throw new Error("Email acceptance uncertain");
 }
 const data=z.object({id:z.string().min(1)}).parse(await response.json());
 return {providerId:data.id,mode:"live"};
};
export async function retrieveSentEmail(providerId:string) {
 emailPrerequisites();if(process.env.MODE!=="live")throw new Error("Reconciliation requires live mode");
 const id=z.uuid().parse(providerId);
 const response=await fetch("https://api.resend.com/emails/"+id,{headers:{Authorization:"Bearer "+process.env.EMAIL_API_KEY},signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error("Provider reconciliation unavailable");
 return z.object({id:z.string(),to:z.array(z.string()),from:z.string(),subject:z.string(),text:z.string().nullable(),created_at:z.string(),cc:z.array(z.string()),bcc:z.array(z.string()),tags:z.array(z.object({name:z.string(),value:z.string()}))}).parse(await response.json());
}
