import { test, expect } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { borrowerCase } from "../helpers/borrower-case";
import { profileFor } from "../helpers/profile";
import { fixtureOutput } from "../helpers/pdf-output";
import { jobConnection, processDocumentJob } from "../../src/workflows/document-jobs";
import { processExtractionJob } from "../../src/workflows/extraction-jobs";
import { rangeReplayHash } from "../../src/domain/documents/composite";
import { uploadPdf } from "../../src/domain/documents/upload";
import { readBorrowerProfile, saveFunding } from "../../src/domain/borrower-profile/service";
import { database } from "../../src/server/db";

test("combined PDF ranges share the scanned file, preserve original evidence and prefill only on confirmation", async ({
  page, context, baseURL,
}, testInfo) => {
  test.skip(process.env.INTELLIGENCE_02A !== "true", "Composite intake rollout flag is disabled");
  test.setTimeout(60_000);
  const c = await borrowerCase();
  await profileFor(c.token, c.id);
  const sources = [
    { name: "gst-summary", type: "GST" },
    { name: "bank-statement", type: "BANK" },
    { name: "financials", type: "FINANCIALS" },
  ];
  const pdf = await PDFDocument.create();
  const recordings = [];
  for (const source of sources) {
    const path = `fixtures/shree-electricals/${source.name}.pdf`;
    const input = await PDFDocument.load(await readFile(path));
    const first = pdf.getPageCount() + 1;
    for (const leaf of await pdf.copyPages(input, input.getPageIndices())) pdf.addPage(leaf);
    recordings.push({ ...source, first, last: pdf.getPageCount(), output: await fixtureOutput(path) });
  }
  const bytes = Buffer.from(await pdf.save());
  const sha256 = createHash("sha256").update(bytes).digest("hex");

  const queue = await jobConnection();
  const lease = async (type: string, id: string) => (await queue.query(`UPDATE jobs
    SET status='RUNNING',lease_token=$3,lease_until=now()+interval '60 seconds',attempt=1
    WHERE type=$1 AND payload->>'documentId'=$2 AND status='PENDING' RETURNING *`,
  [type, id, randomUUID()])).rows[0];
  try {
    await context.addCookies([{ name: "borrower", value: c.token, url: baseURL!, httpOnly: true }]);
    await page.setViewportSize({ width: 390, height: 850 });
    await page.goto("/borrower");
    const input = page.getByLabel("PDF without a document category", { exact: true });
    await input.setInputFiles({ name: "combined.pdf", mimeType: "application/pdf", buffer: bytes });
    const response = page.waitForResponse(r => r.url().endsWith("/documents") && r.request().method() === "POST");
    await input.locator("xpath=ancestor::form").getByRole("button", { name: "Upload PDF" }).click();
    const result = await response;
    expect(result.status()).toBe(201);
    const id = (await result.json()).data.id;
    const queued = await readBorrowerProfile(c.token, c.id);
    expect(queued.readiness?.items.filter(item => item.section === "documents")
      .every(item => item.status === "PROCESSING" && item.owner === "TEAM")).toBe(true);

    await processDocumentJob(await lease("document.inspect", id), async () => {});
    const parentJob = await lease("document.extract", id);
    await processExtractionJob(parentJob, async () => { throw new Error("The parent must only be classified."); });
    await processExtractionJob(parentJob);
    const db = database();
    const root = await db.documents.findUniqueOrThrow({ where: { id } });
    expect(root).toMatchObject({ sha256, type: "COMPOSITE", page_count: 27 });
    const ranges = await db.documents.findMany({ where: { parent_id: id }, orderBy: { first_page: "asc" } });
    expect(ranges.map(r => [r.type, r.first_page, r.last_page])).toEqual(recordings.map(r => [r.type, r.first, r.last]));
    expect(ranges.every(r => r.sha256 === root.sha256 && r.object_key === root.object_key)).toBe(true);

    const directory = process.env.REPLAY_EXTRACTION_DIR!;
    await mkdir(directory, { recursive: true });
    for (const [index, recording] of recordings.entries()) {
      const hash = rangeReplayHash(sha256, recording.first, recording.last);
      await writeFile(join(directory, hash + ".json"), JSON.stringify({ sha256: hash, output: recording.output }));
      const job = await lease("document.extract", ranges[index].id);
      await processExtractionJob(job);
      await processExtractionJob(job);
    }
    expect(await db.documents.count({ where: { parent_id: id, extraction_status: "PARSED" } })).toBe(3);
    const repeated = await uploadPdf(null, c.id, new File([bytes], "copy.pdf", { type: "application/pdf" }), randomUUID(), undefined, c.token);
    expect(repeated).toEqual({ id, duplicate: true });
    const facts = await db.facts.findMany({ where: { application_id: c.id, origin: "EXTRACTED" }, include: { evidence: true } });
    expect(new Set(facts.map(f => `${f.key}/${f.period}/${f.evidence?.document_id}`)).size).toBe(facts.length);
    const banking = await db.bank_statement_extractions.findUniqueOrThrow({ where: { document_id: ranges[1].id } });
    expect(banking.payload).toMatchObject({ statement: { periodPage: 19, openingPage: 19 } });
    const amount = facts.find(f => f.key === "requested_amount");
    expect(amount?.evidence?.locator).toMatchObject({ page: 25, originalDocumentId: id });
    await expect(queue.query("UPDATE documents SET first_page=1,last_page=5 WHERE id=$1", [ranges[2].id])).rejects.toThrow();
    const data = await readBorrowerProfile(c.token, c.id);
    expect(data.saved?.profile.funding).toBeUndefined();
    expect(data.candidates.some(candidate => candidate.id === amount?.id)).toBe(true);
    await expect(saveFunding(c.token, c.id, {
      requestId: randomUUID(), expectedVersion: data.version, purpose: "Inventory", requestedAmount: "100000",
      ccStatus: "UNKNOWN", affirmed: true, sourceFacts: { requested_amount: amount?.id },
    })).rejects.toMatchObject({ status: 409 });

    await page.reload();
    const panel = page.locator("#funding");
    await panel.getByText("Review suggestions from your PDFs", { exact: false }).click();
    const proposal = panel.getByRole("listitem").filter({ hasText: "Requested amount (INR)" });
    await expect(proposal).toContainText("Original page 25");
    await proposal.getByRole("button", { name: "Use this value" }).click();
    await expect(panel.getByLabel("Requested amount (INR)", { exact: true })).toHaveValue("3000000.00");
    await expect(page.getByText("3 sections identified", { exact: false })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await panel.screenshot({ path: testInfo.outputPath("prefill-mobile.png") });
    await page.setViewportSize({ width: 1440, height: 960 });
    await panel.screenshot({ path: testInfo.outputPath("prefill-desktop.png") });
    await panel.getByRole("button", { name: "Save funding details" }).click();
    await expect.poll(async () => (await readBorrowerProfile(c.token, c.id)).saved?.profile.funding?.requestedAmount).toBe("3000000.00");
    const confirmed = await db.borrower_confirmations.findFirst({ where: { application_id: c.id, field: "requested_amount" } });
    expect(confirmed?.source_fact_id).toBe(amount?.id);
    await expect(uploadPdf(null, c.id, new File([bytes, "\n"], "corrected.pdf", { type: "application/pdf" }),
      randomUUID(), ranges[2].id, c.token)).rejects.toMatchObject({ status: 404 });
    await uploadPdf(null, c.id, new File([bytes, "\n"], "corrected.pdf", { type: "application/pdf" }), randomUUID(), id, c.token);
    const revised = await readBorrowerProfile(c.token, c.id);
    expect(revised.candidates).toEqual([]);
    expect(revised.intake.documents.some(doc => doc.id === id || doc.parent_id === id)).toBe(false);
  } finally {
    await queue.end();
    await database().$disconnect();
  }
});
