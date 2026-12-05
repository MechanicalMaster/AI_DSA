import { test,expect } from "@playwright/test";
import { randomUUID,createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { database } from "../../src/server/db";
import { readyCreditCase,replayNarrative } from "../helpers/credit-case";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { approveCredit,requestCam,shareConsent,approveCam } from "../../src/domain/cam/service";
import { claimCamJob,processCamJob } from "../../src/domain/cam/jobs";
import { requestSubmission,recordReceipt } from "../../src/domain/submissions/service";
import { claimSubmissionJob,processSubmissionJob } from "../../src/domain/submissions/jobs";
import { uploadPdf } from "../../src/domain/documents/upload";
import { EmailRejected } from "../../src/adapters/email";
import { ingestEmailWebhook } from "../../src/domain/submissions/webhooks";
test.afterAll(async()=>{await database().$disconnect();});
test("A14/A16/A17 approved attachment, duplicate suppression, uncertain delivery and stale dispatch",async({page})=>{
 test.setTimeout(120000);const c=await readyCreditCase(page),queue=await jobConnection();
 try {
  const evaluation=(await queue.query("SELECT id FROM evaluations WHERE analysis_id=$1",[(await c.state()).current_analysis_id])).rows[0];
  const credit=await approveCredit(c.analyst.id,c.id,{analysisId:(await c.state()).current_analysis_id,evaluationId:evaluation.id,expectedVersion:(await c.state()).version,requestId:randomUUID(),repaymentReview:"Synthetic timing and recovery source reviewed alongside costs; independent lender verification is still required."});
  await requestCam(c.analyst.id,c.id,{expectedVersion:(await c.state()).version,requestId:randomUUID(),creditApprovalId:credit.approvalId});
  await processCamJob(await claimCamJob(queue),async()=>({raw:replayNarrative(),providerId:null}));
  const cam=(await queue.query("SELECT * FROM cams WHERE application_id=$1",[c.id])).rows[0];
  const command=()=>({recipient:"lender@example.test",consentId:randomUUID(),sha256:cam.sha256,expectedVersion:0,requestId:randomUUID()});
  await expect(requestSubmission(c.analyst.id,cam.id,{...command(),expectedVersion:(await c.state()).version})).rejects.toMatchObject({status:409});
  const consent=await shareConsent(c.analyst.id,c.id,{value:true,note:"Explicit synthetic sharing consent reviewed with the consenting test mailbox owner.",expectedVersion:(await c.state()).version,requestId:randomUUID()}) as {consentId:string};
  await approveCam(c.analyst.id,cam.id,{expectedVersion:(await c.state()).version,requestId:randomUUID(),sha256:cam.sha256,consentId:consent.consentId});
  const input={...command(),consentId:consent.consentId,expectedVersion:(await c.state()).version};
  await expect(requestSubmission(c.admin.id,cam.id,input)).rejects.toMatchObject({status:404});
  await expect(requestSubmission(c.analyst.id,cam.id,{...input,recipient:"attacker@example.test"})).rejects.toMatchObject({status:422});
  await page.goto("/applications/"+c.id+"/cam");await page.getByLabel("Allowlisted test recipient").fill(input.recipient);
  await page.getByRole("button",{name:"Replay approved CAM submission",exact:true}).click();
  await expect.poll(async()=>Number((await queue.query("SELECT count(*) FROM submissions WHERE application_id=$1",[c.id])).rows[0].count)).toBe(1);
  const submitted=await requestSubmission(c.analyst.id,cam.id,input);
  const duplicate=await requestSubmission(c.analyst.id,cam.id,{...input,requestId:randomUUID()});expect(duplicate.submissionId).toBe(submitted.submissionId);
  let calls=0;
  const job=await claimSubmissionJob(queue);
  await processSubmissionJob(job,async()=>{calls++;throw new EmailRejected(false);});
  expect((await queue.query("SELECT status FROM submissions WHERE id=$1",[submitted.submissionId])).rows[0].status).toBe("FAILED");
  await requestSubmission(c.analyst.id,cam.id,{...input,requestId:randomUUID(),retry:true});
  const retry=await claimSubmissionJob(queue);
  await processSubmissionJob(retry,async data=>{calls++;expect(data.sha256).toBe(cam.sha256);expect(data.recipient).toBe("lender@example.test");
   // The dispatch boundary rejects material input writes until provider acceptance is known.
   await expect(shareConsent(c.analyst.id,c.id,{value:false,note:"Synthetic test attempts revocation during the dispatch boundary.",expectedVersion:(await c.state()).version,requestId:randomUUID()})).rejects.toThrow("Email acceptance pending");
   throw new Error("Provider accepted, response lost");});
  await processSubmissionJob(retry,async()=>{calls++;return {providerId:"must-not-send",mode:"replay"};});
  expect(calls).toBe(2);
  expect((await queue.query("SELECT status FROM submissions WHERE id=$1",[submitted.submissionId])).rows[0].status).toBe("UNKNOWN_DELIVERY");
  expect(await claimSubmissionJob(queue)).toBeUndefined();
  await expect(requestSubmission(c.analyst.id,cam.id,{...input,retry:true,requestId:randomUUID()})).rejects.toMatchObject({status:409});
  await expect(recordReceipt(c.analyst.id,submitted.submissionId,{sha256:cam.sha256,note:"Replay is not a real mailbox receipt.",expectedVersion:(await c.state()).version,requestId:randomUUID()})).rejects.toMatchObject({status:422});
  await page.goto("/applications/"+c.id+"/cam");await expect(page.getByRole("alert").filter({hasText:"Do not resend"})).toContainText("Do not resend");
  await page.screenshot({path:"/tmp/creditos-t10-submission.png",fullPage:true});

  // Revise and approve a separate case to verify normal replay acceptance and stale-before-dispatch fencing.
  await page.goto("/");await page.getByRole("button",{name:"Sign out"}).click();
  const next=await readyCreditCase(page);
  const state=await next.state(),policy=(await queue.query("SELECT id FROM evaluations WHERE analysis_id=$1",[state.current_analysis_id])).rows[0];
  const approved=await approveCredit(next.analyst.id,next.id,{analysisId:state.current_analysis_id,evaluationId:policy.id,expectedVersion:state.version,requestId:randomUUID(),repaymentReview:"Synthetic repayment timing and recovery source reviewed; independent decision required."});
  await requestCam(next.analyst.id,next.id,{expectedVersion:(await next.state()).version,requestId:randomUUID(),creditApprovalId:approved.approvalId});
  await processCamJob(await claimCamJob(queue),async()=>({raw:replayNarrative(),providerId:null}));
  const current=(await queue.query("SELECT * FROM cams WHERE application_id=$1",[next.id])).rows[0];
  const shared=await shareConsent(next.analyst.id,next.id,{value:true,note:"Synthetic participant explicitly authorized sharing this CAM with the approved test mailbox.",expectedVersion:(await next.state()).version,requestId:randomUUID()}) as {consentId:string};
  await approveCam(next.analyst.id,current.id,{expectedVersion:(await next.state()).version,requestId:randomUUID(),sha256:current.sha256,consentId:shared.consentId});
  const send={recipient:input.recipient,consentId:shared.consentId,sha256:current.sha256,expectedVersion:(await next.state()).version,requestId:randomUUID()};
  const queued=await requestSubmission(next.analyst.id,current.id,send);
  const original=await readFile("fixtures/shree-electricals/financials.pdf");
  await uploadPdf(next.admin.id,next.id,new File([original,"\n"],"amended.pdf",{type:"application/pdf"}),randomUUID());
  await expect(requestSubmission(next.analyst.id,current.id,{...send,requestId:randomUUID()})).rejects.toMatchObject({status:409});
  let staleCalls=0;await processSubmissionJob(await claimSubmissionJob(queue),async()=>{staleCalls++;return {providerId:"blocked",mode:"replay"};});
  expect(staleCalls).toBe(0);
  expect((await queue.query("SELECT status FROM submissions WHERE id=$1",[queued.submissionId])).rows[0].status).toBe("CANCELLED");
 }finally{
  for(let job=await claimDocumentJob(queue);job;job=await claimDocumentJob(queue))await processDocumentJob(job,async()=>{});
  for(let job=await claimExtractionJob(queue);job;job=await claimExtractionJob(queue))await processExtractionJob(job,async()=>({raw:null,providerId:null}));
  await queue.end();
 }
});
test("signed email events deduplicate, retain ordering and reject tampered payloads",async()=>{
 const original={MODE:process.env.MODE,LLM_API_KEY:process.env.LLM_API_KEY,LLM_MODEL:process.env.LLM_MODEL,EMAIL_WEBHOOK_SECRET:process.env.EMAIL_WEBHOOK_SECRET};
 const secret="whsec_"+Buffer.alloc(32,7).toString("base64"),id="msg-"+randomUUID(),timestamp=String(Math.floor(Date.now()/1000));
 const raw=JSON.stringify({type:"email.delivered",created_at:new Date().toISOString(),data:{email_id:"provider-"+randomUUID()}});
 const signature=createHmac("sha256",Buffer.alloc(32,7)).update(id+"."+timestamp+"."+raw).digest("base64");
 const headers=new Headers({"svix-id":id,"svix-timestamp":timestamp,"svix-signature":"v1,"+signature});
 try {
  Object.assign(process.env,{MODE:"live",LLM_API_KEY:"isolated-test",LLM_MODEL:"isolated-test",EMAIL_WEBHOOK_SECRET:secret});
  await ingestEmailWebhook(raw,headers);await ingestEmailWebhook(raw,headers);
  await expect(ingestEmailWebhook(raw+" ",headers)).rejects.toThrow("signature");
  const queue=await jobConnection();try{expect((await queue.query("SELECT count(*) FROM email_events WHERE id=$1",[id])).rows[0].count).toBe("1");}finally{await queue.end();}
 }finally{for(const [key,value] of Object.entries(original))if(value===undefined)delete process.env[key];else process.env[key]=value;}
});
test("replay acceptance preserves CAM_APPROVED and never claims mailbox receipt",async({page})=>{
 test.setTimeout(90000);const c=await readyCreditCase(page),queue=await jobConnection();
 try {
  const state=await c.state(),evaluation=(await queue.query("SELECT id FROM evaluations WHERE analysis_id=$1",[state.current_analysis_id])).rows[0];
  const approval=await approveCredit(c.analyst.id,c.id,{analysisId:state.current_analysis_id,evaluationId:evaluation.id,expectedVersion:state.version,requestId:randomUUID(),repaymentReview:"Reviewed synthetic timing and repayment source alongside indicative costs."});
  await requestCam(c.analyst.id,c.id,{expectedVersion:(await c.state()).version,requestId:randomUUID(),creditApprovalId:approval.approvalId});
  await processCamJob(await claimCamJob(queue),async()=>({raw:replayNarrative(),providerId:null}));
  const cam=(await queue.query("SELECT * FROM cams WHERE application_id=$1",[c.id])).rows[0];
  const consent=await shareConsent(c.analyst.id,c.id,{expectedVersion:(await c.state()).version,requestId:randomUUID(),value:true,note:"Synthetic test participant explicitly permits sharing with the approved mailbox."}) as {consentId:string};
  await approveCam(c.analyst.id,cam.id,{expectedVersion:(await c.state()).version,requestId:randomUUID(),sha256:cam.sha256,consentId:consent.consentId});
  const input={recipient:"lender@example.test",consentId:consent.consentId,sha256:cam.sha256,expectedVersion:(await c.state()).version,requestId:randomUUID()};
  const result=await requestSubmission(c.analyst.id,cam.id,input),job=await claimSubmissionJob(queue);
  await processSubmissionJob(job);await processSubmissionJob(job);
  const saved=(await queue.query("SELECT * FROM submissions WHERE id=$1",[result.submissionId])).rows[0];
  expect(saved.status).toBe("REPLAY_ACCEPTED");expect(saved.provider_message_id).toBe("replay-"+saved.id);expect(saved.sent_at).not.toBeNull();
  expect((await c.state()).state).toBe("CAM_APPROVED");
  await page.goto("/applications/"+c.id+"/cam");await expect(page.getByText("Status: REPLAY_ACCEPTED",{exact:false})).toBeVisible();
  await expect(page.getByText("Mailbox receipt: Not verified",{exact:false})).toBeVisible();
  expect((await requestSubmission(c.analyst.id,cam.id,{...input,requestId:randomUUID()})).submissionId).toBe(saved.id);
  expect((await queue.query("SELECT count(*) FROM workflow_events WHERE application_id=$1 AND type='submission.replayed'",[c.id])).rows[0].count).toBe("1");
 }finally{await queue.end();}
});
test("injected live-provider acknowledgement pins SUBMITTED, verifies receipt hash and preserves sent snapshot",async({page})=>{
 test.setTimeout(90000);
 const original={MODE:process.env.MODE,LLM_API_KEY:process.env.LLM_API_KEY,LLM_MODEL:process.env.LLM_MODEL,EMAIL_API_KEY:process.env.EMAIL_API_KEY,EMAIL_WEBHOOK_SECRET:process.env.EMAIL_WEBHOOK_SECRET,EMAIL_FROM:process.env.EMAIL_FROM};
 // Isolated DB branch test only: all model/scanner/email providers are injected, with zero external sends.
 Object.assign(process.env,{MODE:"live",LLM_API_KEY:"injected-test",LLM_MODEL:"injected-test",EMAIL_API_KEY:"injected-test",EMAIL_WEBHOOK_SECRET:"whsec_injected",EMAIL_FROM:"sender@example.test"});
 let queue:Awaited<ReturnType<typeof jobConnection>>|undefined;
 try {
  const c=await readyCreditCase(page);queue=await jobConnection();
  const state=await c.state(),evaluation=(await queue.query("SELECT id FROM evaluations WHERE analysis_id=$1",[state.current_analysis_id])).rows[0];
  const approval=await approveCredit(c.analyst.id,c.id,{analysisId:state.current_analysis_id,evaluationId:evaluation.id,expectedVersion:state.version,requestId:randomUUID(),repaymentReview:"Synthetic source and repayment timing review; injected providers are test evidence only."});
  await requestCam(c.analyst.id,c.id,{expectedVersion:(await c.state()).version,requestId:randomUUID(),creditApprovalId:approval.approvalId});
  await processCamJob(await claimCamJob(queue),async()=>({raw:replayNarrative(),providerId:"injected-model"}));
  const cam=(await queue.query("SELECT * FROM cams WHERE application_id=$1",[c.id])).rows[0];
  const consent=await shareConsent(c.analyst.id,c.id,{expectedVersion:(await c.state()).version,requestId:randomUUID(),value:true,note:"Synthetic consent for isolated branch testing; no actual email will be sent."}) as {consentId:string};
  await approveCam(c.analyst.id,cam.id,{expectedVersion:(await c.state()).version,requestId:randomUUID(),sha256:cam.sha256,consentId:consent.consentId});
  const input={recipient:"lender@example.test",consentId:consent.consentId,sha256:cam.sha256,expectedVersion:(await c.state()).version,requestId:randomUUID()};
  const result=await requestSubmission(c.analyst.id,cam.id,input),job=await claimSubmissionJob(queue);let calls=0;
  await processSubmissionJob(job,async data=>{calls++;expect(data.sha256).toBe(cam.sha256);return {providerId:"injected-"+randomUUID(),mode:"live"};});
  await processSubmissionJob(job,async()=>{calls++;throw new Error("duplicate must not dispatch");});expect(calls).toBe(1);
  const sent=await c.state();expect(sent.state).toBe("SUBMITTED");expect(sent.current_cam_id).toBe(cam.id);
  const receipt={sha256:cam.sha256,note:"Injected mailbox confirmation tests the control flow; it is not actual mailbox evidence.",expectedVersion:sent.version,requestId:randomUUID()};
  await expect(recordReceipt(c.analyst.id,result.submissionId,{...receipt,sha256:"a".repeat(64)})).rejects.toMatchObject({status:409});
  await recordReceipt(c.analyst.id,result.submissionId,receipt);await recordReceipt(c.analyst.id,result.submissionId,receipt);
  expect((await queue.query("SELECT count(*) FROM mailbox_receipts WHERE submission_id=$1",[result.submissionId])).rows[0].count).toBe("1");
  const originalPdf=await readFile("fixtures/shree-electricals/financials.pdf");
  await uploadPdf(c.admin.id,c.id,new File([originalPdf,"\n"],"post-submission.pdf",{type:"application/pdf"}),randomUUID());
  const amended=await c.state();expect(amended.state).toBe("SUBMITTED");expect(amended.current_analysis_id).toBe(sent.current_analysis_id);expect(amended.current_cam_id).toBe(cam.id);
  expect((await queue.query("SELECT count(*) FROM manual_tasks WHERE application_id=$1 AND kind='AMENDMENT_AFTER_SUBMISSION'",[c.id])).rows[0].count).toBe("1");
 }finally{
  if(queue){for(let job=await claimDocumentJob(queue);job;job=await claimDocumentJob(queue))await processDocumentJob(job,async()=>{});for(let job=await claimExtractionJob(queue);job;job=await claimExtractionJob(queue))await processExtractionJob(job,async()=>({raw:null,providerId:null}));await queue.end();}
  for(const [key,value] of Object.entries(original))if(value===undefined)delete process.env[key];else process.env[key]=value;
 }
});
