import { test,expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { zipSync } from "fflate";
import { database } from "../../src/server/db";
import { previewLeads,commitLeads } from "../../src/domain/leads/service";
import { unzipWorkbook } from "../../src/domain/leads/xlsx";
import { jobConnection } from "../../src/workflows/document-jobs";
test.afterAll(async()=>{await database().$disconnect();});
test("A01 preview/commit twice, database dedupe, validation and protected lead detail",async({page,request})=>{
 test.setTimeout(60000);const db=database(),queue=await jobConnection(),admin=await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}}),analyst=await db.user.findUniqueOrThrow({where:{authSubject:"demo-analyst"}});
 const bytes=await readFile("fixtures/shree-electricals/leads.xlsx");const file=()=>new File([bytes],"leads.xlsx",{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
 try {
  expect((await request.post("/api/leads/import/commit",{data:{}})).status()).toBe(401);
  await page.goto("/");await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);await page.getByRole("button",{name:"Sign in"}).click();await expect(page.getByText("Signed in as Admin.")).toBeVisible();
  await page.getByRole("link",{name:"Import and review leads"}).click();await page.getByLabel("Lead workbook").setInputFiles("fixtures/shree-electricals/leads.xlsx");await page.getByRole("button",{name:"Preview import"}).click();
  await expect(page.getByRole("status")).toContainText("5 new valid rows");expect(await db.leads.count({where:{tenant_id:admin.tenantId}})).toBe(0);
  await page.getByRole("button",{name:"Commit valid rows"}).click();await expect(page.getByRole("status")).toContainText("Imported 5; skipped 0; invalid 0.");
  expect(await db.leads.count({where:{tenant_id:admin.tenantId}})).toBe(5);expect(await db.leads.count({where:{tenant_id:admin.tenantId,phone:null}})).toBe(5);
  await page.getByRole("button",{name:"Preview import"}).click();await expect(page.getByRole("status")).toContainText("5 duplicates");await page.getByRole("button",{name:"Commit valid rows"}).click();await expect(page.getByRole("status")).toContainText("Imported 0; skipped 5; invalid 0.");
  await page.screenshot({path:"/tmp/creditos-t13-leads.png",fullPage:true});await page.getByRole("link",{name:"Shree Electricals",exact:true}).click();await expect(page.getByText("Not dialable: no phone was supplied.")).toBeVisible();await expect(page.getByText("Worksheet row 2",{exact:false})).toBeVisible();
  const detailUrl=page.url();expect((await request.get(detailUrl)).status()).toBe(200);expect(await (await request.get(detailUrl)).text()).not.toContain("Demo Owner");
  const preview=await previewLeads(admin.id,file());await expect(commitLeads(analyst.id,{previewToken:preview.previewToken,requestId:randomUUID()})).rejects.toMatchObject({status:403});
  await expect(commitLeads(admin.id,{previewToken:preview.previewToken,requestId:randomUUID(),rows:[]})).rejects.toThrow();
  const repeated=await Promise.all([commitLeads(admin.id,{previewToken:preview.previewToken,requestId:randomUUID()}),commitLeads(admin.id,{previewToken:preview.previewToken,requestId:randomUUID()})]);expect(repeated[0]).toEqual(repeated[1]);expect(repeated[0].skipped).toBe(5);
  const parts=await unzipWorkbook(bytes);parts["xl/worksheets/sheet1.xml"]=Buffer.from(parts["xl/worksheets/sheet1.xml"].toString().replace(/<x:c r="B2"[\s\S]*?<\/x:c>/,'<x:c r="B2" t="str"/>'));
  const invalid=await previewLeads(admin.id,new File([new Uint8Array(zipSync(parts))],"invalid.xlsx"));expect(invalid.invalid).toBe(1);
  const imported=await commitLeads(admin.id,{previewToken:invalid.previewToken,requestId:randomUUID()});expect(imported).toMatchObject({imported:0,skipped:4,invalid:1});
  expect((await queue.query("SELECT count(*) FROM lead_events WHERE type='lead.imported'")).rows[0].count).toBe("5");
  expect((await queue.query("SELECT count(*) FROM jobs WHERE type LIKE 'lead.%'")).rows[0].count).toBe("0");
  await page.goto("/");await page.getByRole("button",{name:"Sign out"}).click();await page.getByLabel("Account").selectOption("demo-analyst");await page.getByLabel("Password").fill(process.env.ANALYST_PASSWORD!);await page.getByRole("button",{name:"Sign in"}).click();await expect(page.getByText("Signed in as Analyst.")).toBeVisible();await page.goto(detailUrl);await expect(page.getByText("Demo Owner")).toHaveCount(0);
 }finally{await queue.end();}
});

test("normalized contact dedupe survives concurrent previews; expired, mutable and foreign previews are denied",async()=>{
 const db=database(),queue=await jobConnection(),admin=await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}});
 const foreign=await db.user.create({data:{tenantId:randomUUID(),authSubject:"synthetic-foreign-"+randomUUID(),role:"ADMIN"}});
 try {
  const {authHash,opaqueToken}=await import("../../src/domain/borrower/crypto");
  const parts=await unzipWorkbook(await readFile("fixtures/shree-electricals/leads.xlsx"));
  const rows=[
   ["lead_ref","business_name","contact_name","phone","email","city","category"],
   ["CONTACT-A"," Contact   Dealer ","Demo","+1 (202) 555-0100","first@example.test","City","Electrical"],
   ["CONTACT-B","contact dealer","Demo","+12025550100","second@example.test","City","Electrical"],
   ["CONTACT-C","Other Contact Dealer","Demo","","","City","Hardware"],
  ];
  const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  parts["xl/worksheets/sheet1.xml"]=Buffer.from('<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>'+rows.map((r,i)=>`<x:row r="${i+1}">${r.map((v,j)=>`<x:c r="${String.fromCharCode(65+j)}${i+1}" t="str"><x:v>${escape(v)}</x:v></x:c>`).join("")}</x:row>`).join("")+'</x:sheetData></x:worksheet>');
  const file=()=>new File([new Uint8Array(zipSync(parts))],"contacts.xlsx");
  const a=await previewLeads(admin.id,file()),b=await previewLeads(admin.id,file());expect(a).toMatchObject({valid:2,duplicates:1,invalid:0});
  await expect(commitLeads(foreign.id,{previewToken:a.previewToken,requestId:randomUUID()})).rejects.toMatchObject({status:404});
  const results=await Promise.all([commitLeads(admin.id,{previewToken:a.previewToken,requestId:randomUUID()}),commitLeads(admin.id,{previewToken:b.previewToken,requestId:randomUUID()})]);
  expect(results.reduce((sum,r)=>sum+r.imported,0)).toBe(2);expect(await db.leads.count({where:{tenant_id:admin.tenantId,phone:"+12025550100"}})).toBe(1);
  const stored=await db.leads.findFirstOrThrow({where:{tenant_id:admin.tenantId,lead_ref:"CONTACT-A"}});expect(stored.email).toBe("first@example.test");
  await expect(queue.query("UPDATE lead_import_previews SET rows_json='[]' WHERE token_hash=$1",[authHash("lead-preview",a.previewToken)])).rejects.toThrow("Immutable history");
  const expired=opaqueToken();await queue.query("INSERT INTO lead_import_previews(id,tenant_id,actor_id,token_hash,file_hash,rows_json,expires_at) VALUES($1,$2,$3,$4,$5,'[]',now()-interval '1 second')",[randomUUID(),admin.tenantId,admin.id,authHash("lead-preview",expired),"a".repeat(64)]);
  await expect(commitLeads(admin.id,{previewToken:expired,requestId:randomUUID()})).rejects.toMatchObject({status:409});
 }finally{await db.user.delete({where:{id:foreign.id}});await queue.end();}
});
