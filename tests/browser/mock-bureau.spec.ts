import { bureauReviewData, reviewMockBureau } from "../../src/domain/bureau/review";
import { renderBureauPdf } from "../../src/domain/bureau/pdf";
import { uploadPdf } from "../../src/domain/documents/upload";
import { processDocumentJob } from "../../src/workflows/document-jobs";
import { processExtractionJob } from "../../src/workflows/extraction-jobs";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { borrowerCase } from "../helpers/borrower-case";
import { profileFor } from "../helpers/profile";
import { database } from "../../src/server/db";
import { jobConnection } from "../../src/workflows/document-jobs";
import { claimMockBureau, processMockBureau } from "../../src/domain/bureau/jobs";
import { borrowerBureau, changeBureauConsent, requestMockBureau, staffBureau } from "../../src/domain/bureau/service";

test("mock bureau scopes consent and results to each synthetic subject and handles revocation and timeout", async ({ page, context, baseURL }) => {
  test.skip(process.env.MOCK_BUREAU !== "true", "Synthetic bureau rollout flag is disabled");
  const c = await borrowerCase();
  await profileFor(c.token, c.id);
  const analyst = await database().user.findUniqueOrThrow({ where: { authSubject: "demo-analyst" } });
  await database().applications.update({ where: { id: c.id }, data: { analyst_id: analyst.id } });
  const queue = await jobConnection();
  try {
    const business = { subject: "SYN-BIZ-01", type: "COMMERCIAL" }, person = { subject: "SYN-PROP-01", type: "CONSUMER" };
    const consent = async (subject: object, granted: boolean) => changeBureauConsent(c.token, c.id, {
      ...subject, granted, confirmed: true, requestId: randomUUID(), expectedVersion: (await borrowerBureau(c.token, c.id)).version,
    });
    const request = async (subject: object, consentId: string, scenario = "STANDARD", actor = analyst.id) =>
      requestMockBureau(actor, c.id, { ...subject, consentId, scenario, requestId: randomUUID(),
        expectedVersion: (await borrowerBureau(c.token, c.id)).version });
    const claim = async () => {
      await queue.query("UPDATE jobs SET run_after=now() WHERE type='bureau.mock.fetch' AND status='PENDING'");
      return claimMockBureau(queue);
    };
    await expect(request(business, randomUUID())).rejects.toMatchObject({ status: 422 });
    await context.addCookies([{ name: "borrower", value: c.token, url: baseURL! }]);
    await page.goto("/borrower");
    await expect(page.getByRole("heading", { name: "Bureau permissions" })).toBeVisible();
    const commercial = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Commercial · Shree Electricals" }) });
    await commercial.getByRole("checkbox", { name: /I am authorized to grant this business permission/ }).check();
    await commercial.getByRole("button", { name: "Grant commercial permission" }).click();
    await expect(commercial).toContainText("Permission · Granted");
    const businessConsent = (await staffBureau(analyst.id, c.id)).subjects.find(s => s.type === "COMMERCIAL")!.consentId!;
    await expect(request(person, businessConsent)).rejects.toMatchObject({ status: 422 });
    await expect(request(business, businessConsent, "STANDARD", c.admin.id)).rejects.toMatchObject({ status: 404 });
    const personConsent = (await consent(person, true)).consentId;
    const first = await request(business, businessConsent);
    expect(await request(business, businessConsent)).toEqual(first);
    await processMockBureau(await claim());
    await request(person, personConsent);
    await processMockBureau(await claim());
    const both = await staffBureau(analyst.id, c.id);
    expect(both.subjects.find(s => s.type === "CONSUMER")?.report).toMatchObject({ score: 720, synthetic: true });
    expect(both.subjects.find(s => s.type === "COMMERCIAL")?.report).toMatchObject({ rank: 4, synthetic: true });
    const commercialReport = both.subjects.find(s => s.type === "COMMERCIAL")!;
    const bytes = await renderBureauPdf(commercialReport.report!);
    const upload = await uploadPdf(analyst.id, c.id, new File([bytes], "bureau.pdf", { type: "application/pdf" }),
      randomUUID(), undefined, undefined, "BUREAU");
    const documentLease = async (type: string) => (await queue.query(`UPDATE jobs SET status='RUNNING',
      lease_until=now()+interval '60 seconds',lease_token=$3,attempt=1
      WHERE type=$1 AND payload->>'documentId'=$2 RETURNING *`, [type, upload.id, randomUUID()])).rows[0];
    await processDocumentJob(await documentLease("document.inspect"), async () => {});
    await processExtractionJob(await documentLease("document.extract"), async () => { throw new Error("Synthetic PDF must use the controlled parser"); });
    const afterPdf = (await staffBureau(analyst.id, c.id)).subjects.find(s => s.type === "COMMERCIAL")!;
    expect(afterPdf.reportId).toBe(commercialReport.reportId);
    expect(afterPdf.report).toEqual(commercialReport.report);
    expect((await queue.query("SELECT count(*)::int AS n FROM bureau_reports WHERE application_id=$1", [c.id])).rows[0].n).toBe(2);
    const firstAssessment = await bureauReviewData(analyst.id, c.id);
    for (const report of firstAssessment.reports) {
      await reviewMockBureau(analyst.id, c.id, { action: "REVIEW", disposition: "REVIEWED", reportId: report.id,
        requestId: randomUUID(), reason: "Reviewed the originating synthetic bureau evidence.", expectedVersion: (await staffBureau(analyst.id, c.id)).version });
    }
    const assessed = await bureauReviewData(analyst.id, c.id);
    expect(assessed.exposures.uniqueOutstanding).toBeNull();
    expect(assessed.findings.some(finding => finding.text.includes("30 days") && finding.evidenceIds[0])).toBe(true);
    await reviewMockBureau(analyst.id, c.id, { action: "LINK", disposition: "LINKED", basis: assessed.links[0].basis,
      requestId: randomUUID(), reason: "Matched bank and masked account across proprietor and business.", expectedVersion: (await staffBureau(analyst.id, c.id)).version });
    expect((await bureauReviewData(analyst.id, c.id)).exposures).toMatchObject({
      businessOutstanding: "570000000", personalOutstanding: "80000000", uniqueOutstanding: "650000000", overdue: "5000000",
    });
    expect(JSON.stringify(await borrowerBureau(c.token, c.id))).not.toMatch(/720|"rank"|"reportId"/);

    await request(person, personConsent, "PARTIAL");
    const claimed = await claim();
    await consent(person, false);
    await processMockBureau(claimed);
    expect((await staffBureau(analyst.id, c.id)).subjects.find(s => s.type === "CONSUMER")).toMatchObject({
      consent: "REVOKED", requestState: "CANCELLED", report: null,
    });
    await request(business, businessConsent, "TIMEOUT");
    for (let attempt = 0; attempt < 3; attempt++) await processMockBureau(await claim());
    expect((await staffBureau(analyst.id, c.id)).subjects.find(s => s.type === "COMMERCIAL")?.requestState).toBe("TIMED_OUT");
  } finally {
    await queue.end();
    await database().$disconnect();
  }
});
