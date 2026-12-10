import { confirmProfileGstin } from "../../src/domain/applications/gst-identity";
import { Page,expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { database } from "../../src/server/db";
import { createCase } from "../../src/domain/applications/cases";
import { uploadPdf } from "../../src/domain/documents/upload";
import { selectFact } from "../../src/domain/facts/select";
import { reviewDocument } from "../../src/domain/credit/gates";
import { resolveQuery } from "../../src/domain/credit/review";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { claimFinancialJob,processFinancialJob,saveAssumptions } from "../../src/domain/financials/snapshots";
import { fixtureOutput } from "./pdf-output";
import { Narrative,sectionNames } from "../../src/domain/cam/schema";
export const replayNarrative=():Narrative=>({sections:sectionNames.map(key=>({key,claims:[{kind:"INFERENCE",text:"Synthetic case requires independent review of repayment timing and evidence before a lender decision.",evidenceIds:[]}]}))});
export async function readyCreditCase(page:Page, existingCaseId?:string) {
 const db=database(),queue=await jobConnection();
 const admin=await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}}),analyst=await db.user.findUniqueOrThrow({where:{authSubject:"demo-analyst"}});
 const id=existingCaseId??await createCase(admin.id,{requestId:randomUUID(),name:"Shree Electricals"});
 if(!existingCaseId) await confirmProfileGstin(admin.id,id,{expectedVersion:1,requestId:randomUUID(),gstin:"27ZZZPS0001D1Z5",source:"Synthetic borrower registration confirmed independently for test."});
 const state=()=>db.applications.findUniqueOrThrow({where:{id}});
 const drain=async()=>{for(let job=await claimFinancialJob(queue);job;job=await claimFinancialJob(queue))await processFinancialJob(job);};
 try {
  for(let job=await claimDocumentJob(queue);job;job=await claimDocumentJob(queue))await processDocumentJob(job,async()=>{});
  for(let job=await claimExtractionJob(queue);job;job=await claimExtractionJob(queue))await processExtractionJob(job,async()=>({raw:null,providerId:null}));
  await drain();
  await page.goto("/");await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole("button",{name:"Sign in"}).click();await expect(page).toHaveURL(/\/applications$/);
  await page.goto("/applications/"+id);await page.getByRole("button",{name:"Assign analyst",exact:true}).click();
  await expect.poll(async()=>(await state()).analyst_id).toBe(analyst.id);
  await page.goto("/");await page.getByRole("button",{name:"Sign out"}).click();
  await page.getByLabel("Account").selectOption("demo-analyst");await page.getByLabel("Password").fill(process.env.ANALYST_PASSWORD!);
  await page.getByRole("button",{name:"Sign in"}).click();await expect(page.getByText("Signed in as Analyst.")).toBeVisible();
  for(const name of ["financials.pdf","bank-statement.pdf","gst-summary.pdf","reconciliation.pdf"]) {
   const bytes=await readFile("fixtures/shree-electricals/"+name);
   await uploadPdf(admin.id,id,new File([bytes],name,{type:"application/pdf"}),randomUUID());
   await processDocumentJob(await claimDocumentJob(queue),async()=>{});
   await processExtractionJob(await claimExtractionJob(queue),async()=>({raw:await fixtureOutput("fixtures/shree-electricals/"+name),providerId:null}));
  }
  for(const fact of await db.facts.findMany({where:{application_id:id,origin:"EXTRACTED"}}))await selectFact(analyst.id,id,fact.id,(await state()).version);
  for(const doc of await db.documents.findMany({where:{application_id:id}}))await reviewDocument(analyst.id,doc.id,(await state()).version);
  await saveAssumptions(analyst.id,id,(await state()).version,randomUUID(),{asOf:"2026-04-01",minimumReserve:"600000.00",cashBasisVerified:true,headroomVerified:true,inventoryPurposeVerified:true,reviewNote:"Synthetic bank movements, existing headroom, recovery timing and inventory purpose reviewed."});
  await drain();
  const finding=(await queue.query("SELECT q.id FROM credit_queries q JOIN credit_findings f ON f.id=q.finding_id WHERE f.application_id=$1",[id])).rows[0];
  const adjustment=await db.facts.findFirstOrThrow({where:{application_id:id,key:"reconciliation_adjustment",origin:"EXTRACTED"}});
  await resolveQuery(analyst.id,finding.id,{reason:"Synthetic timing basis difference is supported by the accountant reconciliation; residual accepted as zero.",evidenceId:adjustment.evidence_id,expectedVersion:(await state()).version});
  await drain();
  return {id,admin,analyst,state};
 }finally{await queue.end();}
}
