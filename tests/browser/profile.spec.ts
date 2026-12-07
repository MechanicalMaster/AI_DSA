import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';import {readFile} from 'node:fs/promises';
import {borrowerCase} from '../helpers/borrower-case';import {profileFor,fillProfile} from '../helpers/profile';
import {readBorrowerProfile,profileLookup,saveProfile,saveFunding,suggestLocation} from '../../src/domain/borrower-profile/service';
import {requestProfileReview} from '../../src/domain/borrower-profile/review';
import {demoBusinesses,demoPeople} from '../../src/domain/borrower-profile/directory';
import {uploadPdf} from '../../src/domain/documents/upload';import {jobConnection} from '../../src/workflows/document-jobs';import {database} from '../../src/server/db';
test.afterAll(async()=>{await database().$disconnect();});
const loc={address:'Demo Industrial Estate, Plot 12',city:'Navi Mumbai',pin:'400705',source:'manual',consent:false};
test('Profile lookup enforces directory identity, registrations, partner people, revisions and scope for all constitutions',async()=>{
 for(const identity of demoBusinesses){const c=await borrowerCase();let d=await readBorrowerProfile(c.token,c.id);const key=randomUUID(),input={action:'PAN',pan:identity.pan,requestId:key,expectedVersion:d.version};
 await profileLookup(c.token,c.id,input);await profileLookup(c.token,c.id,input);await expect(profileLookup(c.token,c.id,{...input,pan:'ZZZPS9999D'})).rejects.toMatchObject({status:409});
 d=await readBorrowerProfile(c.token,c.id);expect(d.saved?.revision).toBe(1);expect(d.saved?.profile.identity.constitution).toBe(identity.constitution);
 const save={pan:identity.pan,gstin:identity.registrations[0].gstin,businessName:identity.registrations[0].tradeName,partnerPans:identity.requiredPartners?demoPeople.slice(0,2).map(p=>p.pan):[],location:loc,affirmed:true,requestId:randomUUID(),expectedVersion:d.version};
 await expect(saveProfile(c.token,c.id,{...save,gstin:'27ZZZPS9999D1Z5'})).rejects.toMatchObject({status:422});await expect(saveProfile(c.token,c.id,{...save,businessName:'Different business'})).rejects.toMatchObject({status:422});
 if(identity.requiredPartners){await expect(saveProfile(c.token,c.id,{...save,partnerPans:[demoPeople[0].pan,demoPeople[0].pan]})).rejects.toMatchObject({status:422});await expect(saveProfile(c.token,c.id,{...save,partnerPans:[identity.pan,demoPeople[0].pan]})).rejects.toMatchObject({status:422});}
 await saveProfile(c.token,c.id,save);await saveProfile(c.token,c.id,save);d=await readBorrowerProfile(c.token,c.id);expect(d.saved?.completed).toBe(true);expect(d.saved?.profile.partners.length).toBe(identity.requiredPartners);expect((await database().applications.findUniqueOrThrow({where:{id:c.id}})).business_name).toBe(identity.registrations[0].tradeName);
 await expect(saveProfile(c.token,c.id,{...save,requestId:randomUUID()})).rejects.toMatchObject({status:409});
 const other=await borrowerCase();await expect(readBorrowerProfile(c.token,other.id)).rejects.toMatchObject({status:404});
 }
});
test('Pending uploads can hand off and request callbacks; early-review corrections remain possible and approved stages are guarded',async()=>{
 const c=await borrowerCase(),q=await jobConnection();try{await profileFor(c.token,c.id);let d=await readBorrowerProfile(c.token,c.id);
 await saveFunding(c.token,c.id,{requestId:randomUUID(),expectedVersion:d.version,purpose:'Inventory',requestedAmount:'3000000',ccStatus:'NONE',affirmed:true});
 const file=new File([await readFile('fixtures/shree-electricals/financials.pdf')],'financials.pdf',{type:'application/pdf'});await uploadPdf(null,c.id,file,randomUUID(),undefined,c.token,'FINANCIALS');d=await readBorrowerProfile(c.token,c.id);expect(d.intake.pending).toBe(true);expect(d.intake.types[0].received).toBe(true);
 const command={flow:'PROFILE_V2',requestId:randomUUID(),expectedVersion:d.version,confirmed:true,callbackRequested:true,callbackWindow:'Morning',phone:'+91 9999999999',note:'Synthetic demo callback request.'};const receipt=await requestProfileReview(c.token,c.id,command);expect(await requestProfileReview(c.token,c.id,command)).toEqual(receipt);d=await readBorrowerProfile(c.token,c.id);expect(d.state).toBe('ASSESSING');expect(d.editable).toBe(true);expect(d.receipt?.callback).toBe(true);
 expect((await q.query("SELECT count(*)::int AS n FROM borrower_help_requests WHERE application_id=$1",[c.id])).rows[0].n).toBe(1);expect((await q.query("SELECT count(*)::int AS n FROM fact_selections WHERE application_id=$1",[c.id])).rows[0].n).toBe(0);
 await saveFunding(c.token,c.id,{requestId:randomUUID(),expectedVersion:d.version,purpose:'Equipment',requestedAmount:'3100000',ccStatus:'UNKNOWN',affirmed:true});d=await readBorrowerProfile(c.token,c.id);expect(d.saved?.profile.funding?.limit).toBeNull();
 await expect(q.query('DELETE FROM borrower_profile_revisions WHERE application_id=$1',[c.id])).rejects.toThrow('Immutable history');
 await q.query("UPDATE applications SET state='CREDIT_APPROVED' WHERE id=$1",[c.id]);await expect(saveProfile(c.token,c.id,{requestId:randomUUID(),expectedVersion:d.version,pan:'ZZZPS0001D',gstin:'27ZZZPS0001D1Z5',businessName:'Shree Electricals',partnerPans:[],location:loc,affirmed:true})).rejects.toMatchObject({status:422});
 }finally{await q.end();}
});
test('Legacy name mismatches are non-blocking hints and technical failures stay with the review team',async()=>{
 const c=await borrowerCase(),q=await jobConnection();try{await profileFor(c.token,c.id);const doc=await uploadPdf(null,c.id,new File([await readFile('fixtures/shree-electricals/gst-summary.pdf')],'gst.pdf',{type:'application/pdf'}),randomUUID(),undefined,c.token,'GST');
 await q.query("UPDATE documents SET status='READY',extraction_status='MANUAL_REVIEW' WHERE id=$1",[doc.id]);
 const source=(await q.query('SELECT sha256 FROM documents WHERE id=$1',[doc.id])).rows[0];
 await q.query("INSERT INTO model_runs(id,case_id,document_id,model,mode,prompt_version,schema_version,input_hash,status,issue_code) VALUES($1,$2,$3,'test','replay','test',1,$4,'INVALID','ENTITY_MISMATCH')",[randomUUID(),c.id,doc.id,source.sha256]);
 let d=await readBorrowerProfile(c.token,c.id);expect(d.intake.issues).toEqual([]);expect(d.intake.warnings.length).toBe(1);const input={flow:'PROFILE_V2',requestId:randomUUID(),expectedVersion:d.version,confirmed:true,callbackRequested:false,phone:''};await requestProfileReview(c.token,c.id,input);
 await q.query("INSERT INTO model_runs(id,case_id,document_id,model,mode,prompt_version,schema_version,input_hash,status,issue_code) VALUES($1,$2,$3,'test','replay','test',1,$4,'ERROR','PROVIDER_UNAVAILABLE')",[randomUUID(),c.id,doc.id,source.sha256]);
 d=await readBorrowerProfile(c.token,c.id);expect(d.intake.issues).toEqual([]);expect(d.intake.needsTeamReview).toBe(true);
 await requestProfileReview(c.token,c.id,{...input,requestId:randomUUID(),expectedVersion:d.version});
 }finally{await q.end();}
});
test('Mobile profile geolocation denial falls back to manual address; funding and pending review resume',async({page,context})=>{
 const c=await borrowerCase();await context.addCookies([{name:'borrower',value:c.token,url:'http://127.0.0.1:3319',httpOnly:true,sameSite:'Lax'}]);await page.addInitScript(()=>{Object.defineProperty(navigator.geolocation,'getCurrentPosition',{value:(_success:unknown,error:()=>void)=>error()});});await page.setViewportSize({width:360,height:800});await page.goto('/borrower');
 await fillProfile(page);await page.getByText('Review or edit business profile',{exact:false}).click();await page.getByRole('button',{name:'Use my current location'}).click();await expect(page.getByRole('status').filter({hasText:'Location was not shared'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByLabel('I have reviewed my saved information').check();await page.getByRole('button',{name:'Send for analyst review',exact:true}).click();await expect(page.getByRole('heading',{name:'Your application is with our team'})).toBeVisible();await page.reload();await page.getByText('Review or edit business profile',{exact:false}).click();await expect(page.getByLabel('Firm / GST trade name')).toHaveValue('Shree Electricals');await page.screenshot({path:'/tmp/creditos-profile-mobile.png',fullPage:true});
});
test('Location is consented, case scoped and explicitly synthetic; incomplete profiles can ask for a callback',async()=>{
 const c=await borrowerCase();let d=await readBorrowerProfile(c.token,c.id);await expect(profileLookup(c.token,c.id,{action:'PAN',pan:'ZZZPS9999D',expectedVersion:d.version,requestId:randomUUID()})).rejects.toMatchObject({status:422});
 await profileLookup(c.token,c.id,{action:'PAN',pan:'ZZZPS0001D',expectedVersion:d.version,requestId:randomUUID()});
 await expect(suggestLocation(c.token,c.id,{gstin:'27ZZZPS0001D1Z5',latitude:19,longitude:73,accuracy:10,consent:false})).rejects.toThrow();const result=await suggestLocation(c.token,c.id,{gstin:'27ZZZPS0001D1Z5',latitude:19,longitude:73,accuracy:10,consent:true});expect(result.mode).toBe('STUB_ADDRESS');expect(result.latitude).toBe(19);
 d=await readBorrowerProfile(c.token,c.id);expect(d.saved?.profile.location).toBeUndefined();await expect(requestProfileReview(c.token,c.id,{flow:'PROFILE_V2',requestId:randomUUID(),expectedVersion:d.version,confirmed:true,callbackRequested:false,phone:''})).rejects.toMatchObject({status:422});await requestProfileReview(c.token,c.id,{flow:'PROFILE_V2',requestId:randomUUID(),expectedVersion:d.version,confirmed:true,callbackRequested:true,phone:''});expect((await readBorrowerProfile(c.token,c.id)).state).toBe('ONBOARDING');
});
test('Two-month banking is a borrower-visible intake issue; received documents still permit review with a callback',async()=>{
 const {processDocumentJob}=await import('../../src/workflows/document-jobs');const {processExtractionJob}=await import('../../src/workflows/extraction-jobs');const {fixtureOutput}=await import('../helpers/pdf-output');
 const c=await borrowerCase(),q=await jobConnection();try{await profileFor(c.token,c.id);const file='fixtures/shree-electricals/bank-demo-two-months.pdf',doc=await uploadPdf(null,c.id,new File([await readFile(file)],'bank.pdf',{type:'application/pdf'}),randomUUID(),undefined,c.token,'BANK');
 const inspect=(await q.query("UPDATE jobs SET status='RUNNING',lease_token=$2,lease_until=now()+interval '60 seconds',attempt=1 WHERE type='document.inspect' AND payload->>'documentId'=$1 RETURNING *",[doc.id,randomUUID()])).rows[0];await processDocumentJob(inspect,async()=>{});
 const extract=(await q.query("UPDATE jobs SET status='RUNNING',lease_token=$2,lease_until=now()+interval '60 seconds',attempt=1 WHERE type='document.extract' AND payload->>'documentId'=$1 RETURNING *",[doc.id,randomUUID()])).rows[0];await processExtractionJob(extract,async()=>({raw:await fixtureOutput(file),providerId:null}));
 const d=await readBorrowerProfile(c.token,c.id);expect(d.intake.bankMonths).toBe(2);expect(d.intake.issues.map(i=>i.code)).toContain('BANK_COVERAGE_SHORT');expect(d.bankSummaries[0].months.length).toBe(2);const request={flow:'PROFILE_V2',requestId:randomUUID(),expectedVersion:d.version,confirmed:true,callbackRequested:false,phone:''};await expect(requestProfileReview(c.token,c.id,request)).rejects.toMatchObject({status:422});await requestProfileReview(c.token,c.id,{...request,callbackRequested:true});
 }finally{await q.end();}
});
test('Granted location populates editable synthetic address and retains consented coordinates after save',async({page,context})=>{
 const c=await borrowerCase();await context.grantPermissions(['geolocation']);await context.setGeolocation({latitude:19.03,longitude:73.02,accuracy:30});await context.addCookies([{name:'borrower',value:c.token,url:'http://127.0.0.1:3319',httpOnly:true,sameSite:'Lax'}]);await page.goto('/borrower');await page.getByLabel('Business / proprietor PAN').fill('ZZZPS0001D');await page.getByRole('button',{name:'Look up demo PAN'}).click();await page.getByLabel('GST registration',{exact:true}).selectOption('27ZZZPS0001D1Z5');await page.getByRole('button',{name:'Use my current location'}).click();await expect(page.getByLabel('PIN code',{exact:true})).toHaveValue('400705');await page.getByLabel('Business address',{exact:true}).fill('Demo location address, edited by borrower');await page.getByRole('button',{name:'Save business profile & continue'}).click();await expect(page.getByLabel('Funding purpose',{exact:true})).toBeVisible();const d=await readBorrowerProfile(c.token,c.id);expect(d.saved?.profile.location).toMatchObject({latitude:19.03,longitude:73.02,source:'browser',consent:true,address:'Demo location address, edited by borrower'});await page.setViewportSize({width:1440,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'/tmp/creditos-profile-desktop.png',fullPage:true});
});
test('Source-supported name differences remain visible without blocking extraction',async()=>{
 const {processDocumentJob}=await import('../../src/workflows/document-jobs');const {processExtractionJob}=await import('../../src/workflows/extraction-jobs');const {fixtureOutput}=await import('../helpers/pdf-output');
 const c=await borrowerCase(),q=await jobConnection();try{await profileFor(c.token,c.id);const path='fixtures/shree-electricals/financials.pdf',doc=await uploadPdf(null,c.id,new File([await readFile(path)],'financials.pdf',{type:'application/pdf'}),randomUUID(),undefined,c.token,'FINANCIALS');
 const inspect=(await q.query("UPDATE jobs SET status='RUNNING',lease_token=$2,lease_until=now()+interval '60 seconds',attempt=1 WHERE type='document.inspect' AND payload->>'documentId'=$1 RETURNING *",[doc.id,randomUUID()])).rows[0];await processDocumentJob(inspect,async()=>{});
 const extract=(await q.query("UPDATE jobs SET status='RUNNING',lease_token=$2,lease_until=now()+interval '60 seconds',attempt=1 WHERE type='document.extract' AND payload->>'documentId'=$1 RETURNING *",[doc.id,randomUUID()])).rows[0];await processExtractionJob(extract,async()=>{await profileFor(c.token,c.id,'ZZZCS0002D');return {raw:await fixtureOutput(path),providerId:null};});
 expect(await database().facts.count({where:{application_id:c.id,origin:'EXTRACTED'}})).toBeGreaterThan(0);const data=await readBorrowerProfile(c.token,c.id);expect(data.intake.issues).toEqual([]);expect(data.intake.warnings[0].message).toContain('not an exact match');expect(data.intake.documents[0].extraction_status).toBe('PARSED');
 }finally{await q.end();}
});
