import { createHash,createHmac,timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { transaction } from "../cam/service";
export function verifyEmailWebhook(raw:string,headers:Headers,secret:string,now=Date.now()) {
 const id=headers.get("svix-id"),timestamp=headers.get("svix-timestamp"),signatures=headers.get("svix-signature");
 if(!id||!timestamp||!signatures||!/^\d+$/.test(timestamp)||Math.abs(now/1000-Number(timestamp))>300||!secret.startsWith("whsec_"))throw new Error("Invalid webhook signature");
 const key=Buffer.from(secret.slice(6),"base64");if(key.length<16)throw new Error("Invalid webhook secret");
 const expected=createHmac("sha256",key).update(id+"."+timestamp+"."+raw).digest();
 const valid=signatures.split(" ").some(s=>{const [version,value]=s.split(",");if(version!=="v1"||!value)return false;const got=Buffer.from(value,"base64");return got.length===expected.length&&timingSafeEqual(got,expected);});
 if(!valid)throw new Error("Invalid webhook signature");
 return id;
}
export async function ingestEmailWebhook(raw:string,headers:Headers) {
 if(process.env.MODE!=="live"||!process.env.EMAIL_WEBHOOK_SECRET)throw new Error("Live webhook unavailable");
 const id=verifyEmailWebhook(raw,headers,process.env.EMAIL_WEBHOOK_SECRET);
 const input=z.object({type:z.enum(["email.sent","email.delivered","email.delivery_delayed","email.bounced","email.complained","email.failed"]),created_at:z.iso.datetime({offset:true}),data:z.object({email_id:z.string().min(1)}).passthrough()}).passthrough().parse(JSON.parse(raw));
 return transaction(async db=>{
  const hash=createHash("sha256").update(raw).digest("hex");
  const prior=(await db.query("SELECT payload_hash FROM email_events WHERE id=$1",[id])).rows[0];
  if(prior&&prior.payload_hash!==hash)throw new Error("Webhook id conflict");
  await db.query("INSERT INTO email_events(id,provider_message_id,type,occurred_at,payload_hash,mode) VALUES($1,$2,$3,$4,$5,'live') ON CONFLICT DO NOTHING",[id,input.data.email_id,input.type,input.created_at,hash]);
  // Append-only delivery facts cannot regress a later delivered/bounced state.
  return {received:true};
 });
}
