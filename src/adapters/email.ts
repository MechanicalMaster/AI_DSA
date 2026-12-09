import { z } from "zod";
export const recipientSchema=z.email().max(254).refine(v=>v===v.trim()&&!/[\r\n,;<>]/.test(v));
export class EmailConfigurationError extends Error {}
export function allowedRecipient(raw:string) {
 if(!recipientSchema.safeParse(raw).success)throw new Error("Enter one valid recipient email address.");
 return raw.toLowerCase();
}
export function emailSetupMessage(error:unknown) {
 return error instanceof EmailConfigurationError ? error.message : "Enter one valid recipient email address.";
}
export function emailPrerequisites(env:Record<string,string|undefined>=process.env) {
 if(env.MODE!=="live")return;
 const missing=[!env.EMAIL_API_KEY?.trim()?"EMAIL_API_KEY":null,!env.EMAIL_WEBHOOK_SECRET?.trim()?"EMAIL_WEBHOOK_SECRET":null,!env.EMAIL_FROM?.trim()?"EMAIL_FROM":null].filter(Boolean);
 if(missing.length)throw new EmailConfigurationError("Configure "+missing.join(", ")+" in .env, then restart the app and worker.");
 if(!recipientSchema.safeParse(env.EMAIL_FROM).success)throw new EmailConfigurationError("EMAIL_FROM must be one verified sender mailbox, without a display name.");
}
export type EmailInput={lender?: "Fictional Bank A"|"Fictional NBFC B";submissionId:string;applicationId:string;revision:number;recipient:string;sha256:string;pdf:Buffer;idempotencyKey:string;mode:"live"|"replay"};
export type EmailAdapter=(input:EmailInput)=>Promise<{providerId:string;mode:"live"|"replay"}>;
export class EmailRejected extends Error {constructor(public retryable:boolean){super("Email provider rejected the request");}}
export const emailAdapter:EmailAdapter=async input=>{
 allowedRecipient(input.recipient);emailPrerequisites();
 if(input.mode!=="live")return {providerId:"replay-"+input.submissionId,mode:"replay"};
 if(process.env.MODE!=="live")throw new Error("Live email requires live mode");
 // No CC/BCC, arbitrary URLs, supplied subject/body or model-directed recipients.
 const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+process.env.EMAIL_API_KEY,"Content-Type":"application/json","Idempotency-Key":input.idempotencyKey},
 body:JSON.stringify({from:process.env.EMAIL_FROM,to:[input.recipient],subject:`CreditOS TEST | ${input.applicationId} | CAM v${input.revision}${input.lender ? " | "+input.lender : ""}`,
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
