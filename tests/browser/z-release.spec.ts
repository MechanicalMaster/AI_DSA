import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { randomUUID, createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { database } from "../../src/server/db";
import {
  jobConnection,
  claimDocumentJob,
  processDocumentJob,
} from "../../src/workflows/document-jobs";
import {
  claimExtractionJob,
  processExtractionJob,
} from "../../src/workflows/extraction-jobs";
import {
  claimFinancialJob,
  processFinancialJob,
} from "../../src/domain/financials/snapshots";
import {
  claimAuthMailJob,
  processAuthMailJob,
} from "../../src/domain/borrower/jobs";
import { claimCamJob, processCamJob } from "../../src/domain/cam/jobs";
import {
  claimSubmissionJob,
  processSubmissionJob,
} from "../../src/domain/submissions/jobs";
import { fixtureOutput } from "../helpers/pdf-output";
import { replayNarrative } from "../helpers/credit-case";
import { selectFact } from "../../src/domain/facts/select";
import { pdfPages } from "../../src/adapters/pdf-pages";
test.afterAll(async () => {
  await database().$disconnect();
});
test("fresh web-demo lead to approved CAM replay submission keeps one case without database edits", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  const db = database(),
    queue = await jobConnection(),
    borrowerContext = await browser.newContext(),
    borrower = await borrowerContext.newPage();
  const ref = "RELEASE-" + randomUUID();
  const financials = async () => {
    for (
      let j = await claimFinancialJob(queue);
      j;
      j = await claimFinancialJob(queue)
    )
      await processFinancialJob(j);
  };
  const mail = async () => {
    for (
      let j = await claimAuthMailJob(queue);
      j;
      j = await claimAuthMailJob(queue)
    )
      await processAuthMailJob(j);
  };
  try {
    // Drain unrelated replay work through the existing workers; never patch authoritative rows.
    for (
      let j = await claimDocumentJob(queue);
      j;
      j = await claimDocumentJob(queue)
    )
      await processDocumentJob(j, async () => {});
    for (
      let j = await claimExtractionJob(queue);
      j;
      j = await claimExtractionJob(queue)
    )
      await processExtractionJob(j, async () => ({
        raw: null,
        providerId: null,
      }));
    const workbook = unzipSync(
      await readFile("fixtures/shree-electricals/leads.xlsx"),
    );
    workbook["xl/worksheets/sheet1.xml"] = strToU8(
      strFromU8(workbook["xl/worksheets/sheet1.xml"]).replace("DEMO-001", ref),
    );
    await page.goto("/");
    await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Signed in as Admin.")).toBeVisible();
    await page.goto("/leads");
    await page.getByLabel("Lead workbook").setInputFiles({
      name: "fresh-lead.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(zipSync(workbook)),
    });
    await page.getByRole("button", { name: "Preview import" }).click();
    await expect(page.getByRole("status")).toContainText("new valid rows");
    await page.getByRole("button", { name: "Commit valid rows" }).click();
    await expect(page.getByRole("status")).toContainText("Imported");
    const lead = await db.leads.findFirstOrThrow({ where: { lead_ref: ref } });
    await page.goto("/leads/" + lead.id);
    await page
      .getByLabel("Prior contact permission source")
      .fill(
        "Consenting synthetic demo participant is present and approves browser audio processing.",
      );
    await page
      .getByLabel("The test participant is present", { exact: false })
      .check();
    await page.getByLabel("I reviewed and approve", { exact: false }).check();
    await page
      .getByRole("button", { name: "Start web call", exact: true })
      .click();
    await expect(
      page.getByText("Replay only — no microphone", { exact: false }),
    ).toBeVisible();
    for (const text of [
      "yes",
      "yes",
      "yes",
      "borrower@example.test",
      "yes",
      "yes",
    ]) {
      await page.getByLabel("Replay participant utterance").fill(text);
      await page.getByRole("button", { name: "Send replay utterance" }).click();
    }
    await page
      .getByRole("button", { name: "Create consented invitation" })
      .click();
    await expect(
      page.getByRole("link", { name: "Open linked application" }),
    ).toBeVisible();
    const app = await db.applications.findUniqueOrThrow({
      where: { lead_id: lead.id },
    });
    const id = app.id;
    await mail();
    await page.goto(`/applications/${id}/invitation`);
    const href = await page
      .getByRole("link", { name: "Open replay invitation" })
      .getAttribute("href");
    expect(href).toBeTruthy();
    await borrower.goto(href!);
    await borrower
      .getByRole("button", { name: "Send verification code" })
      .click();
    await expect(borrower.getByRole("status")).toContainText(
      "verification code",
    );
    await mail();
    await page.reload();
    const code = await page.locator("output").textContent();
    await borrower.getByLabel("Email verification code").fill(code!);
    await borrower
      .getByLabel("I consent to online onboarding", { exact: false })
      .check();
    await borrower
      .getByRole("button", { name: "Verify email and continue" })
      .click();
    await expect(
      borrower.getByRole("heading", { name: "Your application", exact: true }),
    ).toBeVisible();
    expect(
      (await db.leads.findUniqueOrThrow({ where: { id: lead.id } })).status,
    ).toBe("CONVERTED");
    async function upload(name: string, from = borrower) {
      await from
        .getByLabel("PDF document")
        .setInputFiles("fixtures/shree-electricals/" + name);
      await from
        .getByRole("button", { name: "Upload PDF", exact: true })
        .click();
      await expect(
        from
          .getByRole("status")
          .filter({ hasText: "Uploaded to private quarantine" }),
      ).toBeVisible();
      await processDocumentJob(await claimDocumentJob(queue), async () => {});
      await processExtractionJob(await claimExtractionJob(queue), async () => ({
        raw: await fixtureOutput("fixtures/shree-electricals/" + name),
        providerId: null,
      }));
    }
    await upload("financials.pdf");
    await borrower
      .getByRole("button", { name: "Refresh document progress" })
      .click();
    for (const value of ["Proprietorship", "8", "Electrical goods dealer"]) {
      await borrower
        .getByRole("button", {
          name: "Confirm document value " + value,
          exact: true,
        })
        .click();
    }
    await borrower.getByLabel("Funding purpose").selectOption("Inventory");
    await borrower.getByRole("button", { name: "Review my answer" }).click();
    await expect(
      borrower.getByText("Please confirm your answer: Inventory"),
    ).toBeVisible();
    await borrower
      .getByRole("button", { name: "Confirm my answer", exact: true })
      .click();
    for (const value of ["3000000.00", "5000000.00", "4500000.00"])
      await borrower
        .getByRole("button", {
          name: "Confirm document value " + value,
          exact: true,
        })
        .click();
    await borrower.getByLabel("Business GSTIN").fill("27AAAAA0000A1Z5");
    await borrower.getByRole("button",{name:"Review my answer"}).click();
    await borrower.getByRole("button",{name:"Confirm my answer",exact:true}).click();
    await expect(
      borrower.getByText("8 of 8 business fields confirmed", { exact: false }),
    ).toBeVisible();
    await upload("bank-statement.pdf");
    await upload("gst-summary.pdf");
    await page.goto("/applications/" + id);
    await page
      .getByRole("button", { name: "Assign analyst", exact: true })
      .click();
    const analyst = await db.user.findUniqueOrThrow({
      where: { authSubject: "demo-analyst" },
    });
    await expect
      .poll(
        async () =>
          (await db.applications.findUniqueOrThrow({ where: { id } }))
            .analyst_id,
      )
      .toBe(analyst.id);
    await page.goto("/");
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.getByLabel("Account").selectOption("demo-analyst");
    await page.getByLabel("Password").fill(process.env.ANALYST_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Signed in as Analyst.")).toBeVisible();
    async function selectAll() {
      for (const f of await db.facts.findMany({
        where: { application_id: id, origin: "EXTRACTED" },
      })) {
        if (
          !(await db.fact_selections.findFirst({
            where: { application_id: id, key: f.key, period: f.period },
          }))
        )
          await selectFact(
            analyst.id,
            id,
            f.id,
            (await db.applications.findUniqueOrThrow({ where: { id } }))
              .version,
          );
      }
    }
    await selectAll();
    await page.goto(`/applications/${id}/credit`);
    for (let n = 3; n > 0; n--) {
      await page
        .getByRole("button", { name: "Mark document reviewed", exact: true })
        .first()
        .click();
      await expect(
        page.getByRole("button", {
          name: "Mark document reviewed",
          exact: true,
        }),
      ).toHaveCount(n - 1);
    }
    await page.goto(`/applications/${id}/financials`);
    await page.getByLabel("Minimum reserve (INR)").fill("600000.00");
    await page.getByLabel("Reviewed bank movements", { exact: false }).check();
    await page.getByLabel("Reviewed the CC limit", { exact: false }).check();
    await page.getByLabel("Confirmed inventory funding purpose").check();
    await page
      .getByLabel("Assumption review note")
      .fill(
        "Synthetic bank basis, available headroom and inventory assumptions reviewed with source evidence.",
      );
    await page
      .getByRole("button", { name: "Confirm assumptions", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("queued");
    await financials();
    await page.goto(`/applications/${id}/credit`);
    await expect(
      page.locator("dd").filter({ hasText: /^5000000\.00$/ }),
    ).toBeVisible();
    await upload("reconciliation.pdf", page);
    await selectAll();
    await page.reload();
    await page
      .getByRole("button", { name: "Mark document reviewed", exact: true })
      .click();
    await financials();
    await page.reload();
    const evidence = await db.facts.findFirstOrThrow({
      where: {
        application_id: id,
        key: "reconciliation_adjustment",
        origin: "EXTRACTED",
      },
    });
    await page
      .getByLabel("Resolution explanation")
      .fill(
        "Synthetic accountant timing and basis reconciliation supports the exact adjustment; raw variance remains unchanged.",
      );
    await page
      .getByLabel("Reconciliation evidence")
      .selectOption(evidence.evidence_id!);
    await page
      .getByRole("button", { name: "Resolve internal query", exact: true })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "Resolution recorded" }),
    ).toBeVisible();
    await financials();
    await page.goto(`/applications/${id}/policy`);
    await expect(
      page.getByRole("heading", { name: "All five hard rules pass" }),
    ).toBeVisible();
    await page.goto(`/applications/${id}/cam`);
    await page
      .getByLabel("Repayment timing, recovery source and proposed cost review")
      .fill(
        "Synthetic recovery timing, proposed cost and repayment source reviewed; independent lender decision remains required.",
      );
    await page
      .getByRole("button", {
        name: "Approve current credit snapshot",
        exact: true,
      })
      .click();
    await expect(
      page.getByText("Current credit approval:", { exact: false }),
    ).toBeVisible();
    await page
      .getByLabel("I verified explicit consent", { exact: false })
      .check();
    await page
      .getByLabel("Consent source and scope reviewed")
      .fill(
        "Synthetic participant explicitly consented to share the approved test CAM with the allowlisted test mailbox.",
      );
    await page
      .getByRole("button", { name: "Record sharing consent decision" })
      .click();
    await expect(
      page.getByText("Sharing consent recorded", { exact: false }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Generate CAM draft", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await db.applications.findUniqueOrThrow({ where: { id } })).state,
      )
      .toBe("CAM_DRAFT");
    await processCamJob(await claimCamJob(queue), async () => ({
      raw: replayNarrative(),
      providerId: null,
    }));
    await page.reload();
    const cam = await db.cams.findFirstOrThrow({
      where: { application_id: id },
      orderBy: { revision: "desc" },
    });
    const pdf = await (
      await page.request.get("/api/cams/" + cam.id + "/view")
    ).body();
    expect(createHash("sha256").update(pdf).digest("hex")).toBe(cam.sha256);
    const renderedPages = await pdfPages(pdf);
    const text = renderedPages.join("\n");
    const normalizedPages = renderedPages.map((p) => p.replace(/\s+/g, " "));
    for (const item of await db.evidence.findMany({
      where: { application_id: id, document_id: { not: null } },
    })) {
      const matching = normalizedPages.find((p) => p.includes(item.id));
      expect(matching, "Each evidence ID must be rendered").toBeTruthy();
      expect(
        matching,
        "Keep evidence quote on the same page as its ID",
      ).toContain(item.quote.replace(/\s+/g, " "));
      expect(matching, "Keep source hash with the evidence entry").toContain(
        item.source_hash,
      );
    }

    for (const value of [
      "62000000.00",
      "3000000.00",
      "5000000.00",
      "-2900000.00",
      "SYNTHETIC DEMO",
    ])
      expect(text).toContain(value);
    await writeFile("/tmp/creditos-t15-fresh-cam.pdf", pdf);
    const recordingDir = await mkdtemp(
      join(tmpdir(), "creditos-cam-recording-"),
    );
    try {
      execFileSync("pnpm", ["demo:recordings", "--application-id", id], {
        env: { ...process.env, REPLAY_CAM_DIR: recordingDir },
        stdio: "pipe",
      });
      const run = await db.model_runs.findFirstOrThrow({
        where: { case_id: id, purpose: "CAM" },
      });
      const recording = JSON.parse(
        await readFile(join(recordingDir, run.input_hash + ".json"), "utf8"),
      );
      expect(recording.inputHash).toBe(run.input_hash);
      expect(recording.replayOnly).toBe(true);
    } finally {
      await rm(recordingDir, { recursive: true, force: true });
    }

    await page
      .getByRole("button", { name: "Approve exact CAM revision" })
      .click();
    await expect
      .poll(
        async () =>
          (await db.applications.findUniqueOrThrow({ where: { id } })).state,
      )
      .toBe("CAM_APPROVED");
    await page
      .getByLabel("Recipient email")
      .fill("lender@example.test");
    await page
      .getByRole("button", { name: "Replay approved CAM submission" })
      .click();
    await expect
      .poll(
        async () =>
          await db.submissions.count({ where: { application_id: id } }),
      )
      .toBe(1);
    await processSubmissionJob(await claimSubmissionJob(queue));
    await page.reload();
    await expect(
      page.getByText("Status: REPLAY_ACCEPTED", { exact: false }),
    ).toBeVisible();
    await expect(
      page.getByText("Mailbox receipt: Not verified", { exact: false }),
    ).toBeVisible();
    const submission = await db.submissions.findFirstOrThrow({
      where: { application_id: id },
    });
    expect(submission.sha256).toBe(cam.sha256);
    expect(
      (await db.applications.findUniqueOrThrow({ where: { id } })).lead_id,
    ).toBe(lead.id);
    expect(
      (await db.voice_calls.findFirstOrThrow({ where: { lead_id: lead.id } }))
        .application_id,
    ).toBe(id);
    expect(
      await db.workflow_events.count({
        where: { application_id: id, type: "borrower.verified" },
      }),
    ).toBe(1);
    await page.screenshot({
      path: "/tmp/creditos-t15-fresh-flow.png",
      fullPage: true,
    });
  } finally {
    await borrowerContext.close();
    await queue.end();
  }
});

test("owned demo sandbox can reset without touching the main demo or accepting arbitrary targets", async () => {
  test.setTimeout(60000);
  const db = await jobConnection();
  let name: string | undefined;
  try {
    const output = execFileSync("pnpm", ["demo:sandbox"], { encoding: "utf8" });
    const created = JSON.parse(output.slice(output.indexOf("{")));
    name = created.sandbox;
    expect(name).toMatch(/^creditos_test_[a-f0-9]{16}$/);
    const oldUsers = (await db.query("SELECT count(*) FROM users")).rows[0]
      .count;
    const resetOut = execFileSync(
      "pnpm",
      ["demo:sandbox", "--reset", name!, "--confirm"],
      { encoding: "utf8" },
    );
    const reset = JSON.parse(resetOut.slice(resetOut.indexOf("{")));
    expect(reset.action).toBe("RESET");
    expect((await db.query("SELECT count(*) FROM users")).rows[0].count).toBe(
      oldUsers,
    );
    expect(() =>
      execFileSync(
        "pnpm",
        ["demo:sandbox", "--reset", "creditos_demo", "--confirm"],
        { stdio: "pipe" },
      ),
    ).toThrow();
    expect(() =>
      execFileSync("pnpm", ["demo:sandbox", "--reset", name!], {
        stdio: "pipe",
      }),
    ).toThrow();
  } finally {
    if (name && /^creditos_test_[a-f0-9]{16}$/.test(name)) {
      const folder = resolve(".private/demo-sandboxes", name),
        manifest = JSON.parse(
          await readFile(join(folder, "manifest.json"), "utf8"),
        );
      const owner = (
        await db.query(
          "SELECT shobj_description(oid,'pg_database') AS note FROM pg_database WHERE datname=$1",
          [name],
        )
      ).rows[0];
      if (owner?.note !== "CreditOS owned synthetic sandbox " + manifest.nonce)
        throw new Error("Refusing sandbox cleanup: ownership mismatch");
      await db.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await rm(folder, { recursive: true, force: true });
    }
    await db.end();
  }
});
