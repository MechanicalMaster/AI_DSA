import test from "node:test";
import assert from "node:assert/strict";
import { createHmac,createHash } from "node:crypto";
import { allowedRecipient,emailAdapter,emailPrerequisites,emailSetupMessage,EmailRejected } from "../src/adapters/email";
import { verifyEmailWebhook } from "../src/domain/submissions/webhooks";
test("any single valid recipient is accepted without an allowlist; header injection and multiple recipients are blocked",()=>{
 assert.equal(allowedRecipient("LENDER@example.test"),"lender@example.test");
 assert.equal(allowedRecipient("other@example.test"),"other@example.test");
 for(const value of ["", "invalid", "Name <lender@example.test>","lender@example.test,other@example.test","lender@example.test\n"])assert.throws(()=>allowedRecipient(value));
});
test("live email identifies missing settings without exposing configured secrets or requiring an allowlist",()=>{
 const env={MODE:"live",EMAIL_API_KEY:"private-key",EMAIL_FROM:"sender@example.test"};
 assert.throws(()=>emailPrerequisites(env),error=>emailSetupMessage(error).includes("EMAIL_WEBHOOK_SECRET")&&!emailSetupMessage(error).includes("private-key"));
 assert.doesNotThrow(()=>emailPrerequisites({...env,EMAIL_WEBHOOK_SECRET:"whsec_configured"}));
});
test("Svix manual-verification reference vector, tampering and timestamp replay protection",()=>{
 const body='{"event_type":"ping","data":{"success":true}}',secret="whsec_plJ3nmyCDGBKInavdOK15jsl";
 const headers=new Headers({"svix-id":"msg_loFOjxBNrRLzqYUf","svix-timestamp":"1731705121","svix-signature":"v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0="});
 assert.equal(verifyEmailWebhook(body,headers,secret,1731705121000),"msg_loFOjxBNrRLzqYUf");
 assert.throws(()=>verifyEmailWebhook(body+" ",headers,secret,1731705121000));
 assert.throws(()=>verifyEmailWebhook(body,headers,secret,1731705481000));
});
test("live adapter sends only approved bytes and stable provider idempotency key; replay makes no request",async()=>{
 const original={...process.env},fetchBefore=globalThis.fetch;let count=0;
 try {
  Object.assign(process.env,{MODE:"live",EMAIL_API_KEY:"test-key",EMAIL_FROM:"sender@example.test",EMAIL_WEBHOOK_SECRET:"whsec_test"});
  const pdf=Buffer.from("%PDF-test"),input={submissionId:"submission",applicationId:"case",revision:2,recipient:"lender@example.test",sha256:createHash("sha256").update(pdf).digest("hex"),pdf,idempotencyKey:"stable",mode:"live" as const};
  globalThis.fetch=async(url,options)=>{count++;assert.equal(url,"https://api.resend.com/emails");assert.equal((options!.headers as Record<string,string>)["Idempotency-Key"],"stable");
   const body=JSON.parse(String(options!.body));assert.deepEqual(body.to,[input.recipient]);assert.equal(body.subject,"CreditOS TEST | case | CAM v2");assert.equal(body.cc,undefined);assert.equal(body.bcc,undefined);
   assert.equal(Buffer.from(body.attachments[0].content,"base64").toString(),pdf.toString());return Response.json({id:"provider-test"});};
  assert.equal((await emailAdapter(input)).providerId,"provider-test");
  process.env.MODE="replay";assert.equal((await emailAdapter({...input,mode:"replay"})).mode,"replay");assert.equal(count,1);
  process.env.MODE="live";globalThis.fetch=async()=>new Response("",{status:429});await assert.rejects(()=>emailAdapter(input),EmailRejected);
  globalThis.fetch=async()=>{throw new Error("transport timeout after acceptance");};await assert.rejects(()=>emailAdapter(input),/transport timeout/);
 }finally{globalThis.fetch=fetchBefore;for(const key of Object.keys(process.env))if(!(key in original))delete process.env[key];Object.assign(process.env,original);}
});
