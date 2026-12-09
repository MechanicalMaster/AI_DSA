import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { database } from "../../src/server/db";
import { createCase } from "../../src/domain/applications/cases";
import { borrowerCase } from "../helpers/borrower-case";
import { readyCreditCase } from "../helpers/credit-case";
import { currentFinancials } from "../../src/domain/financials/snapshots";

const screenshot = (page: Page, name: string) =>
  page.screenshot({ path: `/tmp/creditos-ux-${name}.png`, fullPage: false });
async function noOverflow(page: Page) {
  if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))console.log("Overflow bounds",await page.evaluate(()=>[...document.querySelectorAll("body *")].map(e=>({tag:e.tagName,cls:e.className,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width})).filter(e=>e.right>innerWidth+1).slice(-20)));
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
async function accessible(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => n.target),
    })),
  ).toEqual([]);
}
async function signIn(page: Page, role: "ADMIN" | "ANALYST" = "ADMIN") {
  await page.goto("/");
  await page
    .getByLabel("Account")
    .selectOption(role === "ADMIN" ? "demo-admin" : "demo-analyst");
  await page
    .getByLabel("Password")
    .fill(
      role === "ADMIN"
        ? process.env.ADMIN_PASSWORD!
        : process.env.ANALYST_PASSWORD!,
    );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(role === "ADMIN" ? /\/applications$/ : /\/analyst$/);
}
test.afterAll(async () => {
  await database().$disconnect();
});
test.setTimeout(90000);

test("UX staff shell loads local styling, preserves unknowns and supports keyboard and compact navigation", async ({
  page,
}) => {
  const admin = await database().user.findUniqueOrThrow({
    where: { authSubject: "demo-admin" },
  });
  const id = await createCase(admin.id, {
    requestId: randomUUID(),
    name: "Synthetic enterprise with a deliberately long borrower name to check responsive record layouts and identifiers",
  });
  await signIn(page);
  await page.goto("/applications/" + id);
  const css = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((links) =>
      links.map((link) => (link as HTMLLinkElement).href),
    );
  expect(css.length).toBeGreaterThan(0);
  for (const href of css)
    expect((await page.request.get(href)).status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() => getComputedStyle(document.body).fontFamily),
  ).toContain("GeistSans");
  expect(
    await page.evaluate(() => document.fonts.check("14px GeistSans")),
  ).toBe(true);
  expect(await page.locator("main").count()).toBe(1);
  await expect(
    page.locator(".metric-card").filter({ hasText: "Unknown" }),
  ).toHaveCount(4);
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#workspace")).toBeFocused();
  for (const width of [1440, 1280, 1024, 768]) {
    await page.setViewportSize({ width, height: 1000 });
    await noOverflow(page);
  }
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(
    page.getByRole("navigation", { name: "Main", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Open navigation" }),
  ).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await accessible(page);
  await screenshot(page, "draft-desktop");
  await page
    .getByRole("navigation", { name: "Application workspace" })
    .getByRole("link", { name: "Documents", exact: true })
    .click();
  await expect(page).toHaveURL(/#documents$/);
  await expect(
    page
      .getByRole("navigation", { name: "Application workspace" })
      .getByRole("link", { name: "Documents", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  for (const route of ["financials", "credit", "policy", "cam", "invitation"]) {
    await page.goto(`/applications/${id}/${route}`);
    await expect(
      page.getByRole("navigation", { name: "Application workspace" }),
    ).toBeVisible();
    await noOverflow(page);
    await accessible(page);
  }
  await page.goto("/applications");
  await accessible(page);
  await page.goto("/leads");
  await accessible(page);
  await page.goto("/credit");
  await accessible(page);
});

test("UX current reviewed financial cards match the saved snapshot and evidence tables reflow", async ({
  page,
}) => {
  test.setTimeout(90000);
  const c = await readyCreditCase(page),
    { snapshot } = await currentFinancials(c.id);
  expect(snapshot).not.toBeNull();
  await page.goto("/applications/" + c.id);
  await expect(
    page
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: "Leads", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.locator(".metric-card").filter({ hasText: "Reviewed revenue" }),
  ).toContainText("₹6,20,00,000.00");
  await expect(
    page.locator(".metric-card").filter({ hasText: "Indicative finance" }),
  ).toContainText("₹30,00,000.00");
  await expect(
    page.locator(".metric-card").filter({ hasText: "Minimum projected cash" }),
  ).toContainText("-₹29,00,000.00");
  await screenshot(page, "reviewed-desktop");
  await accessible(page);
  await page.goto(`/applications/${c.id}/financials`);
  for (const width of [1440, 1280, 1024, 768]) {
    await page.setViewportSize({ width, height: 1000 });
    await noOverflow(page);
  }
  await accessible(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await screenshot(page, "financials-desktop");
  await page.goto(`/applications/${c.id}/policy`);
  await expect(page.getByRole("table",{name:"Lender policy hard rules"}).getByRole("row")).toHaveCount(6);
  await accessible(page);
  await screenshot(page, "policy-desktop");
  const doc = await database().documents.findFirstOrThrow({
    where: { application_id: c.id, status: "READY" },
  });
  await page.goto(`/documents/${doc.id}/pages/1`);
  await noOverflow(page);
  await accessible(page);
  expect(await page.locator("pre").textContent()).not.toBe("");
  await page.goto("/applications/" + c.id);
  const bytes = await readFile("fixtures/shree-electricals/financials.pdf");
  await page
    .getByLabel("PDF document")
    .setInputFiles({
      name: "amended-financials.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.concat([bytes, Buffer.from("\n")]),
    });
  await page.getByRole("button", { name: "Upload PDF", exact: true }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Uploaded to private quarantine" }),
  ).toBeVisible();
  await expect(
    page.locator(".metric-card").filter({ hasText: "Reviewed revenue" }),
  ).toContainText("Unknown");
  await expect(
    page.locator(".metric-card").filter({ hasText: "Indicative finance" }),
  ).toContainText("Unknown");
  await screenshot(page, "stale-analysis");
});

test("UX verified borrower remains private and usable at 360px, 390px and enlarged text", async ({
  page,
  context,
}) => {
  const c = await borrowerCase();
  await context.addCookies([
    {
      name: "borrower",
      value: c.token,
      url: "http://127.0.0.1:3319",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await page.goto("/borrower");
  await expect(
    page.getByRole("navigation", { name: "Main", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('a[href="/applications"]')).toHaveCount(0);
  for (const width of [360, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await noOverflow(page);
    await expect(
      page.getByRole("button", { name: "Look up demo PAN" }),
    ).toBeVisible();
    const heights = await page
      .locator("button:visible")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().height),
      );
    expect(heights.every((h) => h >= 44)).toBe(true);
    await accessible(page);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot(page, "borrower-mobile");
  await page.evaluate(() => (document.documentElement.style.zoom = "2"));
  await noOverflow(page);
  await page.evaluate(() => (document.documentElement.style.zoom = "1"));
  await page
    .getByLabel("FINANCIALS PDF")
    .setInputFiles("fixtures/shree-electricals/financials.pdf");
  await page.locator(".journey-documents article").first().getByRole("button", { name: "Upload PDF", exact: true }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Uploaded to private quarantine" }),
  ).toBeVisible();
  await noOverflow(page);
});

test("UX public sign-in and invitation disclose no staff or borrower identity", async ({
  page,
}) => {
  for (const path of ["/", "/invitations/invalid", "/borrower"]) {
    await page.setViewportSize({ width: 360, height: 800 });
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await noOverflow(page);
    await accessible(page);
    await expect(page.locator(".sidebar")).toHaveCount(0);
    await expect(
      page.getByText("Shree Electricals", { exact: true }),
    ).toHaveCount(0);
    if (path !== "/") {
      expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
      expect(response?.headers()["cache-control"]).toContain("no-store");
    }
  }
});

test("UX lead preview scrolls inside its table and contact gaps stay visible", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/leads");
  await page
    .getByLabel("Lead workbook")
    .setInputFiles("fixtures/shree-electricals/leads.xlsx");
  await page
    .getByRole("button", { name: "Preview import", exact: true })
    .click();
  await expect(
    page.getByRole("table", { name: "Lead import preview" }),
  ).toBeVisible();
  for (const width of [1440, 1280, 768]) {
    await page.setViewportSize({ width, height: 1000 });
    await noOverflow(page);
  }
  await accessible(page);
  await page.getByRole("table", { name: "Lead import preview" }).focus();
  await expect(
    page.getByRole("table", { name: "Lead import preview" }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Commit valid rows", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Imported");
  await page
    .getByRole("link", { name: "Shree Electricals", exact: true })
    .click();
  await expect(
    page.getByText("Not dialable: no phone was supplied."),
  ).toBeVisible();
  await accessible(page);
  await noOverflow(page);
  await screenshot(page, "lead-detail");
});
