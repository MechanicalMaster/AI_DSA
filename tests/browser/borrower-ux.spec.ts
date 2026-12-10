import { expect, test } from "@playwright/test";
import { fixtureOutput } from "../helpers/pdf-output";
import { randomUUID } from "node:crypto";
import { borrowerCase } from "../helpers/borrower-case";
import { profileFor } from "../helpers/profile";
import { readBorrowerProfile } from "../../src/domain/borrower-profile/service";
import { jobConnection, processDocumentJob } from "../../src/workflows/document-jobs";
import { processExtractionJob } from "../../src/workflows/extraction-jobs";
import { database } from "../../src/server/db";

test.beforeEach(() => {
  test.skip(process.env.BORROWER_UX_02 !== "true", "Requires the UX-02 replay configuration");
});
test.afterAll(async () => { await database().$disconnect(); });

test("borrower resumes the same financing draft and submits only after confirmation", async ({ page, context, baseURL }, testInfo) => {
  const { id, token } = await borrowerCase();
  await context.addCookies([{ name: "borrower", value: token, url: baseURL!, httpOnly: true }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/borrower");
  await expect(page.getByRole("heading", { name: "Let’s get your business growing." })).toBeVisible();
  await expect(page.getByText("Sandbox", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Business / proprietor PAN")).toHaveCount(0);

  const navigation = page.getByRole("navigation", { name: "Borrower workspace" });
  await page.getByRole("link", { name: "Tell us your funding goal" }).click();
  await page.getByRole("button", { name: "Buy inventory" }).click();
  await expect(page.getByRole("heading", { name: "How much do you need?" })).toBeVisible();
  await page.getByRole("button", { name: "₹25 lakh", exact: true }).click();
  await expect(page.getByText("₹25,00,000", { exact: true })).toBeVisible();
  await page.getByLabel("Amount in rupees").fill("3000000");
  await expect(page.getByText("Amount draft saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Amount in rupees")).toHaveValue("3000000");
  await page.getByRole("button", { name: "Continue with ₹30,00,000" }).click();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review your financing request" })).toBeVisible();
  await navigation.getByRole("link", { name: "Home" }).click();
  await expect(page.getByText("Inventory · Draft")).toBeVisible();
  await page.reload();
  await expect(page.getByText("₹30,00,000", { exact: true })).toBeVisible();
  expect((await readBorrowerProfile(token, id)).saved?.profile.funding).toBeUndefined();

  await navigation.getByRole("link", { name: "Assistant" }).click();
  await page.getByLabel("What would you like to know?").fill("What documents do I need?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("link", { name: "Go to this step" })).toBeVisible();
  await page.getByRole("link", { name: "Confirm your business" }).click();
  await page.getByLabel("Business / proprietor PAN").fill("ZZZPS0001D");
  await page.getByRole("button", { name: "Find business" }).click();
  await page.getByLabel("GST registration", { exact: true }).selectOption("27ZZZPS0001D1Z5");
  await expect(page.getByLabel("Business address")).not.toHaveValue("");
  await page.getByRole("button", { name: "Confirm business details" }).click();
  await expect(page.getByRole("button", { name: "Confirm financing request" })).toBeDisabled();
  await page.getByText("How much do you need?", { exact: true }).locator("..").getByRole("button", { name: "Change" }).click();
  await page.getByLabel("Amount in rupees").fill("3200000");
  await page.getByRole("button", { name: "Continue with ₹32,00,000" }).click();
  await page.getByLabel("I confirm these funding details.").check();
  await page.getByRole("button", { name: "Confirm financing request" }).click();
  await expect(page.getByRole("heading", { name: "Leave the paperwork to us." })).toBeVisible();
  expect((await readBorrowerProfile(token, id)).saved?.profile.funding).toMatchObject({ requestedAmount: "3200000.00" });
  await navigation.getByRole("link", { name: "Home" }).click();
  await expect(page.getByText("₹32,00,000", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: testInfo.outputPath("home-mobile.png"), fullPage: true, animations: "disabled", style: ".ux-nav { position: static }" });
  await page.setViewportSize({ width: 1440, height: 950 });
  expect(Math.abs(await page.locator(".ux-borrower").evaluate(el => el.getBoundingClientRect().left - (innerWidth - el.clientWidth) / 2))).toBeLessThan(2);
  await page.screenshot({ path: testInfo.outputPath("home-desktop.png"), fullPage: true, animations: "disabled", style: ".ux-nav { position: static }" });

  await page.goto("/borrower#review");
  await expect(page.getByRole("button", { name: "Submit application" })).toBeVisible();
  expect((await readBorrowerProfile(token, id)).receipt).toBeNull();
  await page.getByLabel("I have reviewed my saved information and want an analyst to review my case.").check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByRole("heading", { name: "We’ll take it from here" })).toBeVisible();
  expect((await readBorrowerProfile(token, id)).receipt).not.toBeNull();
});

test("one uncategorized drop zone shows actual extraction and evidence-linked prefill", async ({ page, context, baseURL }) => {
  test.setTimeout(60_000);
  const { id, token } = await borrowerCase();
  await profileFor(token, id);
  await context.addCookies([{ name: "borrower", value: token, url: baseURL!, httpOnly: true }]);
  await page.goto("/borrower#documents");
  const upload = page.waitForResponse(response => response.url().endsWith("/documents") && response.request().method() === "POST");
  await page.getByLabel("Business PDFs").setInputFiles([
    "fixtures/shree-electricals/financials.pdf",
    "fixtures/shree-electricals/bank-statement.pdf",
  ]);
  expect((await upload).status()).toBe(201);
  await expect(page.getByRole("button", { name: "Choose documents" })).toBeEnabled();
  await expect(page.getByText("0 of 3 ready")).toBeVisible();
  const documents = (await readBorrowerProfile(token, id)).intake.documents;
  expect(documents).toHaveLength(2);
  expect(documents.every(document => document.declared_type == null)).toBe(true);

  const queue = await jobConnection();
  try {
    async function lease(type: string, documentId: string) {
      return (await queue.query(`UPDATE jobs SET status='RUNNING',lease_token=$3,lease_until=now()+interval '60 seconds',attempt=1
        WHERE type=$1 AND payload->>'documentId'=$2 AND status='PENDING' RETURNING *`, [type, documentId, randomUUID()])).rows[0];
    }
    const fixtures = ["fixtures/shree-electricals/financials.pdf", "fixtures/shree-electricals/bank-statement.pdf"];
    for (const [index, document] of documents.entries()) {
      await processDocumentJob(await lease("document.inspect", document.id), async () => {});
      await processExtractionJob(await lease("document.extract", document.id),
        async () => ({ raw: await fixtureOutput(fixtures[index]), providerId: null }));
    }
  } finally {
    await queue.end();
  }

  await expect(page.getByText("2 of 3 ready")).toBeVisible({ timeout: 15000 });
  await expect(page.getByText("12 consecutive months found")).toBeVisible();
  await expect(page.getByText("Your uploaded files", { exact: true })).toBeVisible();
  await expect(page.getByText("financials.pdf", { exact: true })).toBeVisible();
  await expect(page.getByText(/Financial statements · \d+ details identified/)).toBeVisible();
  const current = await readBorrowerProfile(token, id);
  const amount = current.candidates.find(candidate => candidate.field === "requested_amount");
  expect(amount).toBeDefined();
  await page.getByRole("link", { name: "Review in financing" }).click();
  await page.getByRole("button", { name: "Buy inventory" }).click();
  await page.getByText(/suggestions? from your documents/).first().click();
  await page.getByRole("button", { name: "Use this value" }).first().click();
  await page.getByRole("button", { name: /Continue with/ }).click();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await page.getByLabel("I confirm these funding details.").check();
  await page.getByRole("button", { name: "Confirm financing request" }).click();
  await expect(page.getByRole("heading", { name: "Leave the paperwork to us." })).toBeVisible();
  const declared = await database().facts.findFirstOrThrow({ where: { application_id: id, key: "requested_amount", origin: "DECLARED" },
    orderBy: [{ created_at: "desc" }, { id: "desc" }] });
  expect(declared.evidence_id).not.toBeNull();
  expect(declared.value_json).toMatchObject({ value: amount!.value });
});

test("voice is available from the assistant and credit permissions stay subject-specific", async ({ page, context, baseURL }) => {
  test.skip(process.env.DIY_VOICE !== "true" || process.env.MOCK_BUREAU !== "true", "Requires voice and mock bureau");
  const { id, token } = await borrowerCase();
  await profileFor(token, id);
  await context.addCookies([{ name: "borrower", value: token, url: baseURL!, httpOnly: true }]);
  await page.goto("/borrower#assistant");
  await expect(page.getByRole("button", { name: "Record answer" })).toBeDisabled();
  await expect(page.getByLabel("Voice language")).toBeVisible();
  await page.getByRole("link", { name: "Profile", exact: true }).click();
  await page.getByRole("link", { name: "Manage credit history consent" }).click();
  await expect(page.getByRole("heading", { name: "Credit history consent" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Grant consumer permission" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Grant commercial permission" })).toBeVisible();
  await page.getByRole("link", { name: "Assistant", exact: true }).click();
  await page.getByRole("link", { name: "Talk to our team" }).click();
  await page.getByRole("link", { name: "Request a callback" }).click();
  await expect(page.getByLabel("Preferred time (IST)")).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit application" })).toHaveCount(0);
});
