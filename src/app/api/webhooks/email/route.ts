import { ingestEmailWebhook } from "../../../../domain/submissions/webhooks";
export async function POST(request:Request) {
 const requestId=crypto.randomUUID();
 try {
  const raw=await request.text();if(raw.length>262144)return new Response("Payload too large",{status:413});
  const data=await ingestEmailWebhook(raw,request.headers);return Response.json({data,requestId});
 }catch{return Response.json({error:{code:"INVALID_WEBHOOK",message:"Invalid or unavailable signed email event."},requestId},{status:400});}
}
