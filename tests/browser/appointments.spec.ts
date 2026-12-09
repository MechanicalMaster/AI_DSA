import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { borrowerCase } from "../helpers/borrower-case";
import { database } from "../../src/server/db";
import { indiaLocal } from "../../src/domain/meetings/time";
import { borrowerAppointments, changeAppointment, requestAppointment, staffAppointments } from "../../src/domain/appointments/service";

test.afterAll(async () => { await database().$disconnect(); });

test("borrower request, admin assignment and restricted field lifecycle share one case", async ({page,context,browser}) => {
  test.skip(process.env.FIELD_COPILOT !== "true" || !process.env.FIELD_PASSWORD,"Enable the test field workspace.");
  const borrower = await borrowerCase(), other = await borrowerCase();
  const field = await database().user.create({data:{authSubject:"demo-field",role:"FIELD_EXECUTIVE",tenantId:borrower.admin.tenantId}});
  const unassigned = await database().user.create({data:{authSubject:"field-"+randomUUID(),role:"FIELD_EXECUTIVE",tenantId:borrower.admin.tenantId}});
  const start = indiaLocal(new Date(Date.now()+24*3600000)), end = indiaLocal(new Date(Date.now()+25*3600000));
  await context.addCookies([{name:"borrower",value:borrower.token,url:"http://127.0.0.1:3319",httpOnly:true}]);
  await page.setViewportSize({width:390,height:850});
  await page.goto("/borrower");
  const panel = page.getByRole("region",{name:"Appointments"});
  await panel.getByLabel("Preferred date and time (IST)").fill(start);
  await panel.getByLabel("What would you like to discuss?").fill("Discuss synthetic working capital needs.");
  await panel.getByRole("button",{name:"Request appointment"}).click();
  await expect(panel.getByText(/Field visit · requested/)).toBeVisible();
  const visit = (await borrowerAppointments(borrower.token,borrower.id))[0];
  expect(await staffAppointments(unassigned.id)).toMatchObject({rows:[]});
  await expect(borrowerAppointments(other.token,borrower.id)).rejects.toMatchObject({status:404});

  const admin = await browser.newPage();
  await admin.goto("/");
  await admin.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
  await admin.getByRole("button",{name:"Sign in"}).click();
  await admin.getByRole("link",{name:"Appointments",exact:true}).click();
  await admin.getByLabel("Field executive").selectOption(field.id);
  await admin.getByRole("button",{name:"Schedule appointment"}).click();
  await expect(admin.getByText(/Scheduled .* IST to/)).toBeVisible();
  await admin.close();
  const overlap = await requestAppointment(other.token,other.id,{requestId:randomUUID(),kind:"CALLBACK",preferred:start,note:"Synthetic callback request."});
  await expect(changeAppointment(borrower.admin.id,{
    action:"SCHEDULE",id:overlap.id,requestId:randomUUID(),version:1,assignee:field.id,start,end,
  })).rejects.toMatchObject({status:409});
  await expect(changeAppointment(unassigned.id,{
    action:"START",id:visit.id,requestId:randomUUID(),version:2,note:"Unauthorized test operation.",
  })).rejects.toMatchObject({status:404});

  const fieldPage = await browser.newPage({ viewport:{ width:390,height:850 } });
  await fieldPage.goto("/");
  await fieldPage.getByLabel("Account").selectOption("demo-field");
  await fieldPage.getByLabel("Password").fill(process.env.FIELD_PASSWORD!);
  await fieldPage.getByRole("button",{name:"Sign in"}).click();
  await expect(fieldPage).toHaveURL(/\/appointments$/);
  if (process.env.INTELLIGENCE_02A === "true") {
    await fieldPage.getByText("Application progress", {exact:true}).click();
    await expect(fieldPage.getByText("0 of 6 required items captured · 0 reviewed")).toBeVisible();
    await expect(fieldPage.getByText("Can you confirm your business details?")).toBeVisible();
    await expect(fieldPage.getByText("Prospective lender document requirements")).toHaveCount(0);
  }
  await fieldPage.getByLabel("Visit note").fill("Executive arrived at the synthetic visit.");
  await fieldPage.getByRole("button",{name:"Start appointment"}).click();
  await expect(fieldPage.getByRole("button",{name:"Save note"})).toBeVisible();
  await fieldPage.getByLabel("Visit note").fill("Borrower discussed inventory finance during the field visit.");
  await fieldPage.getByRole("button",{name:"Save note"}).click();
  await expect(fieldPage.getByText(/Borrower discussed inventory finance/)).toBeVisible();
  expect(await fieldPage.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await fieldPage.screenshot({path:"/tmp/creditos-r02-field-mobile.png",fullPage:true});
  await fieldPage.setViewportSize({width:1440,height:1000});
  await fieldPage.screenshot({path:"/tmp/creditos-r02-field-desktop.png",fullPage:true});
  await fieldPage.getByLabel("Visit note").fill("The executive completed this synthetic visit.");
  await fieldPage.getByRole("button",{name:"Complete appointment"}).click();
  await expect(fieldPage.getByText("COMPLETED",{exact:true})).toBeVisible();
  await fieldPage.goto("/applications/"+borrower.id);
  await expect(fieldPage.getByRole("heading",{name:"Staff sign-in"})).toBeVisible();
  await fieldPage.close();

  await panel.getByRole("button",{name:"Refresh appointments"}).click();
  await expect(panel.getByText(/Field visit · completed/)).toBeVisible();
  await expect(panel.getByText(/Borrower discussed inventory finance/)).toHaveCount(0);
});
