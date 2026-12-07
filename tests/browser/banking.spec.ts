import { test,expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { database } from "../../src/server/db";
import { borrowerCase } from "../helpers/borrower-case";
import { uploadPdf } from "../../src/domain/documents/upload";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { fixtureOutput } from "../helpers/pdf-output";
import { bankSummariesIn } from "../../src/domain/banking/read";
test.afterAll(async()=>{await database().$disconnect();});
test("transaction banking persists one audit trail and displays monthly totals to its borrower and staff",async({page,context})=>{
 test.setTimeout(60000);
 const c=await borrowerCase(),db=database(),queue=await jobConnection();
 try {
  for(let job=await claimDocumentJob(queue);job;job=await claimDocumentJob(queue))await processDocumentJob(job,async()=>{});
  for(let job=await claimExtractionJob(queue);job;job=await claimExtractionJob(queue))await processExtractionJob(job,async()=>({raw:null,providerId:null}));
  const file="fixtures/shree-electricals/bank-statement.pdf",bytes=await readFile(file),raw=await fixtureOutput(file);
  const doc=await uploadPdf(c.admin.id,c.id,new File([bytes],"bank-statement.pdf",{type:"application/pdf"}),randomUUID());
  await processDocumentJob(await claimDocumentJob(queue),async()=>{});
  const job=await claimExtractionJob(queue);await processExtractionJob(job,async()=>({raw,providerId:null}));await processExtractionJob(job,async()=>({raw,providerId:null}));
  expect((await db.documents.findUniqueOrThrow({where:{id:doc.id}})).extraction_status).toBe("PARSED");
  expect(await db.bank_statement_extractions.count({where:{application_id:c.id}})).toBe(1);
  const bank=await db.bank_statement_extractions.findUniqueOrThrow({where:{document_id:doc.id}});
  expect((bank.payload as {statement:{transactions:unknown[]}}).statement.transactions.length).toBe(72);
  const facts=await db.facts.findMany({where:{application_id:c.id,origin:"EXTRACTED"}});expect(facts.length).toBe(48);
  expect(facts.every(f=>(f.value_json as {derivation:{method:string}}).derivation.method==="bank-monthly-v1")).toBe(true);
  expect(await db.fact_selections.count({where:{application_id:c.id}})).toBe(0);
  await expect(queue.query("UPDATE bank_statement_extractions SET source_hash='tampered' WHERE document_id=$1",[doc.id])).rejects.toThrow("Immutable history");
  await context.addCookies([{name:"borrower",value:c.token,url:"http://127.0.0.1:3319",httpOnly:true,sameSite:"Lax"}]);
  await page.goto("/borrower");await page.getByText("View monthly bank totals",{exact:true}).click();const borrowerTable=page.getByRole("region",{name:"Aggregated banking values"});
  await expect(borrowerTable.getByRole("heading",{name:"Monthly bank aggregation"})).toBeVisible();await expect(borrowerTable.getByRole("row").filter({hasText:"2025-04"})).toContainText("4,800,000.00");
  await page.goto("/");await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);await page.getByRole("button",{name:"Sign in"}).click();await expect(page.getByText("Signed in as Admin.")).toBeVisible();
  await page.goto("/applications/"+c.id);await expect(page.getByRole("region",{name:"Aggregated banking values"})).toContainText("2026-03");
  await page.screenshot({path:"/tmp/creditos-bank-monthly.png",fullPage:true});
  await page.getByRole("region",{name:"Aggregated banking values",exact:true}).screenshot({path:"/tmp/creditos-bank-table.png"});
  const replacement=await uploadPdf(c.admin.id,c.id,new File([bytes,"\n"],"bank-replacement.pdf",{type:"application/pdf"}),randomUUID(),doc.id);
  expect(replacement.id).not.toBe(doc.id);expect(await bankSummariesIn(queue,c.id)).toEqual([]);
  // A transcription with an omitted posted row must not write a partial audit trail or monthly facts.
  await processDocumentJob(await claimDocumentJob(queue),async()=>{});
  const missing=structuredClone(raw);missing.bankStatement!.transactions.pop();
  await processExtractionJob(await claimExtractionJob(queue),async()=>({raw:missing,providerId:null}));
  expect((await db.documents.findUniqueOrThrow({where:{id:replacement.id}})).extraction_status).toBe("MANUAL_REVIEW");
  expect(await db.bank_statement_extractions.count({where:{document_id:replacement.id}})).toBe(0);
  expect(await db.facts.count({where:{application_id:c.id,origin:"EXTRACTED"}})).toBe(48);
 }finally{await queue.end();}
});
