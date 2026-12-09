import { test,expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { database } from "../../src/server/db";
import { createCase } from "../../src/domain/applications/cases";
import { uploadPdf } from "../../src/domain/documents/upload";
import { selectFact } from "../../src/domain/facts/select";
import { jobConnection,claimDocumentJob,processDocumentJob } from "../../src/workflows/document-jobs";
import { claimExtractionJob,processExtractionJob } from "../../src/workflows/extraction-jobs";
import { fixtureOutput } from "../helpers/pdf-output";
import { claimFinancialJob,processFinancialJob } from "../../src/domain/financials/snapshots";
import { lenderCatalog, saveLenderDraft, publishLenderDraft } from "../../src/domain/lender-catalog/service";
import { catalogMatches } from "../../src/domain/lender-catalog/matches";
import { reviewDeviation } from "../../src/domain/lender-catalog/deviations";
import { seedPolicy } from "../../src/domain/policy/store";

test.afterAll(async()=>{await database().$disconnect();});
test("A13 persists five source-backed policy rules, unknowns and hard-failure HOLD",async({page})=>{
  test.setTimeout(60000);
  const db=database(),queue=await jobConnection();
  const admin=await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}});
  const analyst=await db.user.findUniqueOrThrow({where:{authSubject:"demo-analyst"}});
  const id=await createCase(admin.id,{requestId:randomUUID(),name:"Shree Electricals"});
  const drain=async()=>{for(let job=await claimFinancialJob(queue);job;job=await claimFinancialJob(queue)) await processFinancialJob(job);};
  const evaluation=async()=> (await queue.query(`SELECT e.* FROM evaluations e JOIN applications a ON a.current_analysis_id=e.analysis_id WHERE a.id=$1`,[id])).rows[0];
  try {
    await seedPolicy();await seedPolicy();
    expect((await queue.query("SELECT count(*) FROM policies")).rows[0].count).toBe("1");
    for(let job=await claimDocumentJob(queue);job;job=await claimDocumentJob(queue)) await processDocumentJob(job,async()=>{});
    for(let job=await claimExtractionJob(queue);job;job=await claimExtractionJob(queue)) await processExtractionJob(job,async()=>({raw:null,providerId:null}));
    await drain();
    const bytes=await readFile("fixtures/shree-electricals/financials.pdf");
    await uploadPdf(admin.id,id,new File([bytes],"financials.pdf",{type:"application/pdf"}),randomUUID());
    await processDocumentJob(await claimDocumentJob(queue),async()=>{});
    await processExtractionJob(await claimExtractionJob(queue),async()=>({raw:await fixtureOutput("fixtures/shree-electricals/financials.pdf"),providerId:null}));
    await queue.query("UPDATE applications SET analyst_id=$1 WHERE id=$2",[analyst.id,id]);
    const facts=await db.facts.findMany({where:{application_id:id,origin:"EXTRACTED"}});
    for(const fact of facts.filter(f=>f.key!=="vintage_years")) await selectFact(analyst.id,id,fact.id,(await db.applications.findUniqueOrThrow({where:{id}})).version);
    await drain();
    const unknown=await evaluation();
    expect(unknown.decision).toBe("UNKNOWN");
    expect(unknown.results_json.results.find((r:{id:string})=>r.id==="R1").result).toBe("UNKNOWN");
    const vintage=facts.find(f=>f.key==="vintage_years")!;
    await selectFact(analyst.id,id,vintage.id,(await db.applications.findUniqueOrThrow({where:{id}})).version);
    await drain();
    const passed=await evaluation();
    expect(passed.decision).toBe("PASS");expect(passed.results_json.results).toHaveLength(5);
    expect(passed.results_json.results.every((r:{result:string;sources:unknown[]})=>r.result==="PASS"&&r.sources.length>0)).toBe(true);
    await expect(queue.query("UPDATE evaluations SET decision='FAIL' WHERE id=$1",[passed.id])).rejects.toThrow("Immutable history");
    await page.goto("/");await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
    await page.getByRole("button",{name:"Sign in"}).click();
    await expect(page).toHaveURL(/\/applications$/);
    await page.goto("/applications/"+id+"/policy");
    await expect(page.getByRole("heading",{name:"All five hard rules pass"})).toBeVisible();
    await expect(page.getByRole("table",{name:"Lender policy hard rules"}).getByRole("row")).toHaveCount(6);
    await page.screenshot({path:"/tmp/creditos-t08-policy.png",fullPage:true});
    for (const width of [390, 360]) {
      await page.setViewportSize({width,height:844});
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    const matrix = page.getByRole("region",{name:"Lender policy hard rules"});
    await matrix.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => matrix.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    const trigger = matrix.getByRole("button",{name:/View evidence for R1/});
    await trigger.focus();
    await page.keyboard.press("Enter");
    const drawer = page.getByRole("dialog",{name:/R1/});
    await expect(drawer.getByRole("link",{name:/page/}).first()).toBeVisible();
    await expect(drawer.getByRole("button",{name:"Close evidence"})).toBeFocused();
    await page.screenshot({path:"/tmp/creditos-r02-evidence-mobile.png"});
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.setViewportSize({width:1440,height:1000});
    await trigger.click();
    await expect(drawer).toBeVisible();
    await page.screenshot({path:"/tmp/creditos-r02-evidence-desktop.png"});
    await drawer.getByRole("button",{name:"Close evidence"}).click();

    if (process.env.LENDER_V2==="true") {
      const bank=(await lenderCatalog(admin.id)).find(row=>row.lender_name==="Fictional Bank A")!;
      const draft=await saveLenderDraft(admin.id,{lender:bank.lender_name,expectedRevision:bank.versions[0].revision,draft:{
        annualRate:"14",processingFee:"1",fixedFee:"0",tenorDays:180,tatDays:5,collateral:"inventory",purpose:"inventory",repayment:"bullet",
        documents:[],rules:[
          {id:"D1",field:"debt_equity",op:"lte",values:["1"],type:"deviable",evidence:"reviewed",reason:"Synthetic reviewed leverage"},
          {id:"H1",field:"vintage_years",op:"gte",values:["90"],type:"mandatory",evidence:"reviewed",reason:"Synthetic hard threshold"},
        ],
      }});
      await publishLenderDraft(admin.id,{versionId:draft.id,review:"Reviewed synthetic rules for the deviation gate.",confirmed:true});
      const preview=(await catalogMatches(analyst.id,id!)).find(match=>match.id===draft.id)!;
      const leverage=preview.rules.find(row=>row.rule.id==="D1")!,hard=preview.rules.find(row=>row.rule.id==="H1")!;
      expect(leverage.outcome).toBe("DEVIATION");
      expect(hard.outcome).toBe("FAIL");
      const review={requestId:randomUUID(),publication:preview.id,basis:preview.basis,ruleId:leverage.rule.id,
        reason:"Reviewed the cited leverage figure for this exception request.",disposition:"ACCEPT_EXCEPTION_REQUEST",
        evidence:leverage.sources[0].evidenceId,expectedVersion:preview.version};
      await expect(reviewDeviation(admin.id,id!,review)).rejects.toMatchObject({status:404});
      await expect(reviewDeviation(analyst.id,id!,{...review,basis:"0".repeat(64)})).rejects.toMatchObject({status:409});
      await expect(reviewDeviation(analyst.id,id!,{...review,evidence:randomUUID()})).rejects.toMatchObject({status:422});
      await expect(reviewDeviation(analyst.id,id!,{...review,ruleId:hard.rule.id,evidence:hard.sources[0].evidenceId})).rejects.toMatchObject({status:422});
      await reviewDeviation(analyst.id,id!,review);
      await reviewDeviation(analyst.id,id!,review);
      const updated=(await catalogMatches(analyst.id,id!)).find(match=>match.id===draft.id)!;
      expect(updated.status).toBe("Mandatory rule failed");
      expect(updated.rules.find(row=>row.rule.id==="D1")?.decision.disposition).toBe(review.disposition);
      expect(await db.approvals.count({where:{application_id:id!}})).toBe(0);
    }

    const { PDFDocument,StandardFonts }=await import("pdf-lib");
    const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
    pdf.addPage().drawText("Shree Electricals FY26 Revenue 10000000 INR",{x:30,y:700,font,size:12});
    const original=await db.documents.findFirstOrThrow({where:{application_id:id,type:"FINANCIALS"}});
    await uploadPdf(admin.id,id,new File([new Uint8Array(await pdf.save())],"revision.pdf",{type:"application/pdf"}),randomUUID(),original.id);
    await processDocumentJob(await claimDocumentJob(queue),async()=>{});
    await processExtractionJob(await claimExtractionJob(queue),async()=>({raw:{docType:"FINANCIALS",entity:"Shree Electricals",period:"FY26",currency:"INR",fields:[{key:"revenue",period:"FY26",value:"10000000",unit:"INR",page:1,quote:"Revenue 10000000",confidence:0.99}],issues:[]},providerId:null}));
    const revision=await db.facts.findFirstOrThrow({where:{application_id:id,origin:"EXTRACTED",evidence:{document_id:{not:original.id}},key:"revenue"}});
    await selectFact(analyst.id,id,revision.id,(await db.applications.findUniqueOrThrow({where:{id}})).version);
    await drain();
    const failed=await evaluation();
    expect(failed.decision).toBe("FAIL");
    expect(failed.results_json.results.find((r:{id:string})=>r.id==="R2").result).toBe("FAIL");
    expect((await db.applications.findUniqueOrThrow({where:{id}})).state).toBe("HOLD");
    expect((await queue.query("SELECT decision FROM evaluations WHERE id=$1",[passed.id])).rows[0].decision).toBe("PASS");
  } finally {await queue.end();}
});
