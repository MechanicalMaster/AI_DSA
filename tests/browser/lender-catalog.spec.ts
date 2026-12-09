import { test,expect } from "@playwright/test";
import { createCase } from "../../src/domain/applications/cases";
import { randomUUID } from "node:crypto";
import { database } from "../../src/server/db";
import { jobConnection } from "../../src/workflows/document-jobs";
import { lenderCatalog, saveLenderDraft, publishLenderDraft } from "../../src/domain/lender-catalog/service";

test.afterAll(async()=>{await database().$disconnect();});

test("catalog publication is explicit, versioned and isolated from legacy policy", async ({page})=>{
  test.skip(process.env.LENDER_V2!=="true","Enable the catalog for this test");
  const db = database();
  const admin = await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}});
  const analyst = await db.user.findUniqueOrThrow({where:{authSubject:"demo-analyst"}});
  const q = await jobConnection();
  try {
    const legacy = (await q.query("SELECT * FROM policies ORDER BY id")).rows;
    const draft = {
      annualRate:"14",processingFee:"1",fixedFee:"0",tenorDays:180,tatDays:5,collateral:"inventory",
      documents:["FINANCIALS"],rules:[{id:"R1",field:"vintage_years",op:"gte",values:["3"],type:"mandatory",evidence:"reviewed",reason:"Synthetic vintage minimum"}],
    };
    expect((await lenderCatalog(admin.id))[0].versions[0].payload.legacy).toBe(true);
    await expect(lenderCatalog(analyst.id)).rejects.toMatchObject({status:403});
    await expect(saveLenderDraft(admin.id,{lender:"Fictional NBFC B",expectedRevision:0,draft:{
      ...draft,rules:[{...draft.rules[0],field:"category",op:"between",values:["Retail","Wholesale"]}],
    }})).rejects.toThrow();

    await page.goto("/");
    await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
    await page.getByRole("button",{name:"Sign in"}).click();
    await page.getByRole("link",{name:"Lender catalog",exact:true}).click();
    await page.getByText("New draft for Fictional NBFC B",{exact:true}).click();
    const product = page.locator("section").filter({has:page.getByRole("heading",{name:"Fictional NBFC B",exact:true})});
    await product.getByLabel("Annual rate (%)",{exact:true}).fill("14");
    await product.getByLabel("Processing fee (%)",{exact:true}).fill("1");
    await product.getByLabel("Fixed fee (INR)").fill("0");
    await product.getByLabel("Tenor (days)").fill("180");
    await product.getByLabel("Indicative turnaround (days)").fill("5");
    await product.getByLabel("Threshold values").fill("3");
    await product.getByLabel("Reason",{exact:true}).fill("Synthetic vintage minimum");
    await product.getByRole("button",{name:"Save draft"}).click();
    await expect(product.getByText("No published policy",{exact:false})).toBeVisible();
    await product.getByLabel("Publication review note").fill("Reviewed fictional criteria against the demo scope.");
    await product.getByLabel("I reviewed this draft and want to publish it.").check();
    await product.getByRole("button",{name:"Publish revision 1"}).click();
    await expect(product.getByText("Published revision 1",{exact:false})).toBeVisible();
    await page.setViewportSize({width:390,height:850});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({path:"/tmp/creditos-r02-lenders-mobile.png"});
    await page.setViewportSize({width:1440,height:1000});
    await page.screenshot({path:"/tmp/creditos-r02-lenders-desktop.png"});
    const productData = (await lenderCatalog(admin.id)).find(row=>row.lender_name==="Fictional NBFC B")!;
    const second = await saveLenderDraft(admin.id,{lender:productData.lender_name,expectedRevision:1,draft:{...draft,annualRate:"15"}});
    const versions = (await lenderCatalog(admin.id)).find(row=>row.id===productData.id)!.versions;
    expect(versions[0]).toMatchObject({id:second.id,published:null});
    expect(versions[1].published).not.toBeNull();
    await expect(publishLenderDraft(analyst.id,{versionId:second.id,review:"Unauthorized publication attempt.",confirmed:true})).rejects.toMatchObject({status:403});
    await expect(q.query("UPDATE lender_catalog_versions SET revision=10 WHERE id=$1",[second.id])).rejects.toThrow("Immutable history");
    expect((await q.query("SELECT * FROM policies ORDER BY id")).rows).toEqual(legacy);
    const caseId = await createCase(admin.id,{requestId:randomUUID(),name:"Catalog preview check"});
    await page.goto("/applications/"+caseId+"/policy");
    const preview = page.getByRole("table",{name:"Fictional NBFC B preliminary rules"});
    await expect(preview.getByRole("cell",{name:/^UNKNOWN Synthetic vintage minimum/})).toBeVisible();
    await expect(page.getByText(/Evidence incomplete/)).toBeVisible();
    await expect(page.getByRole("heading",{name:"Fictional NBFC B · revision 1"})).toBeVisible();
    expect(await db.approvals.count({where:{application_id:caseId!}})).toBe(0);
  } finally { await q.end(); }
});
