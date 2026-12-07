import { test,expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { borrowerCase } from "../helpers/borrower-case";
import { database } from "../../src/server/db";
import { fields,type Field } from "../../src/domain/onboarding/plan";
import { onboarding,saveAnswer,submitForReview } from "../../src/domain/onboarding/service";
import { transcribeAnswer } from "../../src/domain/onboarding/voice";
import { uploadPdf } from "../../src/domain/documents/upload";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { fixtureOutput } from "../helpers/pdf-output";
import { retryInspection } from "../../src/domain/documents/retry-inspection";
test.afterAll(async()=>{await database().$disconnect();});
const values:Record<Field,string>={constitution:"Proprietorship",vintage_years:"8",category:"Electrical goods dealer",funding_purpose:"Inventory",requested_amount:"3000000",cc_limit:"5000000",cc_outstanding:"4500000",gstin:"27AAAAA0000A1Z5"};
async function answer(token:string,id:string,field:Field,value=values[field]){const d=await onboarding(token,id);return saveAnswer(token,id,{requestId:randomUUID(),expectedVersion:d.version,field,value});}
test("Borrower direct saves and corrections preserve history; handoff requires processed documents and creates one receipt",async({page,context})=>{
 test.setTimeout(90000);const c=await borrowerCase(),db=database(),queue=await jobConnection();
 try{
  const d=await onboarding(c.token,c.id),first={requestId:randomUUID(),expectedVersion:d.version,field:"constitution",value:values.constitution};
  const [one,two]=await Promise.all([saveAnswer(c.token,c.id,first),saveAnswer(c.token,c.id,first)]);expect(one).toEqual(two);
  await expect(saveAnswer(c.token,c.id,{...first,value:"Partnership"})).rejects.toMatchObject({status:409});
  await expect(saveAnswer(c.token,c.id,{...first,requestId:randomUUID(),field:"vintage_years",value:"8"})).rejects.toMatchObject({status:409});
  const foreign=await borrowerCase();await expect(saveAnswer(c.token,foreign.id,first)).rejects.toMatchObject({status:404});
  for(const f of fields.slice(1))await answer(c.token,c.id,f);
  await answer(c.token,c.id,"category","Electrical and electronics wholesale");
  expect((await onboarding(c.token,c.id)).confirmed.category).toBe("Electrical and electronics wholesale");
  expect(await db.borrower_confirmations.count({where:{application_id:c.id,field:"category"}})).toBe(2);
  await expect(answer(c.token,c.id,"cc_limit","100")).rejects.toMatchObject({status:422});
  let current=await onboarding(c.token,c.id);
  await expect(submitForReview(c.token,c.id,{requestId:randomUUID(),expectedVersion:current.version,confirmed:true})).rejects.toMatchObject({status:422});
  for(const file of ["financials.pdf","bank-statement.pdf","gst-summary.pdf"]){
   await uploadPdf(null,c.id,new File([await readFile("fixtures/shree-electricals/"+file)],file,{type:"application/pdf"}),randomUUID(),undefined,c.token);
   const doc=(await queue.query("SELECT id FROM documents WHERE application_id=$1 ORDER BY created_at DESC LIMIT 1",[c.id])).rows[0];
   const job=(await queue.query("UPDATE jobs SET status='RUNNING',lease_token=$2,lease_until=now()+interval '60 seconds',attempt=1 WHERE type='document.inspect' AND payload->>'documentId'=$1 RETURNING *",[doc.id,randomUUID()])).rows[0];
   await processDocumentJob(job,async()=>{});
   const extraction=(await queue.query("UPDATE jobs SET status='RUNNING',lease_token=$2,lease_until=now()+interval '60 seconds',attempt=1 WHERE type='document.extract' AND payload->>'documentId'=$1 RETURNING *",[doc.id,randomUUID()])).rows[0];
   await processExtractionJob(extraction,async()=>({raw:await fixtureOutput("fixtures/shree-electricals/"+file),providerId:null}));
   // Financial document prefill changes its confirmation basis; confirm the current answers.
   if(file==="financials.pdf")for(const f of fields){const data=await onboarding(c.token,c.id);if(data.confirmed[f]===undefined)await answer(c.token,c.id,f);}
  }
  current=await onboarding(c.token,c.id);expect(current.documents.every(d=>d.status==="READY"&&d.extraction_status==="PARSED")).toBe(true);
  await context.addCookies([{name:"borrower",value:c.token,url:"http://127.0.0.1:3319",httpOnly:true,sameSite:"Lax"}]);await page.setViewportSize({width:390,height:844});await page.goto("/borrower");
  await expect(page.getByRole("heading",{name:"Ready for your final review"})).toBeVisible();
  const submit=page.getByRole("button",{name:"Send for analyst review"});await expect(submit).toBeDisabled();
  expect((await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze()).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:"/tmp/creditos-borrower-ready-mobile.png",fullPage:true});
  await page.getByText("Review your saved answers",{exact:true}).click();
  await page.getByRole("button",{name:"Edit Requested amount (INR)",exact:true}).click();
  await expect(page.getByText("Talk through your application",{exact:true})).toBeVisible();
  await page.getByLabel("Requested amount (INR)",{exact:true}).fill("3100000");
  await page.getByRole("button",{name:"Save changes",exact:true}).click();
  await expect.poll(async()=>(await onboarding(c.token,c.id)).confirmed.requested_amount).toBe("3100000.00");
  await expect(submit).toBeDisabled();
  await page.getByLabel("I have reviewed my answers").check();await submit.click();await expect(page.getByRole("heading",{name:"Your application is with the review team"})).toBeVisible();
  const receipt=(await onboarding(c.token,c.id)).receipt;expect(receipt).not.toBeNull();expect((await db.applications.findUniqueOrThrow({where:{id:c.id}})).state).toBe("ASSESSING");
  const event=(await queue.query("SELECT * FROM workflow_events WHERE id=$1",[receipt!.id])).rows[0];
  expect(await submitForReview(c.token,c.id,{requestId:event.idempotency_key.split('/').at(-1),expectedVersion:event.payload.expectedVersion,confirmed:true})).toEqual({receiptId:receipt!.id});
  expect(await db.manual_tasks.count({where:{application_id:c.id,kind:"BORROWER_REVIEW",status:"OPEN"}})).toBe(1);
  await expect(answer(c.token,c.id,"category","changed after handoff")).rejects.toMatchObject({status:422});
  await expect(page.getByRole("button",{name:"Upload PDF",exact:true})).toHaveCount(0);await page.reload();await expect(page.getByText("Reference: "+receipt!.id,{exact:false})).toBeVisible();
  await page.screenshot({path:"/tmp/creditos-borrower-sent-mobile.png",fullPage:true});
 }finally{await queue.end();}
});
test("Borrower voice is consented, case-scoped, rate-limited and never auto-confirms or stores audio/transcript",async({context})=>{
 const c=await borrowerCase(),other=await borrowerCase(),queue=await jobConnection(),d=await onboarding(c.token,c.id),audio=new File(["synthetic test audio"],"answer.webm",{type:"audio/webm"});let calls=0;
 const input={requestId:randomUUID(),expectedVersion:d.version,field:"constitution",language:"en",consent:"borrower-audio-v1"};
 const adapter=async()=>{calls++;return "Proprietorship";};
 try{
  await expect(transcribeAnswer(c.token,other.id,input,audio,adapter)).rejects.toMatchObject({status:404});
  await expect(transcribeAnswer(c.token,c.id,{...input,consent:false},audio,adapter)).rejects.toThrow();expect(calls).toBe(0);
  const result=await transcribeAnswer(c.token,c.id,input,audio,adapter);expect(result).toEqual({transcript:"Proprietorship",value:"Proprietorship",valid:true});expect((await onboarding(c.token,c.id)).confirmedCount).toBe(0);
  expect(await database().borrower_messages.count({where:{application_id:c.id}})).toBe(0);
  await expect(transcribeAnswer(c.token,c.id,input,audio,adapter)).rejects.toMatchObject({status:409});
  await expect(transcribeAnswer(c.token,c.id,{...input,requestId:randomUUID(),expectedVersion:d.version+1},audio,adapter)).rejects.toMatchObject({status:409});
  for(let i=1;i<8;i++)await transcribeAnswer(c.token,c.id,{...input,requestId:randomUUID()},audio,adapter);
  await expect(transcribeAnswer(c.token,c.id,{...input,requestId:randomUUID()},audio,adapter)).rejects.toMatchObject({status:429});expect(calls).toBe(8);
  await context.addCookies([{name:"borrower",value:c.token,url:"http://127.0.0.1:3319",httpOnly:true,sameSite:"Lax"}]);
  const path="/api/borrower/applications/"+c.id+"/voice";
  expect((await context.request.post(path,{headers:{Origin:"https://foreign.example"},data:""})).status()).toBe(403);
  expect((await context.request.post("/api/borrower/applications/"+other.id+"/voice",{headers:{Origin:"http://127.0.0.1:3319"},data:""})).status()).toBe(404);
  // Consent metadata is immutable and contains no transcript or blob column.
  const row=(await queue.query("SELECT * FROM borrower_voice_attempts WHERE id=$1",[input.requestId])).rows[0];expect(Object.keys(row)).not.toContain("transcript");expect(row.consent_version).toBe("borrower-audio-v1");
  await expect(queue.query("DELETE FROM borrower_voice_attempts WHERE id=$1",[input.requestId])).rejects.toThrow("Immutable history");
  const expired=await borrowerCase();await queue.query("UPDATE borrower_sessions SET revoked_at=now() WHERE application_id=$1",[expired.id]);await expect(transcribeAnswer(expired.token,expired.id,input,audio,adapter)).rejects.toMatchObject({status:404});
 }finally{await queue.end();}
});
test("Inspection recovery only retries infrastructure-blocked current files with an audit event",async()=>{
 const c=await borrowerCase(),queue=await jobConnection();
 try{
  const file=new File([await readFile("fixtures/shree-electricals/financials.pdf")],"financials.pdf",{type:"application/pdf"});
  const doc=await uploadPdf(null,c.id,file,randomUUID(),undefined,c.token);
  const document=(await queue.query("SELECT * FROM documents WHERE application_id=$1",[c.id])).rows[0];
  await queue.query("UPDATE documents SET status='MANUAL_REVIEW',issue='Inspection unavailable. Check ClamAV.' WHERE id=$1",[document.id]);
  await queue.query("UPDATE jobs SET status='MANUAL_REVIEW',attempt=3 WHERE type='document.inspect' AND payload->>'documentId'=$1",[document.id]);
  const data=await onboarding(c.token,c.id),input={documentId:document.id,expectedVersion:data.version,requestId:randomUUID()};
  await retryInspection(c.admin.id,c.id,input);await retryInspection(c.admin.id,c.id,input);
  expect((await queue.query("SELECT status FROM documents WHERE id=$1",[document.id])).rows[0].status).toBe("QUARANTINED");
  expect((await queue.query("SELECT attempt FROM jobs WHERE type='document.inspect' AND payload->>'documentId'=$1",[document.id])).rows[0].attempt).toBe(0);
  await expect(retryInspection(c.admin.id,c.id,{...input,requestId:randomUUID()})).rejects.toMatchObject({status:422});
 }finally{await queue.end();}
});

test("Borrower microphone requires consent, proposes a reviewable answer and leaves saving to the borrower",async({page,context})=>{
 const c=await borrowerCase();
 await context.addCookies([{name:"borrower",value:c.token,url:"http://127.0.0.1:3319",httpOnly:true,sameSite:"Lax"}]);
 await page.addInitScript(()=>{
  Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>({getTracks:()=>[{stop(){}}]})});
  class FakeRecorder {
   static isTypeSupported(){return true;}state="inactive";ondataavailable:((e:{data:Blob})=>void)|null=null;onstop:(()=>void)|null=null;onerror:(()=>void)|null=null;
   start(){this.state="recording";}stop(){this.state="inactive";this.ondataavailable?.({data:new Blob(["synthetic audio"],{type:"audio/webm"})});void this.onstop?.();}
  }
  Object.defineProperty(window,"MediaRecorder",{value:FakeRecorder});
 });
 let recordings=0;
 await page.route("**/api/borrower/applications/*/voice",async route=>{
  recordings++;expect(route.request().postDataBuffer()!.toString()).toContain("borrower-audio-v1");
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({data:{transcript:"Proprietorship",value:"Proprietorship",valid:true}})});
 });
 await page.setViewportSize({width:390,height:844});await page.goto("/borrower");
 await page.getByText("Talk through your application",{exact:true}).click();
 const record=page.getByRole("button",{name:"Record answer",exact:true});await expect(record).toBeDisabled();
 await page.getByLabel("I agree to OpenAI processing").check();await record.click();await page.getByRole("button",{name:"Stop and transcribe",exact:false}).click();
 await expect(page.getByRole("status").filter({hasText:"Transcribed. Review"})).toBeVisible();
 expect(recordings).toBe(1);expect((await onboarding(c.token,c.id)).confirmedCount).toBe(0);
 await expect(page.getByLabel("Business constitution")).toHaveValue("Proprietorship");
 await page.getByRole("button",{name:"Save and continue",exact:true}).click();
 await expect(page.getByRole("heading",{name:"How many complete years",exact:false})).toBeVisible();
 expect((await onboarding(c.token,c.id)).confirmed.constitution).toBe("Proprietorship");
});
