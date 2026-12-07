import { test,expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { database } from "../../src/server/db";
import { borrowerCase } from "../helpers/borrower-case";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { fixtureOutput } from "../helpers/pdf-output";
import { onboarding,proposeAnswer,confirmAnswer,requestHelp } from "../../src/domain/onboarding/service";
import { uploadPdf } from "../../src/domain/documents/upload";
test.afterAll(async()=>{await database().$disconnect();});
test("A07 document-first confirmation, adaptive questions, immutable declarations and manual assistance",async({page,context})=>{
 test.setTimeout(60000);const c=await borrowerCase(),db=database(),queue=await jobConnection();
 try {
  for(let j=await claimDocumentJob(queue);j;j=await claimDocumentJob(queue))await processDocumentJob(j,async()=>{});
  for(let j=await claimExtractionJob(queue);j;j=await claimExtractionJob(queue))await processExtractionJob(j,async()=>({raw:null,providerId:null}));
  await context.addCookies([{name:"borrower",value:c.token,url:"http://127.0.0.1:3319",httpOnly:true,sameSite:"Lax"}]);
  await page.goto("/borrower");await page.getByLabel("PDF document").setInputFiles("fixtures/shree-electricals/financials.pdf");await page.getByRole("button",{name:"Upload PDF",exact:true}).click();
  await expect(page.getByRole("status").filter({hasText:"Uploaded to private quarantine"})).toBeVisible();
  await processDocumentJob(await claimDocumentJob(queue),async()=>{});await processExtractionJob(await claimExtractionJob(queue),async()=>({raw:await fixtureOutput("fixtures/shree-electricals/financials.pdf"),providerId:null}));
  await page.getByRole("button",{name:"Refresh document progress"}).click();await expect(page.getByRole("button",{name:"Confirm document value Proprietorship"})).toBeVisible();
  await page.getByRole("button",{name:"Confirm document value Proprietorship"}).click();await expect(page.getByRole("heading",{name:"How many complete years",exact:false})).toBeVisible();
  for(const value of ["8","Electrical goods dealer"]) {await page.getByRole("button",{name:"Confirm document value "+value,exact:true}).click();}
  await expect(page.getByRole("heading",{name:"What will the funding be used for?"})).toBeVisible();
  await page.getByLabel("Funding purpose").selectOption("Inventory");await page.getByRole("button",{name:"Review my answer"}).click();await expect(page.getByText("Please confirm your answer: Inventory")).toBeVisible();await page.getByRole("button",{name:"Confirm my answer",exact:true}).click();
  for(const value of ["3000000.00","5000000.00","4500000.00"])await page.getByRole("button",{name:"Confirm document value "+value,exact:true}).click();
  await page.getByLabel("Business GSTIN").fill("27AAAAA0000A1Z5");await page.getByRole("button",{name:"Review my answer"}).click();await page.getByRole("button",{name:"Confirm my answer",exact:true}).click();
  await expect(page.getByText("8 of 8 business fields confirmed",{exact:false})).toBeVisible();expect(await db.fact_selections.count({where:{application_id:c.id}})).toBe(0);
  expect(await db.facts.count({where:{application_id:c.id,origin:"DECLARED"}})).toBe(8);
  await page.getByLabel("How can we help?").fill("Please arrange a human review of my document checklist and application details.");await page.getByRole("button",{name:"Request human assistance"}).click();await expect(page.getByRole("status").filter({hasText:"Assistance requested"})).toBeVisible();
  const task=(await queue.query("SELECT * FROM manual_tasks WHERE application_id=$1 AND kind='BORROWER_ASSISTANCE'",[c.id])).rows[0];expect(task.status).toBe("OPEN");
  const firstFact=await db.facts.findFirstOrThrow({where:{application_id:c.id,origin:"DECLARED"}});await expect(queue.query("UPDATE facts SET unit='OTHER' WHERE id=$1",[firstFact.id])).rejects.toThrow("Immutable history");
  const other=await borrowerCase();await expect(onboarding(c.token,other.id)).rejects.toMatchObject({status:404});
  expect((await context.request.post("/api/applications/"+other.id+"/chat",{headers:{Origin:"http://127.0.0.1:3319"},data:{}})).status()).toBe(404);
  const current=await onboarding(c.token,c.id);await expect(proposeAnswer(c.token,c.id,{clientMessageId:randomUUID(),expectedVersion:current.version,field:"category",value:"duplicate known answer"})).rejects.toMatchObject({status:409});
  await page.reload();await expect(page.getByText("8 of 8 business fields confirmed",{exact:false})).toBeVisible();await page.screenshot({path:"/tmp/creditos-t12-onboarding.png",fullPage:true});
  const source=await db.documents.findFirstOrThrow({where:{application_id:c.id}}),bytes=await readFile("fixtures/shree-electricals/financials.pdf");
  await uploadPdf(null,c.id,new File([bytes,"\n"],"replacement.pdf",{type:"application/pdf"}),randomUUID(),source.id,c.token);
  expect((await onboarding(c.token,c.id)).confirmedCount).toBe(2);
 }finally{
  for(let j=await claimDocumentJob(queue);j;j=await claimDocumentJob(queue))await processDocumentJob(j,async()=>{});
  for(let j=await claimExtractionJob(queue);j;j=await claimExtractionJob(queue))await processExtractionJob(j,async()=>({raw:null,providerId:null}));
  await queue.end();
 }
});
