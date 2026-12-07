import { test,expect } from "@playwright/test";
import { randomUUID } from "node:crypto";import { readFile } from "node:fs/promises";
import { database } from "../../src/server/db";import { borrowerCase } from "../helpers/borrower-case";
import { uploadPdf } from "../../src/domain/documents/upload";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { fixtureOutput } from "../helpers/pdf-output";
import { processing,retryExtractionCommand } from "../../src/domain/documents/processing";
import { analystQueue } from "../../src/domain/analyst/queue";
test.afterAll(async()=>{await database().$disconnect();});
test("Analyst queue and retries surface safe validation failures without persisting invalid facts",async({page})=>{
 test.setTimeout(60000);const c=await borrowerCase(),db=database(),queue=await jobConnection(),analyst=await db.user.findUniqueOrThrow({where:{authSubject:"demo-analyst"}});
 try {
  await queue.query("UPDATE applications SET analyst_id=$2 WHERE id=$1",[c.id,analyst.id]);
  for(let j=await claimDocumentJob(queue);j;j=await claimDocumentJob(queue))await processDocumentJob(j,async()=>{});
  for(let j=await claimExtractionJob(queue);j;j=await claimExtractionJob(queue))await processExtractionJob(j,async()=>({raw:null,providerId:null}));
  const doc=await uploadPdf(c.admin.id,c.id,new File([await readFile("fixtures/shree-electricals/financials.pdf")],"financials.pdf",{type:"application/pdf"}),randomUUID());
  await processDocumentJob(await claimDocumentJob(queue),async()=>{});
  const raw=await fixtureOutput("fixtures/shree-electricals/financials.pdf");raw.entity="Another business";
  await processExtractionJob(await claimExtractionJob(queue),async()=>({raw,providerId:null}));
  let status=await processing(analyst.id,c.id);expect(status.documents[0].issue_code).toBe("SOURCE_EVIDENCE_INVALID");expect(status.documents[0].issue).toContain("could not be verified");
  expect(await db.facts.count({where:{application_id:c.id,origin:"EXTRACTED"}})).toBe(0);
  expect((await analystQueue(analyst.id)).cases.find(r=>r.id===c.id)?.blocked).toBe(1);
  const other=await borrowerCase();await expect(processing(analyst.id,other.id)).rejects.toMatchObject({status:404});expect((await analystQueue(analyst.id)).cases.some(r=>r.id===other.id)).toBe(false);
  const input={documentId:doc.id,expectedVersion:status.version,requestId:randomUUID()};
  await retryExtractionCommand(analyst.id,c.id,input);await retryExtractionCommand(analyst.id,c.id,input);expect((await processing(analyst.id,c.id)).documents[0].job_status).toBe("PENDING");
  await processExtractionJob(await claimExtractionJob(queue),async()=>({raw,providerId:null}));
  await page.goto("/");await page.getByLabel("Account").selectOption("demo-analyst");await page.getByLabel("Password").fill(process.env.ANALYST_PASSWORD!);await page.getByRole("button",{name:"Sign in",exact:true}).click();await expect(page.getByText("Signed in as Analyst.",{exact:true})).toBeVisible();
  await expect(page).toHaveURL(/\/analyst$/);await expect(page.getByRole("heading",{name:"Analyst work queue"})).toBeVisible();
  await page.goto("/applications/"+c.id);await expect(page.getByText("SOURCE_EVIDENCE_INVALID:",{exact:false})).toBeVisible();await expect(page.getByText("Resolve document processing blockers",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Retry extraction",exact:true}).click();await expect(page.getByRole("status").filter({hasText:"Extraction queued"})).toBeVisible();
  await expect(page.getByText("Queued",{exact:true})).toBeVisible();
  await processExtractionJob(await claimExtractionJob(queue),async()=>({raw:await fixtureOutput("fixtures/shree-electricals/financials.pdf"),providerId:null}));
  await expect(page.getByText("No extracted facts yet.",{exact:true})).toHaveCount(0);
  expect(await db.facts.count({where:{application_id:c.id,origin:"EXTRACTED"}})).toBeGreaterThan(0);
 }finally{await queue.end();}
});
