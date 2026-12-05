import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { database } from "../../src/server/db";
import { replayConfig, assertDemoTarget } from "../../src/server/config";

const config = replayConfig();
assertDemoTarget(config.DATABASE_URL);
if (!new URL(config.DATABASE_URL).pathname.startsWith("/creditos_test_")) throw new Error("Isolated test database required.");

function credentials(subject: string, password: string) {
  return { authorization: "Basic " + Buffer.from(subject + ":" + password).toString("base64") };
}

test.afterAll(async () => { await database().$disconnect(); });

test("browser can enter the admin area with its own credentials", async ({ browser }) => {
  const page = await browser.newPage({ httpCredentials: { username: "demo-admin", password: config.ADMIN_PASSWORD } });
  await page.goto("http://127.0.0.1:3319");
  await page.getByRole("link", { name: "Admin access" }).click();
  await expect(page.locator("body")).toContainText('"role":"ADMIN"');
  await page.close();
});

test("roles, deactivation, repeat seed and scoped reset use current database state", async ({ request }) => {
  const admin = credentials("demo-admin", config.ADMIN_PASSWORD);
  const analyst = credentials("demo-analyst", config.ANALYST_PASSWORD);
  const access = (area: string, headers: Record<string, string> = {}) =>
    request.get("/api/staff/" + area, { headers });
  const staff = database().user;
  expect(await staff.count()).toBe(2);
  expect((await access("admin")).status()).toBe(401);
  expect((await access("admin", credentials("demo-admin", config.ANALYST_PASSWORD))).status()).toBe(401);
  expect((await access("admin", { ...analyst, "x-role": "ADMIN" })).status()).toBe(403);
  expect((await access("analyst", admin)).status()).toBe(403);
  const before = await (await access("analyst", analyst)).json();
  expect(before.data.role).toBe("ANALYST");
  await staff.update({ where: { id: before.data.id }, data: { active: false } });
  execFileSync("pnpm", ["db:seed"]);
  expect((await access("analyst", analyst)).status()).toBe(401);
  execFileSync("pnpm", ["db:reset"]);
  const after = await (await access("analyst", analyst)).json();
  expect(after.data).toEqual(before.data);
  expect((await access("admin", admin)).status()).toBe(200);
  expect(await staff.count()).toBe(2);
});
