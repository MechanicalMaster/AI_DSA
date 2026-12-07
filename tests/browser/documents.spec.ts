import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFName } from "pdf-lib";
import { database } from "../../src/server/db";
import { createCase } from "../../src/domain/applications/cases";
import { uploadPdf } from "../../src/domain/documents/upload";
import { inspectPdf } from "../../src/domain/documents/inspection";
import { jobConnection, claimDocumentJob, processDocumentJob } from "../../src/workflows/document-jobs";

test.afterAll(async () => { await database().$disconnect(); });

test("private uploads deduplicate, reject invalid input and fence reclaimed jobs", async () => {
  const db = database();
  const admin = await db.user.findUniqueOrThrow({ where: { authSubject: "demo-admin" } });
  const analyst = await db.user.findUniqueOrThrow({ where: { authSubject: "demo-analyst" } });
  const app = await createCase(admin.id,{requestId:randomUUID(),name:"Upload test"});
  const bytes = await readFile("fixtures/shree-electricals/financials.pdf");
  const file = new File([bytes],"financials.pdf",{type:"application/pdf"});
  const upload = () => uploadPdf(admin.id,app,file,randomUUID());
  const results = await Promise.all([upload(),upload()]);
  expect(results[0].id).toBe(results[1].id);
  expect(await db.documents.count({where:{application_id:app}})).toBe(1);
  await expect(uploadPdf(analyst.id,app,file,randomUUID())).rejects.toMatchObject({status:404});
  for (const f of [new File([bytes],"wrong.txt",{type:"application/pdf"}),
    new File(["not PDF"],"wrong.pdf",{type:"application/pdf"}),
    new File([new Uint8Array(20971521)],"large.pdf",{type:"application/pdf"})])
    await expect(uploadPdf(admin.id,app,f,randomUUID())).rejects.toMatchObject({status:400});
  const queue = await jobConnection();
  try {
    const job = await claimDocumentJob(queue);
    expect(job).toBeTruthy();
    expect(await claimDocumentJob(queue)).toBeUndefined();
    await queue.query("UPDATE jobs SET lease_until=now()-interval '1 second' WHERE id=$1",[job.id]);
    const newer = await claimDocumentJob(queue);
    expect(newer.id).toBe(job.id);
    expect(newer.lease_token).not.toBe(job.lease_token);
    // Scanner success is injected only in this isolated test.
    await processDocumentJob(job,async () => {});
    expect((await db.documents.findUniqueOrThrow({where:{id:results[0].id}})).status).toBe("QUARANTINED");
    await processDocumentJob(newer,async () => {});
    expect((await db.documents.findUniqueOrThrow({where:{id:results[0].id}})).status).toBe("READY");
    expect((await db.jobs.findUniqueOrThrow({where:{id:job.id}})).status).toBe("SUCCEEDED");
    await processDocumentJob(newer,async () => {});
    expect(await db.documents.count({where:{application_id:app}})).toBe(1);
    const encrypted = await readFile("tests/fixtures/encrypted.pdf");
    await expect(inspectPdf(encrypted)).rejects.toThrow();
    const pdf = await PDFDocument.create();
    for(let i=0;i<101;i++)pdf.addPage();
    await expect(inspectPdf(Buffer.from(await pdf.save()))).rejects.toThrow();
    const active = await PDFDocument.create();
    active.addPage();
    active.catalog.set(PDFName.of("OpenAction"), active.context.obj({ S: "JavaScript", JS: "untrusted" }));
    await expect(inspectPdf(Buffer.from(await active.save()))).rejects.toThrow();
    const bad = await uploadPdf(admin.id,app,new File([encrypted],"encrypted.pdf",{type:"application/pdf"}),randomUUID());
    const badJob = await claimDocumentJob(queue);
    await processDocumentJob(badJob,async () => {});
    expect((await db.documents.findUniqueOrThrow({where:{id:bad.id}})).status).toBe("MANUAL_REVIEW");
    const pending = await uploadPdf(admin.id,app,new File([bytes, "\n"],"retry.pdf",{type:"application/pdf"}),randomUUID());
    for(let i=0;i<3;i++) {
      const retry = await claimDocumentJob(queue);
      await processDocumentJob(retry,async () => { throw new Error("test scanner unavailable"); });
      await queue.query("UPDATE jobs SET run_after=now() WHERE id=$1",[retry.id]);
    }
    expect((await db.documents.findUniqueOrThrow({where:{id:pending.id}})).status).toBe("MANUAL_REVIEW");
  } finally { await queue.end(); }
});

test("browser upload stays quarantined and unauthorized views fail", async ({page,request}) => {
  await page.goto("/");
  await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole("button",{name:"Sign in"}).click();
  await expect(page).toHaveURL(/\/applications$/);
  await page.getByLabel("Business name").fill("Browser upload");
  await page.getByRole("button",{name:"Create case",exact:true}).click();
  await expect(page.getByRole("heading",{level:1})).toHaveText("Browser upload");
  await page.getByLabel("PDF document").setInputFiles("fixtures/shree-electricals/bank-statement.pdf");
  await page.getByRole("button",{name:"Upload PDF",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("Uploaded to private quarantine");
  await expect(page.getByText(/QUARANTINED — version/)).toBeVisible();
  const app = page.url().split("/").at(-1)!;
  const doc = await database().documents.findFirstOrThrow({where:{application_id:app}});
  expect(await page.evaluate(async id => (await fetch("/api/documents/"+id+"/view")).status,doc.id)).toBe(422);
  expect((await request.get("/api/documents/"+doc.id+"/view")).status()).toBe(401);
  const clean = await database().documents.findFirstOrThrow({where:{status:"READY",applications:{analyst_id:null}}});
  expect(await page.evaluate(async id => {
    const response = await fetch("/api/documents/"+id+"/view");
    return response.status;
  },clean.id)).toBe(200);
  await page.getByRole("link",{name:"Applications",exact:true}).click();
  await page.getByRole("link",{name:"Staff home"}).click();
  await page.getByRole("button",{name:"Sign out"}).click();
  await page.getByLabel("Account").selectOption("demo-analyst");
  await page.getByLabel("Password").fill(process.env.ANALYST_PASSWORD!);
  await page.getByRole("button",{name:"Sign in"}).click();
  await expect(page.getByText("Signed in as Analyst.")).toBeVisible();
  expect(await page.evaluate(async id => (await fetch("/api/documents/"+id+"/view")).status,clean.id)).toBe(404);
});

test("assigned analyst replaces a wrong PDF with a scanned-again version while duplicate and stale replacements are explicit",async({page})=>{
 test.setTimeout(60000);
 const db=database(),admin=await db.user.findUniqueOrThrow({where:{authSubject:'demo-admin'}}),analyst=await db.user.findUniqueOrThrow({where:{authSubject:'demo-analyst'}}),id=await createCase(admin.id,{requestId:randomUUID(),name:'Shree Electricals'}),q=await jobConnection();
 try{
 await q.query('UPDATE applications SET analyst_id=$2 WHERE id=$1',[id,analyst.id]);
 const original=await uploadPdf(admin.id,id,new File([await readFile('fixtures/shree-electricals/gst-summary.pdf')],'wrong.pdf',{type:'application/pdf'}),randomUUID());
 await page.goto('/');await page.getByLabel('Account').selectOption('demo-analyst');await page.getByLabel('Password').fill(process.env.ANALYST_PASSWORD!);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(/\/analyst$/);await page.goto('/applications/'+id);
 const card=page.locator('.processing-card').filter({hasText:original.id});await card.getByText('Replace this document',{exact:true}).click();const file=card.getByLabel('Replacement PDF for '+original.id);
 await file.setInputFiles('fixtures/shree-electricals/gst-summary.pdf');await card.getByRole('button',{name:'Replace PDF',exact:true}).click();await expect(card.getByRole('status')).toContainText('same PDF');expect(await db.documents.count({where:{application_id:id}})).toBe(1);
 await file.setInputFiles('fixtures/shree-electricals/financials.pdf');await card.getByRole('button',{name:'Replace PDF',exact:true}).click();await expect.poll(()=>db.documents.count({where:{application_id:id}})).toBe(2);
 const replacement=await db.documents.findFirstOrThrow({where:{replaces_id:original.id}});expect(replacement.version).toBe(2);expect(replacement.status).toBe('QUARANTINED');expect(await db.documents.count({where:{id:original.id}})).toBe(1);
 await expect(page.locator('.processing-card').filter({hasText:replacement.id})).toBeVisible();await expect(page.locator('.processing-card').filter({hasText:original.id})).toHaveCount(0);
 const otherFile=new File([await readFile('fixtures/shree-electricals/bank-statement.pdf')],'bank.pdf',{type:'application/pdf'});await expect(uploadPdf(analyst.id,id,otherFile,randomUUID(),original.id)).rejects.toMatchObject({status:409});
 const foreign=await createCase(admin.id,{requestId:randomUUID(),name:'Different case'});await expect(uploadPdf(analyst.id,foreign,otherFile,randomUUID(),original.id)).rejects.toMatchObject({status:404});
 }finally{await q.end();}
});
