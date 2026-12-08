import { confirmProfileGstin } from "../../src/domain/applications/gst-identity";
import { test,expect } from "@playwright/test";
import { randomUUID,createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { database } from "../../src/server/db";
import { createCase } from "../../src/domain/applications/cases";
import { uploadPdf } from "../../src/domain/documents/upload";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { claimFinancialJob,processFinancialJob,currentFinancials,requestAnalysis } from "../../src/domain/financials/snapshots";
import { resolveQuery,requireCurrentApproval } from "../../src/domain/credit/review";
import { fixtureOutput } from "../helpers/pdf-output";

test.afterAll(async()=>{await database().$disconnect();});
test("A11/A12 discrepancy requires evidence resolution and preserves raw amounts",async({page})=>{
  test.setTimeout(60000);
  const db=database(),queue=await jobConnection();
  const admin=await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}});
  const analyst=await db.user.findUniqueOrThrow({where:{authSubject:"demo-analyst"}});
  const app=await createCase(admin.id,{requestId:randomUUID(),name:"Shree Electricals"});
 await confirmProfileGstin(admin.id,app,{expectedVersion:1,requestId:randomUUID(),gstin:"27ZZZPS0001D1Z5",source:"Synthetic borrower registration confirmed independently for test."});
  await db.applications.update({where:{id:app},data:{analyst_id:analyst.id}});
  const drain=async()=>{for(let job=await claimFinancialJob(queue);job;job=await claimFinancialJob(queue))await processFinancialJob(job);};
  const upload=async(name:string)=>{
    const bytes=await readFile("fixtures/shree-electricals/"+name);
    const result=await uploadPdf(admin.id,app,new File([bytes],name,{type:"application/pdf"}),randomUUID());
    await processDocumentJob(await claimDocumentJob(queue),async()=>{});
    const raw=await fixtureOutput("fixtures/shree-electricals/"+name);
    await processExtractionJob(await claimExtractionJob(queue),async()=>({raw,providerId:null}));
    await drain();return result.id;
  };
  try {
    await upload("financials.pdf");await upload("gst-summary.pdf");
    let state=await db.applications.findUniqueOrThrow({where:{id:app}});
    expect(state.state).toBe("CREDIT_REVIEW");
    const finding=(await queue.query("SELECT f.*,q.id AS query_id FROM credit_findings f JOIN credit_queries q ON q.finding_id=f.id WHERE f.application_id=$1",[app])).rows[0];
    const raw=(await queue.query("SELECT result_json FROM credit_assessments WHERE analysis_id=$1",[state.current_analysis_id])).rows[0].result_json;
    expect(raw.amount).toBe("5000000.00");expect(raw.fraction).toBe("0.08064516");
    expect(finding.status).toBe("OPEN");expect(finding.severity).toBe("HIGH");
    await page.goto("/");await page.getByLabel("Account").selectOption("demo-analyst");
    await page.getByLabel("Password").fill(process.env.ANALYST_PASSWORD!);
    await page.getByRole("button",{name:"Sign in"}).click();
    await expect(page.getByText("Signed in as Analyst.")).toBeVisible();
    const response=await page.evaluate(async({app,analysisId,version})=>{
      const response=await fetch("/api/applications/"+app+"/credit-approve",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({analysisId,evaluationId:crypto.randomUUID(),expectedVersion:version,requestId:crypto.randomUUID(),repaymentReview:"Synthetic repayment review for prerequisite blocking."})});
      return {status:response.status,body:await response.text()};
    },{app,analysisId:state.current_analysis_id!,version:state.version});
    expect(response.status).toBe(422);expect(response.body).toContain("material credit queries");
    await expect(resolveQuery(analyst.id,finding.query_id,{reason:"",evidenceId:randomUUID(),expectedVersion:state.version})).rejects.toThrow();
    await upload("reconciliation.pdf");
    const evidence=(await queue.query("SELECT evidence_id FROM facts WHERE application_id=$1 AND key='reconciliation_adjustment' AND origin='EXTRACTED'",[app])).rows[0].evidence_id;
    state=await db.applications.findUniqueOrThrow({where:{id:app}});
    await expect(resolveQuery(admin.id,finding.query_id,{reason:"Synthetic basis difference reviewed.",evidenceId:evidence,expectedVersion:state.version})).rejects.toMatchObject({status:404});
    await expect(resolveQuery(analyst.id,finding.query_id,{reason:"Synthetic basis difference reviewed.",evidenceId:randomUUID(),expectedVersion:state.version})).rejects.toMatchObject({status:422});
    await page.goto("/applications/"+app+"/credit");
    await page.getByLabel("Resolution explanation").fill("Synthetic timing/basis difference is supported by the accountant reconciliation and accepted for this demo.");
    await page.getByLabel("Reconciliation evidence").selectOption(evidence);
    await page.getByRole("button",{name:"Resolve internal query",exact:true}).click();
    await expect(page.getByRole("status").filter({hasText:"Resolution recorded"})).toContainText("Resolution recorded");
    await drain();await page.getByRole("link",{name:"Refresh credit review",exact:true}).click();
    expect((await queue.query("SELECT status FROM credit_findings WHERE id=$1",[finding.id])).rows[0].status).toBe("RESOLVED");
    const resolution=(await queue.query("SELECT * FROM query_resolutions WHERE application_id=$1",[app])).rows[0];
    expect(resolution.residual_inr).toBe("0.00");
    expect((await currentFinancials(app)).snapshot).not.toBeNull();
    const current=await db.applications.findUniqueOrThrow({where:{id:app}});
    expect((await queue.query("SELECT result_json FROM credit_assessments WHERE analysis_id=$1",[current.current_analysis_id])).rows[0].result_json.amount).toBe("5000000.00");
    expect((await queue.query("SELECT count(*)::int AS n FROM jobs j JOIN workflow_events e ON e.id=j.event_id WHERE e.application_id=$1 AND (j.type LIKE '%email%' OR j.type LIKE '%voice%')",[app])).rows[0].n).toBe(0);
    await page.screenshot({path:"/tmp/creditos-t07-review.png",fullPage:true});

    // Approval grants are fixture setup for the T07 invalidation contract. T09 owns granting.
    const version=current.material_version,creditHash=(await currentFinancials(app)).hash,camHash=createHash("sha256").update("synthetic-cam").digest("hex");
    for(const [kind,hash] of [["CREDIT",creditHash],["CAM",camHash]])
      await queue.query("INSERT INTO approvals(id,application_id,kind,snapshot_hash,input_version,actor_id) VALUES($1,$2,$3,$4,$5,$6)",[randomUUID(),app,kind,hash,version,analyst.id]);
    await queue.query("UPDATE applications SET state='CAM_APPROVED' WHERE id=$1",[app]);
    await requireCurrentApproval(queue,app,"CAM",camHash);
    const bytes=await readFile("fixtures/shree-electricals/financials.pdf");
    await uploadPdf(admin.id,app,new File([bytes,"\n"],"new-evidence.pdf",{type:"application/pdf"}),randomUUID());
    expect((await db.applications.findUniqueOrThrow({where:{id:app}})).state).toBe("CREDIT_REVIEW");
    expect((await queue.query("SELECT count(*)::int AS n FROM approvals WHERE application_id=$1 AND status='INVALIDATED'",[app])).rows[0].n).toBe(2);
    await expect(requireCurrentApproval(queue,app,"CAM",camHash)).rejects.toMatchObject({status:409});
    expect(await db.analyses.count({where:{id:current.current_analysis_id!}})).toBe(1);
  } finally {
    for(let job=await claimDocumentJob(queue);job;job=await claimDocumentJob(queue)) await processDocumentJob(job,async()=>{});
    for(let job=await claimExtractionJob(queue);job;job=await claimExtractionJob(queue)) await processExtractionJob(job,async()=>({raw:null,providerId:null}));
    await queue.end();
  }
});

test("A14 submitted snapshot is preserved and new evidence creates one amendment task",async()=>{
  const db=database(),queue=await jobConnection();
  try {
    const admin=await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}});
    const app=await createCase(admin.id,{requestId:randomUUID(),name:"Submitted fixture"});
    await requestAnalysis(admin.id,app);
    for(let job=await claimFinancialJob(queue);job;job=await claimFinancialJob(queue))await processFinancialJob(job);
    const sent=(await currentFinancials(app)).snapshot!;
    await queue.query("UPDATE applications SET state='SUBMITTED' WHERE id=$1",[app]);
    for(const name of ["bank-statement.pdf","gst-summary.pdf"]) {
      const bytes=await readFile("fixtures/shree-electricals/"+name);
      await uploadPdf(admin.id,app,new File([bytes],name,{type:"application/pdf"}),randomUUID());
    }
    expect((await currentFinancials(app)).snapshot!.id).toBe(sent.id);
    expect((await queue.query("SELECT count(*)::int AS n FROM manual_tasks WHERE application_id=$1",[app])).rows[0].n).toBe(1);
    expect((await db.applications.findUniqueOrThrow({where:{id:app}})).state).toBe("SUBMITTED");
  } finally {
    for(let job=await claimDocumentJob(queue);job;job=await claimDocumentJob(queue)) await processDocumentJob(job,async()=>{});
    for(let job=await claimExtractionJob(queue);job;job=await claimExtractionJob(queue)) await processExtractionJob(job,async()=>({raw:null,providerId:null}));
    await queue.end();
  }
});

test('Assigned analyst resolves a query with comment-only audit evidence without inventing a zero reconciliation',async({page})=>{
 test.setTimeout(60000);const db=database(),q=await jobConnection(),admin=await db.user.findUniqueOrThrow({where:{authSubject:'demo-admin'}}),analyst=await db.user.findUniqueOrThrow({where:{authSubject:'demo-analyst'}}),app=await createCase(admin.id,{requestId:randomUUID(),name:'Shree Electricals'});try{
 await confirmProfileGstin(admin.id,app,{expectedVersion:1,requestId:randomUUID(),gstin:'27ZZZPS0001D1Z5',source:'Independent synthetic borrower confirmation.'});await db.applications.update({where:{id:app},data:{analyst_id:analyst.id}});
 for(const name of ['financials.pdf','gst-summary.pdf']){const path='fixtures/shree-electricals/'+name,d=await uploadPdf(admin.id,app,new File([await readFile(path)],name,{type:'application/pdf'}),randomUUID());for(const type of ['document.inspect','document.extract']){const job=(await q.query("UPDATE jobs SET status='RUNNING',lease_token=$2,lease_until=now()+interval '60 seconds',attempt=1 WHERE type=$3 AND payload->>'documentId'=$1 RETURNING *",[d.id,randomUUID(),type])).rows[0];if(type==='document.inspect')await processDocumentJob(job,async()=>{});else await processExtractionJob(job,async()=>({raw:await fixtureOutput(path),providerId:null}));}}
 const drain=async()=>{for(let j=await claimFinancialJob(q);j;j=await claimFinancialJob(q))await processFinancialJob(j);};await drain();const finding=(await q.query('SELECT f.id,q.id AS query_id FROM credit_findings f JOIN credit_queries q ON q.finding_id=f.id WHERE f.application_id=$1',[app])).rows[0];const state=()=>db.applications.findUniqueOrThrow({where:{id:app}});const input={reason:'Analyst reviewed the synthetic timing difference and accepts the variance for further credit assessment.',expectedVersion:(await state()).version};await expect(resolveQuery(admin.id,finding.query_id,input)).rejects.toMatchObject({status:404});await expect(resolveQuery(analyst.id,finding.query_id,{...input,reason:' '})).rejects.toThrow();
 await page.goto('/');await page.getByLabel('Account').selectOption('demo-analyst');await page.getByLabel('Password').fill(process.env.ANALYST_PASSWORD!);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(/\/analyst$/);await page.goto('/applications/'+app+'/credit');await page.getByLabel('Resolution explanation').fill(input.reason);await expect(page.getByRole('button',{name:'Resolve internal query',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Resolve internal query',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Resolution recorded'})).toBeVisible();await drain();
 const r=(await q.query('SELECT r.*,e.source_kind FROM query_resolutions r JOIN evidence e ON e.id=r.evidence_id WHERE r.application_id=$1',[app])).rows[0];expect(r.resolution_method).toBe('COMMENT');expect(r.source_kind).toBe('INTERACTION');expect(r.adjustment_inr).toBeNull();expect(r.residual_inr).toBeNull();expect((await q.query('SELECT status FROM credit_findings WHERE id=$1',[finding.id])).rows[0].status).toBe('RESOLVED');
 await expect(q.query('DELETE FROM query_resolutions WHERE id=$1',[r.id])).rejects.toThrow('Immutable history');
 const before=await state();const replacement=await uploadPdf(admin.id,app,new File([await readFile('fixtures/shree-electricals/gst-summary.pdf'),'\n'],'changed.pdf',{type:'application/pdf'}),randomUUID(),(await db.documents.findFirstOrThrow({where:{application_id:app,type:'GST'}})).id);for(const type of ['document.inspect','document.extract']){const job=(await q.query("UPDATE jobs SET status='RUNNING',lease_token=$2,lease_until=now()+interval '60 seconds',attempt=1 WHERE type=$3 AND payload->>'documentId'=$1 RETURNING *",[replacement.id,randomUUID(),type])).rows[0];if(type==='document.inspect')await processDocumentJob(job,async()=>{});else await processExtractionJob(job,async()=>({raw:await fixtureOutput('fixtures/shree-electricals/gst-summary.pdf'),providerId:null}));}await drain();expect((await q.query('SELECT status FROM credit_findings WHERE id=$1',[finding.id])).rows[0].status).not.toBe('RESOLVED');expect((await state()).version).toBeGreaterThan(before.version);
 }finally{await q.end();}
});
