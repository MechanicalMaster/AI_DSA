import { confirmProfileGstin } from "../../src/domain/applications/gst-identity";
import { test,expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { database } from "../../src/server/db";
import { createCase } from "../../src/domain/applications/cases";
import { uploadPdf } from "../../src/domain/documents/upload";
import { selectFact } from "../../src/domain/facts/select";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { fixtureOutput } from "../helpers/pdf-output";
import { claimFinancialJob,processFinancialJob,currentFinancials,saveAssumptions,requestAnalysis } from "../../src/domain/financials/snapshots";

test.afterAll(async()=>{await database().$disconnect();});
test("A10 workbench persists reviewed inputs, coalesces jobs and preserves immutable snapshots",async({page,request})=>{
  test.setTimeout(60000);
  const db=database();
  const admin=await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}});
  const analyst=await db.user.findUniqueOrThrow({where:{authSubject:"demo-analyst"}});
  const app=await createCase(admin.id,{requestId:randomUUID(),name:"Shree Electricals"});
 await confirmProfileGstin(admin.id,app,{expectedVersion:1,requestId:randomUUID(),gstin:"27ZZZPS0001D1Z5",source:"Synthetic borrower registration confirmed independently for test."});
  const queue=await jobConnection();
  const drain=async()=>{
    for(let job=await claimFinancialJob(queue);job;job=await claimFinancialJob(queue)) await processFinancialJob(job);
  };
  try {
    // Complete unrelated inspection/extraction jobs before this case's assertions.
    for(let job=await claimDocumentJob(queue);job;job=await claimDocumentJob(queue)) await processDocumentJob(job,async()=>{});
    for(let job=await claimExtractionJob(queue);job;job=await claimExtractionJob(queue)) await processExtractionJob(job,async()=>({raw:null,providerId:null}));
    await requestAnalysis(admin.id,app);
    await drain();
    const initial=await currentFinancials(app);
    expect(initial.snapshot!.result.recommendation.decision).toBe("HOLD");
    expect(initial.snapshot!.result.ratios.current_ratio).toBeNull();
    for(const name of ["bank-statement.pdf","financials.pdf"]) {
      const bytes=await readFile("fixtures/shree-electricals/"+name);
      await uploadPdf(admin.id,app,new File([bytes],name,{type:"application/pdf"}),randomUUID());
      await processDocumentJob(await claimDocumentJob(queue),async()=>{});
      const raw=await fixtureOutput("fixtures/shree-electricals/"+name);
      await processExtractionJob(await claimExtractionJob(queue),async()=>({raw,providerId:null}));
    }
    await page.goto("/");
    await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
    await page.getByRole("button",{name:"Sign in"}).click();
    await expect(page.getByText("Signed in as Admin.")).toBeVisible();
    await page.goto("/applications/"+app);
    await page.getByRole("button",{name:"Assign analyst",exact:true}).click();
    await expect.poll(async()=>(await db.applications.findUniqueOrThrow({where:{id:app}})).analyst_id).toBe(analyst.id);
    const facts=await db.facts.findMany({where:{application_id:app,origin:"EXTRACTED"},orderBy:{created_at:"asc"}});
    const derived=facts.filter(f=>(f.value_json as {derivation?:{method:string}}).derivation?.method==="financial-normalization-v1");
    expect(derived.length).toBe(12);
    const ids=new Set(facts.map(f=>f.id));
    const cogs=derived.find(f=>f.key==="cogs"&&f.period==="FY26")!;
    const sourceRow=page.locator("#fact-"+cogs.id);
    await sourceRow.locator("summary").click();
    await expect(sourceRow.getByText("direct_costs",{exact:false})).toBeVisible();
    await expect(sourceRow.getByRole("link",{name:"Input source page 5",exact:true})).toBeVisible();
    await sourceRow.screenshot({path:"/tmp/creditos-financial-computation.png"});
    for(const fact of derived) {
      const value=fact.value_json as {sourceValue:null;derivation:{inputs:{factId:string;coefficient:number}[]}};
      expect(value.sourceValue).toBeNull();expect(value.derivation.inputs.every(i=>ids.has(i.factId))).toBe(true);
    }
    for(const fact of facts) {
      const version=(await db.applications.findUniqueOrThrow({where:{id:app}})).version;
      await selectFact(analyst.id,app,fact.id,version);
    }
    await drain();
    expect((await currentFinancials(app)).snapshot!.result.recommendation.decision).toBe("HOLD");

    await page.goto("/");
    await page.getByRole("button",{name:"Sign out"}).click();
    await page.getByLabel("Account").selectOption("demo-analyst");
    await page.getByLabel("Password").fill(process.env.ANALYST_PASSWORD!);
    await page.getByRole("button",{name:"Sign in"}).click();
    await expect(page.getByText("Signed in as Analyst.")).toBeVisible();
    await page.goto("/applications/"+app+"/financials");
    await page.getByLabel("Minimum reserve (INR)").fill("600000.00");
    await page.getByLabel("Reviewed bank movements").check();
    await page.getByLabel("Reviewed the CC limit").check();
    await page.getByLabel("Confirmed inventory funding purpose").check();
    await page.getByLabel("Assumption review note").fill("Synthetic source notes confirm transfer-free historical cash and available headroom.");
    await page.getByRole("button",{name:"Confirm assumptions",exact:true}).click();
    await expect(page.getByRole("status")).toContainText("queued");
    await drain();
    await page.getByRole("link",{name:"Refresh analysis",exact:true}).click();
    await expect(page.getByText("Indicative inventory finance",{exact:true})).toBeVisible();
    const complete=await currentFinancials(app);
    expect(complete.snapshot!.result.recommendation.amount).toBe("3000000.00");
    expect(complete.snapshot!.result.forecast.map(f=>f.closing)).toEqual(["200000.00","-1300000.00","-2900000.00","-1200000.00","300000.00","1600000.00"]);
    expect(complete.snapshot!.result.ratios).toEqual({revenue_growth:"0.14814815",ebitda_margin:"0.07903226",current_ratio:"1.55038760",debt_equity:"1.04395604",interest_coverage:"3.07142857"});
    const snapshotId=complete.snapshot!.id;
    await requestAnalysis(analyst.id,app);await drain();
    expect((await currentFinancials(app)).snapshot!.id).toBe(snapshotId);
    await expect(queue.query("UPDATE analyses SET calc_version='changed' WHERE id=$1",[snapshotId])).rejects.toThrow("Immutable history");
    await expect(saveAssumptions(admin.id,app,1,randomUUID(),complete.input.assumptions)).rejects.toMatchObject({status:404});
    await expect(saveAssumptions(analyst.id,app,1,randomUUID(),complete.input.assumptions)).rejects.toMatchObject({status:409});
    await page.screenshot({path:"/tmp/creditos-t06-workbench.png",fullPage:true});
    await page.getByLabel("Minimum reserve (INR)").fill("600000.01");
    await page.getByRole("button",{name:"Confirm assumptions",exact:true}).click();
    await expect.poll(async()=>(await currentFinancials(app)).input.assumptions?.minimumReserve).toBe("600000.01");
    expect((await currentFinancials(app)).snapshot).toBeNull();
    const oldJob=await claimFinancialJob(queue);
    await queue.query("UPDATE jobs SET lease_until=now()-interval '1 second' WHERE id=$1",[oldJob.id]);
    const currentJob=await claimFinancialJob(queue);
    expect(currentJob.id).toBe(oldJob.id);
    await processFinancialJob(oldJob);
    expect((await currentFinancials(app)).snapshot).toBeNull();
    await processFinancialJob(currentJob);
    await processFinancialJob(currentJob);
    const changed=await currentFinancials(app);
    expect(changed.snapshot!.id).not.toBe(snapshotId);
    expect(changed.snapshot!.result.recommendation.roundedGap).toBe("3100000.00");
    expect(changed.snapshot!.result.recommendation.decision).toBe("HOLD");
    expect((await db.analyses.findUniqueOrThrow({where:{id:snapshotId}})).input_hash).toBe(complete.hash);
    const financialDocument=await db.documents.findFirstOrThrow({where:{application_id:app,type:"FINANCIALS"}});
    const original=await readFile("fixtures/shree-electricals/financials.pdf");
    const duplicate=await uploadPdf(admin.id,app,new File([original],"financials.pdf",{type:"application/pdf"}),randomUUID());
    expect(duplicate.duplicate).toBe(true);
    expect((await currentFinancials(app)).snapshot!.id).toBe(changed.snapshot!.id);
    await uploadPdf(admin.id,app,new File([original,"\n"],"revised.pdf",{type:"application/pdf"}),randomUUID(),financialDocument.id);
    const replaced=await currentFinancials(app);
    expect(replaced.snapshot).toBeNull();
    expect(replaced.input.facts.some(f=>f.documentId===financialDocument.id)).toBe(false);
    const anonymous=await request.get("/applications/"+app+"/financials");
    expect(await anonymous.text()).not.toContain("Indicative inventory finance");
  } finally {await queue.end();}
});
