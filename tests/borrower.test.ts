import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { opaqueToken,otpCode,authHash,equalHash,sealMail,openMail,validToken } from "../src/domain/borrower/crypto";
import { authEmailAdapter } from "../src/adapters/auth-email";
import { borrowerClientKey,borrowerCookie } from "../src/server/borrower-request";
test("borrower secrets are opaque, purpose-bound and authenticated at rest",()=>{
 const token=opaqueToken();assert(validToken(token));assert.notEqual(token,opaqueToken());assert.match(otpCode(),/^\d{6}$/);
 const hash=authHash("invite",token);assert.notEqual(hash,token);assert(equalHash(hash,authHash("invite",token)));assert(!equalHash(hash,authHash("session",token)));
 assert.notEqual(authHash("otp/first","012345"),authHash("otp/second","012345"));
 const body={kind:"OTP",code:"012345"},sealed=sealMail("first",body);assert(!sealed.includes(body.code));assert.deepEqual(openMail("first",sealed),body);
 assert.throws(()=>openMail("second",sealed));assert.throws(()=>openMail("first",sealed.slice(0,-3)+"xxx"));
});
test("forwarded IP headers are ignored unless a trusted proxy is explicitly configured",()=>{
 const before=process.env.TRUST_PROXY;
 try{process.env.TRUST_PROXY="0";const first=new Request("http://localhost",{headers:{"x-forwarded-for":"192.0.2.1"}}),second=new Request("http://localhost",{headers:{"x-forwarded-for":"192.0.2.2"}});
  assert.equal(borrowerClientKey(first),borrowerClientKey(second));process.env.TRUST_PROXY="1";assert.notEqual(borrowerClientKey(first),borrowerClientKey(second));assert(!borrowerClientKey(first).includes("192.0.2"));
  assert(borrowerCookie().httpOnly);assert.equal(borrowerCookie().maxAge,86400);
 }finally{if(before===undefined)delete process.env.TRUST_PROXY;else process.env.TRUST_PROXY=before;}
});
test("auth mail replay makes no network call; live mail has a fixed single recipient, no attachment and stable key",async()=>{
 const before={...process.env},fetchBefore=globalThis.fetch;let calls=0;
 try{
  Object.assign(process.env,{MODE:"replay"});globalThis.fetch=async()=>{throw new Error("Replay must not send");};
  const invite={id:"test-id",recipient:"borrower@example.test",mode:"replay" as const,body:{kind:"INVITATION" as const,token:opaqueToken()}};
  assert.equal((await authEmailAdapter(invite)).mode,"replay");
  Object.assign(process.env,{MODE:"live",LLM_API_KEY:"injected",LLM_MODEL:"injected",EMAIL_API_KEY:"injected",EMAIL_WEBHOOK_SECRET:"whsec_test",EMAIL_FROM:"sender@example.test",APP_BASE_URL:"https://creditos.example.test"});
  globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,"https://api.resend.com/emails");const body=JSON.parse(String(options!.body));assert.deepEqual(body.to,[invite.recipient]);assert.equal(body.cc,undefined);assert.equal(body.bcc,undefined);assert.equal(body.attachments,undefined);assert.equal((options!.headers as Record<string,string>)["Idempotency-Key"],"auth-mail/test-id");assert(body.text.includes(invite.body.token));assert(body.html.includes('/invitations/'+invite.body.token));return Response.json({id:"provider-test"});};
  assert.equal((await authEmailAdapter({...invite,mode:"live"})).providerId,"provider-test");assert.equal(calls,1);
  process.env.APP_BASE_URL="http://creditos.example.test";await assert.rejects(()=>authEmailAdapter({...invite,mode:"live"}),/HTTPS/);assert.equal(calls,1);
 }finally{globalThis.fetch=fetchBefore;for(const key of Object.keys(process.env))if(!(key in before))delete process.env[key];Object.assign(process.env,before);}
});
