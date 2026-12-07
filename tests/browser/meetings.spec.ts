import { test,expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { borrowerCase } from "../helpers/borrower-case";
import { database } from "../../src/server/db";
import { jobConnection } from "../../src/workflows/document-jobs";
import { meetings,createMeeting,meetingDetail,meetingCommand,confirmMeetingFact } from "../../src/domain/meetings/service";
import { connectMeetingCapture,appendProviderTranscript,stopMeetingCapture,captureHeartbeat } from "../../src/domain/meetings/capture";
import { analystQueue } from "../../src/domain/analyst/queue";
import { indiaLocal } from "../../src/domain/meetings/time";
test.afterAll(async()=>{await database().$disconnect();});
async function assigned(){const c=await borrowerCase(),analyst=await database().user.findUniqueOrThrow({where:{authSubject:'demo-analyst'}}),q=await jobConnection();try{await q.query('UPDATE applications SET analyst_id=$2 WHERE id=$1',[c.id,analyst.id]);}finally{await q.end();}return {...c,analyst};}
function schedule(version:number){return {expectedVersion:version,requestId:randomUUID(),title:'Synthetic merchant review',purpose:'Review fictional business details and document requirements.',location:'Synthetic test meeting',start:'2026-12-09T05:00:00.000Z',end:'2026-12-09T06:00:00.000Z',merchantConfirmed:true};}
async function command(c:Awaited<ReturnType<typeof assigned>>,id:string,body:object){const d=await meetingDetail(c.analyst.id,c.id,id);return meetingCommand(c.analyst.id,c.id,id,{...body,expectedVersion:d.meeting.version,requestId:randomUUID()});}
test("Meeting schedule, immutable notes, confirmed facts and follow-ups are scoped, versioned and audited",async()=>{
 const c=await assigned(),other=await borrowerCase(),q=await jobConnection();try{
  const version=(await meetings(c.analyst.id,c.id)).version,input=schedule(version);
  await expect(createMeeting(c.admin.id,c.id,input)).rejects.toMatchObject({status:404});await expect(createMeeting(c.analyst.id,other.id,input)).rejects.toMatchObject({status:404});
  const m=await createMeeting(c.analyst.id,c.id,input);expect(await createMeeting(c.analyst.id,c.id,input)).toEqual(m);expect((await analystQueue(c.analyst.id)).appointments.some(a=>a.id===m.id)).toBe(true);
  await expect(meetingCommand(c.analyst.id,c.id,m.id,{action:'START',reason:'Merchant agreed to begin the test meeting.',expectedVersion:99,requestId:randomUUID()})).rejects.toMatchObject({status:409});
  await command(c,m.id,{action:'RESCHEDULE',title:'Rescheduled review',purpose:input.purpose,location:input.location,start:'2026-12-10T05:00:00.000Z',end:'2026-12-10T06:00:00.000Z',merchantConfirmed:false});
  expect((await meetingDetail(c.analyst.id,c.id,m.id)).meeting.merchant_confirmed).toBe(false);
  await command(c,m.id,{action:'START',reason:'Merchant agreed to begin the synthetic test meeting.'});
  const note=await command(c,m.id,{action:'NOTE',body:'The merchant confirms category Electrical goods dealer and requested amount INR 3000000.00.'});
  await expect(q.query("UPDATE meeting_entries SET body='rewritten' WHERE id=$1",[note.entryId!])).rejects.toThrow('Immutable history');
  let d=await meetingDetail(c.analyst.id,c.id,m.id),entry=d.entries.find(e=>e.kind==='NOTE');
  const factInput={expectedVersion:d.meeting.version,expectedApplicationVersion:d.applicationVersion,requestId:randomUUID(),field:'requested_amount',value:'3000000.00',entryId:entry.id,quote:entry.body,reason:'Analyst checked the merchant explanation and exact numeric source note.',merchantConfirmed:true,sourceReviewed:true,independentGstin:false};
  const fact=await confirmMeetingFact(c.analyst.id,c.id,m.id,factInput);expect(await confirmMeetingFact(c.analyst.id,c.id,m.id,factInput)).toEqual(fact);
  const saved=await database().facts.findUniqueOrThrow({where:{id:fact.factId}});expect(saved.origin).toBe('DECLARED');expect(await database().fact_selections.count({where:{application_id:c.id}})).toBe(0);
  d=await meetingDetail(c.analyst.id,c.id,m.id);await expect(confirmMeetingFact(c.analyst.id,c.id,m.id,{...factInput,requestId:randomUUID(),expectedApplicationVersion:d.applicationVersion,value:'500000.00'})).rejects.toMatchObject({status:422});
  await command(c,m.id,{action:'FOLLOWUP',title:'Collect complete bank statement',dueAt:'2026-12-11T05:00:00.000Z'});d=await meetingDetail(c.analyst.id,c.id,m.id);const task=d.tasks[0];
  expect((await analystQueue(c.analyst.id)).followups.some(t=>t.id===task.id)).toBe(true);await command(c,m.id,{action:'TASK',taskId:task.id,taskVersion:task.version,status:'DONE'});expect((await meetingDetail(c.analyst.id,c.id,m.id)).tasks[0].status).toBe('DONE');
  await command(c,m.id,{action:'COMPLETE',reason:'Meeting completed and follow-up tasks reviewed with the merchant.'});await expect(command(c,m.id,{action:'START',reason:'Attempt to restart a completed meeting.'})).rejects.toMatchObject({status:422});
  expect((await meetingDetail(c.admin.id,c.id,m.id)).entries.length).toBeGreaterThan(0);await expect(meetingDetail(c.analyst.id,other.id,m.id)).rejects.toMatchObject({status:404});
 }finally{await q.end();}
});
test("Consented provider transcript capture deduplicates and stops on revocation, expiry and reassignment",async()=>{
 const c=await assigned(),q=await jobConnection();let providerCalls=0;try{
  const m=await createMeeting(c.analyst.id,c.id,schedule((await meetings(c.analyst.id,c.id)).version));await command(c,m.id,{action:'START',reason:'Test participants consent to the synthetic meeting.'});let d=await meetingDetail(c.analyst.id,c.id,m.id);
  const input={requestId:randomUUID(),expectedVersion:d.meeting.version,sdp:'v=0\r\n',language:'en',processingConsent:true,retentionConsent:true,syntheticDemo:true,consentNote:'Both test participants permitted synthetic audio processing and transcript retention.'};
  const adapter=async()=>{providerCalls++;return {providerId:'replay_'+randomUUID(),sdp:'v=0\r\n',model:'recorded-test'};};
  await expect(connectMeetingCapture(c.analyst.id,c.id,m.id,{...input,retentionConsent:false},Date.now()+60000,adapter)).rejects.toThrow();expect(providerCalls).toBe(0);
  const capture=await connectMeetingCapture(c.analyst.id,c.id,m.id,input,Date.now()+60000,adapter);
  await expect(appendProviderTranscript(capture.id,randomUUID(),{itemId:'forged',text:'Forged browser transcript'},'provider')).rejects.toMatchObject({status:409});
  const transcript={itemId:'test-utterance-1',text:'Our business sells electrical goods.',offsetMs:1200};const entry=await appendProviderTranscript(capture.id,'',transcript,'replay');expect((await appendProviderTranscript(capture.id,'',transcript,'replay')).duplicate).toBe(true);
  expect((await captureHeartbeat(c.analyst.id,c.id,m.id,capture.id)).id).toBe(capture.id);
  await expect(q.query('DELETE FROM meeting_entries WHERE id=$1',[entry.id])).rejects.toThrow('Immutable history');
  await stopMeetingCapture(c.analyst.id,c.id,m.id,capture.id);await expect(appendProviderTranscript(capture.id,'',{...transcript,itemId:'after-stop'},'replay')).rejects.toMatchObject({status:409});expect((await meetingDetail(c.analyst.id,c.id,m.id)).entries.some(e=>e.id===entry.id)).toBe(true);
  d=await meetingDetail(c.analyst.id,c.id,m.id);const again=await connectMeetingCapture(c.analyst.id,c.id,m.id,{...input,requestId:randomUUID(),expectedVersion:d.meeting.version},Date.now()+60000,adapter);
  await q.query("UPDATE meeting_captures SET auth_expires_at=now()-interval '1 second' WHERE id=$1",[again.id]);await expect(appendProviderTranscript(again.id,'',{...transcript,itemId:'expired'},'replay')).rejects.toMatchObject({status:409});
  await q.query("UPDATE meeting_captures SET status='STOPPED',retention_consent=false WHERE id=$1",[again.id]);
  const third=await connectMeetingCapture(c.analyst.id,c.id,m.id,{...input,requestId:randomUUID()},Date.now()+60000,adapter);await q.query('UPDATE applications SET analyst_id=NULL WHERE id=$1',[c.id]);await expect(appendProviderTranscript(third.id,'',{...transcript,itemId:'reassigned'},'replay')).rejects.toMatchObject({status:409});
  await expect(q.query("INSERT INTO meeting_entries(id,meeting_id,application_id,kind,body,capture_id,provider_item_id) VALUES($1,$2,$3,'TRANSCRIPT','Unconsented write',$4,'sql-forgery')",[randomUUID(),m.id,c.id,third.id])).rejects.toThrow('Active consented meeting capture required');
  await q.query("UPDATE meeting_captures SET status='STOPPED',retention_consent=false WHERE id=$1",[third.id]);
 }finally{await q.end();}
});
test("Analyst can schedule, start, note, follow up and complete a meeting on mobile; admin views without controls",async({page})=>{
 test.setTimeout(90000);const c=await assigned();await page.goto('/');await page.getByLabel('Account').selectOption('demo-analyst');await page.getByLabel('Password').fill(process.env.ANALYST_PASSWORD!);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByText('Signed in as Analyst.')).toBeVisible();
 await page.goto('/applications/'+c.id+'/meetings');await page.setViewportSize({width:390,height:844});await page.getByLabel('Purpose',{exact:true}).fill('Review fictional merchant business and financial document requirements.');await page.getByRole('button',{name:'Schedule meeting',exact:true}).click();await expect(page.getByRole('heading',{name:'Merchant business review',exact:true})).toBeVisible();
 await page.getByLabel('Meeting status note').fill('Merchant is present and agrees to begin this test meeting.');await page.getByRole('button',{name:'Start meeting',exact:true}).click();await expect(page.getByRole('button',{name:'Complete meeting',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Start live transcription',exact:true})).toBeDisabled();
 await page.getByLabel('New meeting note').fill('The merchant confirms Electrical goods dealer as the business category.');await page.getByRole('button',{name:'Save meeting note',exact:true}).click();await expect(page.getByText('The merchant confirms Electrical goods dealer as the business category.',{exact:true})).toBeVisible();
 await page.getByText('Record a verified business fact',{exact:true}).click();
 const meetingId=page.url().split('/').at(-1)!;const detail=await meetingDetail(c.analyst.id,c.id,meetingId);const noteEntry=detail.entries.find(e=>e.kind==='NOTE');
 await page.getByLabel('Source note or transcript',{exact:true}).selectOption(noteEntry.id);await page.getByLabel('Confirmed value',{exact:true}).fill('Electrical goods dealer');await page.getByLabel('Verification reason',{exact:true}).fill('Merchant confirmed the exact category recorded in the meeting note.');await page.getByLabel('I reviewed this source and verified the value.').check();await page.getByLabel('The merchant explicitly confirmed this business detail.').check();await page.getByRole('button',{name:'Confirm meeting fact',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Meeting fact recorded with source evidence'})).toBeVisible();
 expect(await database().fact_selections.count({where:{application_id:c.id}})).toBe(0);
 await page.getByLabel('Follow-up task',{exact:true}).fill('Request complete GST report');await page.getByRole('button',{name:'Add follow-up task',exact:true}).click();await expect(page.getByRole('button',{name:'Mark done',exact:true})).toBeVisible();await page.getByRole('button',{name:'Mark done',exact:true}).click();await expect(page.getByRole('button',{name:'Reopen task',exact:true})).toBeVisible();
 await page.screenshot({path:'/tmp/creditos-meeting-mobile.png',fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(axe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);await page.screenshot({path:'/tmp/creditos-meeting-mobile.png',fullPage:true});
 await page.setViewportSize({width:1440,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'/tmp/creditos-meeting-desktop.png',fullPage:true});
 await page.getByLabel('Meeting status note').fill('Merchant review completed and all follow-ups recorded.');await page.getByRole('button',{name:'Complete meeting',exact:true}).click();await expect(page.getByText('COMPLETED',{exact:true})).toBeVisible();
 const url=page.url();await page.goto('/');await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD!);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByText('Signed in as Admin.')).toBeVisible();await page.goto(url);await expect(page.getByRole('heading',{name:'Merchant business review',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Save meeting note',exact:true})).toHaveCount(0);
});
