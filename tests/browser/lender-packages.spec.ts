import { test,expect } from "@playwright/test";
import { createHash,randomUUID } from "node:crypto";
import { readyCreditCase,replayNarrative } from "../helpers/credit-case";
import { database } from "../../src/server/db";
import { jobConnection } from "../../src/workflows/document-jobs";
import { catalogMatches } from "../../src/domain/lender-catalog/matches";
import { lenderCatalog,saveLenderDraft,publishLenderDraft } from "../../src/domain/lender-catalog/service";
import { approveLenderCredit,generateLenderCam,changeLenderPackage,listLenderPackages } from "../../src/domain/lender-packages/service";
import { claimLenderSend,processLenderSend } from "../../src/domain/lender-packages/jobs";
import { pdfPages } from "../../src/adapters/pdf-pages";

test.afterAll(async()=>{await database().$disconnect();});

test("two lender CAMs require separate credit, consent and approval; delivery stays lender-specific",async({page,request})=>{
  test.skip(process.env.LENDER_V2!=="true"||!process.env.LENDER_BANK_A_TEST_RECIPIENT||!process.env.LENDER_NBFC_B_TEST_RECIPIENT,
    "Use isolated synthetic test recipients.");
  test.setTimeout(90000);
  const c=await readyCreditCase(page), q=await jobConnection();
  const draft={annualRate:"14",processingFee:"1",fixedFee:"0",tenorDays:180,tatDays:5,collateral:"inventory",purpose:"inventory",
    repayment:"bullet",documents:["FINANCIALS","BANK","GST"],rules:[
      {id:"R1",field:"vintage_years",op:"gte",values:["3"],type:"mandatory",evidence:"reviewed",reason:"Synthetic minimum experience threshold"},
    ]};
  async function publish(lender:string,rate="14") {
    const product=(await lenderCatalog(c.admin.id)).find(row=>row.lender_name===lender);
    const version=await saveLenderDraft(c.admin.id,{lender,expectedRevision:product?.versions[0]?.revision??0,draft:{...draft,annualRate:rate}});
    await publishLenderDraft(c.admin.id,{versionId:version.id,review:"Reviewed synthetic rules, terms and preferred products.",confirmed:true});
  }
  try {
    await publish("Fictional Bank A");
    await publish("Fictional NBFC B","16");
    if (process.env.INTELLIGENCE_02A === "true") {
      await page.goto("/applications/" + c.id);
      await page.getByText("Prospective lender document requirements", {exact:true}).click();
      await expect(page.getByText(/Financial statements · Reviewed evidence available/)).toHaveCount(1);
      await expect(page.getByText(/Financial statements · Reviewed evidence available/))
        .toContainText("Fictional Bank A, Fictional NBFC B");
    }
    const initial = await c.state();
    const matches=await catalogMatches(c.analyst.id,c.id);
    expect(matches).toHaveLength(2);
    expect(matches.map(match=>match.status)).toEqual(["Rules satisfied for review","Rules satisfied for review"]);
    await page.goto("/applications/"+c.id+"/policy");
    await expect(page.getByRole("table",{name:"Comparable lender costs"}).getByRole("row")).toHaveCount(3);
    const packages=[];
    for(const match of matches){
      const approval={requestId:randomUUID(),publication:match.id,basis:match.basis,
        confirmed:true,repaymentReview:"The analyst reviewed synthetic recovery timing, financing costs and repayment."};
      await expect(approveLenderCredit(c.admin.id,c.id,approval)).rejects.toMatchObject({status:404});
      const packageRow=await approveLenderCredit(c.analyst.id,c.id,approval);
      await generateLenderCam(c.analyst.id,c.id,packageRow.id,async()=>({raw:replayNarrative(),providerId:null}));
      const saved=(await listLenderPackages(c.analyst.id,c.id)).find(row=>row.id===packageRow.id)!;
      const url=`/api/applications/${c.id}/lender-packages/${packageRow.id}`;
      expect((await request.get(url)).status()).toBe(401);
      const response=await page.request.get(url);
      expect(response.status()).toBe(200);
      const bytes=await response.body();
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(saved.sha256);
      const text=(await pdfPages(bytes)).join("\n");
      expect(text).toContain(match.lender);
      expect(text).toContain("Processing fee");
      packages.push(saved);
    }
    const bank=packages.find(row=>row.lender_name==="Fictional Bank A")!;
    const nbfc=packages.find(row=>row.lender_name==="Fictional NBFC B")!;
    expect(bank.sha256).not.toBe(nbfc.sha256);
    async function action(row:typeof bank, action:string, extra:object={}) {
      return changeLenderPackage(c.analyst.id,c.id,{packageId:row.id,sha256:row.sha256,requestId:randomUUID(),confirmed:true,action,...extra});
    }
    await expect(action(bank,"APPROVE_CAM")).rejects.toMatchObject({status:422});
    await expect(action(bank,"SEND")).rejects.toMatchObject({status:409});
    await expect(action(bank,"CONSENT",{sha256:nbfc.sha256,granted:true,note:"Synthetic authorization for an incorrect attachment."})).rejects.toMatchObject({status:409});
    await action(bank,"CONSENT",{granted:true,note:"Verified consent to share Bank A's exact CAM with its synthetic recipient."});
    await expect(action(nbfc,"APPROVE_CAM")).rejects.toMatchObject({status:422});
    await action(bank,"APPROVE_CAM");
    await action(bank,"SEND");
    await expect(action(bank,"SEND")).rejects.toMatchObject({status:409});
    const first=await claimLenderSend(q);
    let invoked=0;
    const adapter:Parameters<typeof processLenderSend>[1]=async input=>{
      invoked++;
      expect(input.recipient).toBe(process.env.LENDER_BANK_A_TEST_RECIPIENT);
      expect(input.sha256).toBe(bank.sha256);
      expect(input.mode).toBe("replay");
      return {mode:"replay",providerId:"test-"+input.submissionId};
    };
    await processLenderSend(first,adapter);
    await processLenderSend(first,adapter);
    expect(invoked).toBe(1);
    const results=await listLenderPackages(c.analyst.id,c.id);
    expect(results.find(row=>row.id===bank.id)?.status).toBe("REPLAY_ACCEPTED");
    expect(results.find(row=>row.id===nbfc.id)?.status).toBe("CAM_DRAFT");
    await action(nbfc,"CONSENT",{granted:true,note:"Verified consent to share NBFC B's exact CAM with its synthetic recipient."});
    await action(nbfc,"APPROVE_CAM");
    await action(nbfc,"SEND");
    const second=await claimLenderSend(q);
    await publish("Fictional NBFC B","17");
    await processLenderSend(second,adapter);
    expect(invoked).toBe(1);
    const final=await listLenderPackages(c.analyst.id,c.id);
    expect(final.find(row=>row.id===bank.id)?.status).toBe("REPLAY_ACCEPTED");
    expect(final.find(row=>row.id===nbfc.id)?.status).toBe("CANCELLED");
    expect((await c.state()).version).toBe(initial.version);
    expect((await c.state()).current_cam_id).toBe(initial.current_cam_id);
    const next=(await catalogMatches(c.analyst.id,c.id)).find(row=>row.lender==="Fictional NBFC B")!;
    const revised=await approveLenderCredit(c.analyst.id,c.id,{
      requestId:randomUUID(),publication:next.id,basis:next.basis,confirmed:true,
      repaymentReview:"Reviewed the revised NBFC B terms against synthetic repayment and recovery evidence.",
    });
    await generateLenderCam(c.analyst.id,c.id,revised.id,async()=>({raw:replayNarrative(),providerId:null}));
    const fresh=(await listLenderPackages(c.analyst.id,c.id)).find(row=>row.id===revised.id)!;
    await action(fresh,"CONSENT",{granted:true,note:"Verified exact sharing consent for the new NBFC B policy and CAM."});
    await action(fresh,"APPROVE_CAM");
    await action(fresh,"SEND");
    await processLenderSend(await claimLenderSend(q),async input=>{
      expect(input.recipient).toBe(process.env.LENDER_NBFC_B_TEST_RECIPIENT);
      expect(input.sha256).toBe(fresh.sha256);
      expect(input.mode).toBe("replay");
      return {mode:"replay",providerId:"test-"+input.submissionId};
    });
    const sent=await listLenderPackages(c.analyst.id,c.id);
    expect(sent.filter(row=>row.status==="REPLAY_ACCEPTED")).toHaveLength(2);
    expect(sent.find(row=>row.id===bank.id)?.provider_message_id).toBe(results.find(row=>row.id===bank.id)?.provider_message_id);
    expect((await c.state()).version).toBe(initial.version);
    expect(await database().submissions.count({where:{application_id:c.id}})).toBe(0);
    await page.reload();
    await expect(page.getByText(/REPLAY ACCEPTED/)).toHaveCount(2);
    await page.locator("section").filter({has:page.getByRole("heading",{name:"Independent lender packages",exact:true})}).last().screenshot({path:"/tmp/creditos-lender-packages.png"});
  } finally {await q.end();}
});
