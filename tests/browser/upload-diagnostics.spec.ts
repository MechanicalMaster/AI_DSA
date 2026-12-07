import {readUploadDiagnostics} from "../../src/server/upload-diagnostics";
import{test,expect}from"@playwright/test";import{randomUUID}from"node:crypto";import{database}from"../../src/server/db";import{createCase}from"../../src/domain/applications/cases";
test.afterAll(async()=>{await database().$disconnect();});
test("upload failures show a traceable reference and safe logs are admin-only",async({page})=>{
 const admin=await database().user.findUniqueOrThrow({where:{authSubject:'demo-admin'}}),id=await createCase(admin.id,{requestId:randomUUID(),name:'Synthetic upload diagnostics'}),reference=randomUUID();
 await page.goto('/');await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD!);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(/\/applications$/);
 const failure=await page.evaluate(async({id,reference})=>{const r=await fetch('/api/applications/'+id+'/documents',{method:'POST',headers:{'X-Request-ID':reference,'Idempotency-Key':crypto.randomUUID()},body:new FormData()});return{status:r.status,body:await r.json()};},{id,reference});
 expect(failure.status).toBe(400);expect(failure.body.requestId).toBe(reference);
 await page.goto('/');const panel=page.getByRole('region',{name:'Upload diagnostics'});await expect(panel).toHaveCount(0);expect((await readUploadDiagnostics(admin.tenantId)).some(entry=>entry.requestId===reference&&entry.stage==='VALIDATE_FILE')).toBe(true);
 await page.goto('/applications/'+id);await page.route('**/api/applications/*/documents',route=>route.fulfill({status:502,contentType:'text/html',body:'<html>Gateway private payload</html>'}));
 await page.getByLabel('PDF document').setInputFiles('fixtures/shree-electricals/financials.pdf');await page.getByRole('button',{name:'Upload PDF',exact:true}).click();await expect(page.getByRole('status')).toContainText('HTTP 502');await expect(page.getByRole('status')).toContainText('Reference:');expect(await database().documents.count({where:{application_id:id}})).toBe(0);
 await page.goto('/');await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByLabel('Account').selectOption('demo-analyst');await page.getByLabel('Password').fill(process.env.ANALYST_PASSWORD!);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByText('Signed in as Analyst.')).toBeVisible();await expect(page.getByRole('region',{name:'Upload diagnostics'})).toHaveCount(0);
});
