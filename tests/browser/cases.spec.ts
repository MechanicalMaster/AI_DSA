import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { database } from "../../src/server/db";
import { createCase } from "../../src/domain/applications/cases";

test.afterAll(async () => { await database().$disconnect(); });

test("manual case persists, renders PDF and denies unassigned analyst", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("link", { name: "View applications" }).click();
  await page.getByLabel("Business name").fill("Synthetic <script> business & sons");
  await page.getByRole("button", { name: "Create case", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Synthetic <script> business & sons");
  const id = page.url().split("/").at(-1)!;
  await page.reload();
  await expect(page.locator("dd").filter({ hasText: /^DRAFT$/ })).toBeVisible();
  await expect(page.getByText("application.created", { exact: false })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download placeholder PDF" }).click();
  await (await download).saveAs("/tmp/creditos-t03-placeholder.pdf");
  const bytes = await page.evaluate(async (id) => {
    const response = await fetch("/api/applications/" + id + "/placeholder");
    return { status: response.status, type: response.headers.get("content-type"), prefix: (await response.text()).slice(0, 5) };
  }, id);
  expect(bytes).toEqual({ status: 200, type: "application/pdf", prefix: "%PDF-" });
  await page.screenshot({ path: "/tmp/creditos-t03-case.png", fullPage: true });
  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto("/");
  await other.getByLabel("Account").selectOption("demo-analyst");
  await other.getByLabel("Password").fill(process.env.ANALYST_PASSWORD!);
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other.getByText("Signed in as Analyst.")).toBeVisible();
  await other.goto("/applications/" + id);
  await expect(other.getByRole("heading", { name: "404" })).toBeVisible();
  await expect(other.getByText("Synthetic <script> business & sons")).toHaveCount(0);
  expect(await other.evaluate(async id => (await fetch("/api/applications/" + id + "/placeholder")).status, id)).toBe(404);
  await context.close();
});

test("creation retries reuse the case and analyst mutations fail", async () => {
  const db = database();
  const admin = await db.user.findUniqueOrThrow({ where: { authSubject: "demo-admin" } });
  const analyst = await db.user.findUniqueOrThrow({ where: { authSubject: "demo-analyst" } });
  const input = { requestId: randomUUID(), name: "Concurrent synthetic" };
  const ids = await Promise.all([createCase(admin.id, input), createCase(admin.id, input)]);
  expect(ids[0]).toBe(ids[1]);
  expect(await db.workflow_events.count({ where: { application_id: ids[0] } })).toBe(1);
  expect(await db.jobs.count({ where: { workflow_events: { application_id: ids[0] } } })).toBe(1);
  await expect(createCase(analyst.id, { ...input, requestId: randomUUID() })).rejects.toMatchObject({ status: 403 });
  await expect(createCase(admin.id, { ...input, name: "Changed request" })).rejects.toMatchObject({ status: 409 });
  await expect(createCase(admin.id, { requestId: randomUUID(), name: " " })).rejects.toThrow();
});
