import { test,expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { database } from "../../src/server/db";
import { createCase } from "../../src/domain/applications/cases";
import { confirmProfileGstin,gstIdentityReady } from "../../src/domain/applications/gst-identity";
import { uploadPdf } from "../../src/domain/documents/upload";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { fixtureOutput } from "../helpers/pdf-output";

test.afterAll(async()=>{await database().$disconnect();});
test("independent staff identity confirmation, missing/mismatched GST review and source-backed retry",async({page})=>{
 test.setTimeout(60000);
 const db=database(),queue=await jobConnection();
 const admin=await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}}),analyst=await db.user.findUniqueOrThrow({where:{authSubject:"demo-analyst"}});
 const id=await createCase(admin.id,{requestId:randomUUID(),name:"Shree Electricals"});
 const raw=await fixtureOutput("fixtures/shree-electricals/gst-summary.pdf");
 const input={expectedVersion:1,requestId:randomUUID(),gstin:"27AAAAA9999A1Z5",source:"Independent fictional registration for mismatch test."};
 try {
  for(let j=await claimDocumentJob(queue);j;j=await claimDocumentJob(queue))await processDocumentJob(j,async()=>{});
  for(let j=await claimExtractionJob(queue);j;j=await claimExtractionJob(queue))await processExtractionJob(j,async()=>({raw:null,providerId:null}));
  await expect(confirmProfileGstin(analyst.id,id,input)).rejects.toMatchObject({status:404});
  await confirmProfileGstin(admin.id,id,input);
  await confirmProfileGstin(admin.id,id,input); // Idempotent without another assertion/version increment.
  expect(await db.facts.count({where:{application_id:id,key:"gstin"}})).toBe(1);
  await expect(confirmProfileGstin(admin.id,id,{...input,requestId:randomUUID()})).rejects.toMatchObject({status:409});
  const bytes=await readFile("fixtures/shree-electricals/gst-summary.pdf");
  const doc=await uploadPdf(admin.id,id,new File([bytes],"gst-summary.pdf",{type:"application/pdf"}),randomUUID());
  await processDocumentJob(await claimDocumentJob(queue),async()=>{});
  const job=await claimExtractionJob(queue);
  await processExtractionJob(job,async()=>({raw,providerId:null}));
  expect((await db.documents.findUniqueOrThrow({where:{id:doc.id}})).extraction_status).toBe("MANUAL_REVIEW");
  expect(await db.facts.count({where:{application_id:id,origin:"EXTRACTED"}})).toBe(0);
  expect(await gstIdentityReady(queue,id)).toBe(false);
  await page.goto("/");await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);await page.getByRole("button",{name:"Sign in"}).click();
  await expect(page.getByText("Signed in as Admin.")).toBeVisible();await page.goto("/applications/"+id);
  await page.getByLabel("Confirmed borrower GSTIN",{exact:true}).fill("27AAAAA0000A1Z5");
  await page.getByLabel("Independent confirmation source").fill("Synthetic borrower separately confirmed registration details.");
  await page.getByLabel("I confirmed this GSTIN independently").check();
  await page.getByRole("button",{name:"Confirm borrower GSTIN",exact:true}).click();
  await expect(page.getByText("Confirmed GSTIN: 27AAAAA0000A1Z5",{exact:false})).toBeVisible();
  await page.screenshot({path:"/tmp/creditos-gst-identity.png",fullPage:true});
  await page.getByRole("button",{name:"Retry extraction",exact:true}).click();
  await expect.poll(async()=>(await db.jobs.findUniqueOrThrow({where:{id:job.id}})).status).toBe("PENDING");
  await processExtractionJob(await claimExtractionJob(queue),async()=>({raw,providerId:null}));
  expect(await gstIdentityReady(queue,id)).toBe(true);
  expect(await db.facts.count({where:{application_id:id,origin:"EXTRACTED"}})).toBe(24);
  expect(await db.document_pages.count({where:{document_id:doc.id}})).toBe(18);
  const version=(await db.applications.findUniqueOrThrow({where:{id}})).version;
  await confirmProfileGstin(admin.id,id,{...input,requestId:randomUUID(),expectedVersion:version});
  expect(await gstIdentityReady(queue,id)).toBe(false); // Previously parsed data cannot bypass a changed profile.
 }finally{await queue.end();}
});
