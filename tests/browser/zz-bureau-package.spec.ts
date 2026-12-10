import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { borrowerCase } from "../helpers/borrower-case";
import { profileFor } from "../helpers/profile";
import { readyCreditCase, replayNarrative } from "../helpers/credit-case";
import { createBureauPolicyDraft } from "../../src/domain/bureau/lender-drafts";
import { lenderCatalog, publishLenderDraft, saveLenderDraft } from "../../src/domain/lender-catalog/service";
import { catalogMatches } from "../../src/domain/lender-catalog/matches";
import { borrowerBureau, changeBureauConsent, requestMockBureau, staffBureau } from "../../src/domain/bureau/service";
import { claimMockBureau, processMockBureau } from "../../src/domain/bureau/jobs";
import { reviewMockBureau } from "../../src/domain/bureau/review";
import { approveLenderCredit, changeLenderPackage, generateLenderCam, listLenderPackages, readLenderCam } from "../../src/domain/lender-packages/service";
import { claimLenderSend, processLenderSend } from "../../src/domain/lender-packages/jobs";
import { jobConnection } from "../../src/workflows/document-jobs";
import { pdfPages } from "../../src/adapters/pdf-pages";
import { database } from "../../src/server/db";

test("bureau versions bind the CAM, exact consent and unsent dispatch while preserving sent history", async ({page},info)=>{
  test.skip(process.env.MOCK_BUREAU!=="true" || process.env.LENDER_V2!=="true" || !process.env.LENDER_BANK_A_TEST_RECIPIENT ||
    !process.env.LENDER_NBFC_B_TEST_RECIPIENT,"Enable isolated mock bureau and lender test recipients.");
  test.setTimeout(90_000);
  const c=await borrowerCase();
  await profileFor(c.token,c.id);
  const ready=await readyCreditCase(page,c.id),queue=await jobConnection();
  try {
    for (const lender of ["Fictional Bank A","Fictional NBFC B"]) {
      const versions=(await lenderCatalog(c.admin.id)).find(row=>row.lender_name===lender)?.versions ?? [];
      // Install this scenario's own published base. Earlier regression cases deliberately
      // publish failing rules, which the bureau revision must preserve when it extends them.
      const base=await saveLenderDraft(c.admin.id,{lender,expectedRevision:versions[0]?.revision??0,draft:{
        annualRate:"14",processingFee:"1",fixedFee:"0",tenorDays:180,tatDays:5,collateral:"inventory",
        purpose:"inventory",repayment:"bullet",documents:["FINANCIALS","BANK","GST"],
        rules:[{id:"BASE_VINTAGE",field:"vintage_years",op:"gte",values:["3"],type:"mandatory",
          evidence:"reviewed",reason:"Fictional minimum business vintage for the bureau package scenario."}],
      }});
      await publishLenderDraft(c.admin.id,{versionId:base.id,review:"Reviewed the scenario's non-bureau rules in isolated replay.",confirmed:true});
      const draft=await createBureauPolicyDraft(c.admin.id,lender,base.revision);
      await publishLenderDraft(c.admin.id,{versionId:draft.id,review:"Reviewed the current mock bureau policy for replay.",confirmed:true});
    }
    const before=await catalogMatches(ready.analyst.id,c.id);
    expect(before.every(match=>match.rules.some(rule=>rule.rule.field==="consumer_score"&&rule.outcome==="UNKNOWN"))).toBe(true);
    const business={subject:"SYN-BIZ-01",type:"COMMERCIAL"},person={subject:"SYN-PROP-01",type:"CONSUMER"};
    const consent=async(subject:object,granted:boolean)=>changeBureauConsent(c.token,c.id,{...subject,granted,confirmed:true,allowDisclosure:granted,
      requestId:randomUUID(),expectedVersion:(await borrowerBureau(c.token,c.id)).version});
    for (const subject of [business,person]) {
      const {consentId}=await consent(subject,true);
      await requestMockBureau(ready.analyst.id,c.id,{...subject,consentId,scenario:"STANDARD",requestId:randomUUID(),expectedVersion:(await ready.state()).version});
      await queue.query("UPDATE jobs SET run_after=now() WHERE type='bureau.mock.fetch' AND status='PENDING'");
      await processMockBureau(await claimMockBureau(queue));
      const report=(await staffBureau(ready.analyst.id,c.id)).subjects.find(row=>row.key===subject.subject)!;
      await reviewMockBureau(ready.analyst.id,c.id,{action:"REVIEW",disposition:"REVIEWED",reportId:report.reportId,
        requestId:randomUUID(),expectedVersion:(await ready.state()).version,reason:"Reviewed the synthetic report and bound its source evidence."});
    }
    await page.goto("/applications/"+c.id+"/bureau");
    await expect(page.getByRole("heading",{name:"Bureau review"})).toBeVisible();
    for (const width of [390,1440]) {
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await page.screenshot({path:info.outputPath(`bureau-${width}.png`)});
    }
    const matches=await catalogMatches(ready.analyst.id,c.id);
    expect(matches).toHaveLength(2);
    expect(matches.map(match=>({status:match.status,base:match.rules.find(rule=>rule.rule.id==="BASE_VINTAGE")?.outcome})))
      .toEqual([{status:"Rules satisfied for review",base:"PASS"},{status:"Rules satisfied for review",base:"PASS"}]);
    expect(matches.find(match=>match.lender==="Fictional NBFC B")!.rules.find(rule=>rule.rule.field==="commercial_rank"))
      .toMatchObject({observed:"4",outcome:"PASS"});
    const packages=[];
    for (const match of matches) {
      const approved=await approveLenderCredit(ready.analyst.id,c.id,{publication:match.id,basis:match.basis,requestId:randomUUID(),
        confirmed:true,repaymentReview:"The synthetic repayment and recovery schedule was reviewed independently."});
      await generateLenderCam(ready.analyst.id,c.id,approved.id,async()=>({raw:replayNarrative(),providerId:null}));
      const bytes=await readLenderCam(ready.analyst.id,c.id,approved.id);
      const text=(await pdfPages(bytes)).join("\n");
      expect(text).toContain("Synthetic bureau observations");
      expect(text).toContain("Consumer report");
      expect(text).toContain("Commercial report");
      packages.push((await listLenderPackages(ready.analyst.id,c.id)).find(row=>row.id===approved.id)!);
    }
    const sent=packages.find(row=>row.lender_name==="Fictional Bank A")!;
    const act=async(action:string,extra:object={})=>changeLenderPackage(ready.analyst.id,c.id,{packageId:sent.id,action,sha256:sent.sha256,
      requestId:randomUUID(),confirmed:true,...extra});
    await act("CONSENT",{granted:true,note:"Simulated sharing consent for this exact CAM and fictional test recipient."});
    await act("APPROVE_CAM");
    await act("SEND");
    await processLenderSend(await claimLenderSend(queue),async input=>({mode:"replay",providerId:"bureau-test-"+input.submissionId}));
    await consent(person,false);
    const history=await listLenderPackages(ready.analyst.id,c.id);
    expect(history.find(row=>row.id===sent.id)).toMatchObject({status:"REPLAY_ACCEPTED",sha256:sent.sha256});
    expect(history.find(row=>row.lender_name==="Fictional NBFC B")?.status).toBe("CANCELLED");
    await expect(readLenderCam(ready.analyst.id,c.id,sent.id)).rejects.toMatchObject({status:409});
    expect(await database().manual_tasks.count({where:{application_id:c.id,kind:"BUREAU_AMENDMENT_REVIEW"}})).toBe(1);
  } finally { await queue.end(); await database().$disconnect(); }
});
