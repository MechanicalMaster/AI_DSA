import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { borrowerCase } from "../helpers/borrower-case";
import { release02Features } from "../../src/domain/release02/features";

test("borrower readiness shows the next action, preserves deferred gaps and rejects foreign cases", async ({
  page, context, baseURL,
}, testInfo) => {
  test.skip(!release02Features().INTELLIGENCE_02A, "Readiness rollout flag is disabled");
  const { id, token } = await borrowerCase();
  await context.addCookies([{ name: "borrower", value: token, url: baseURL!, httpOnly: true, sameSite: "Lax" }]);
  const readinessUrl = `/api/borrower/applications/${id}/readiness`;
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/borrower");

  const panel = page.getByRole("region", { name: "Application progress" });
  await expect(panel.getByRole("heading", { name: "Can you confirm your business details?" })).toBeVisible();
  await expect(panel).toContainText("0 of 6 required items captured");
  await expect(panel.getByRole("link", { name: "Get help" })).toHaveAttribute("href", "#assistance");
  await panel.getByRole("button", { name: "Answer later" }).click();
  await expect(panel).toContainText("Business profile · Still needed · Deferred");
  await page.reload();
  await expect(panel).toContainText("Business profile · Still needed · Deferred");
  await expect(panel).toContainText("0 of 6 required items captured");
  const visible = await (await page.request.get(readinessUrl)).json();
  expect(visible.data.readiness.items[0]).toMatchObject({ id: "profile", status: "MISSING", deferred: true });
  expect(JSON.stringify(visible)).not.toMatch(/sources|bureau|findings|internal|score/i);
  expect((await page.request.get(`/api/borrower/applications/${randomUUID()}/readiness`)).status()).toBe(404);
  expect((await page.request.post(readinessUrl, { data: { requirementId: "profile" } })).status()).toBe(403);

  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await panel.screenshot({ path: testInfo.outputPath(`readiness-${width}.png`) });
  }
});
