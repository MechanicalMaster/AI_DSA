import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { borrowerCase } from "../helpers/borrower-case";
import { fillProfile } from "../helpers/profile";
import { database } from "../../src/server/db";
import { readBorrowerProfile } from "../../src/domain/borrower-profile/service";

test.afterAll(async () => { await database().$disconnect(); });

test("borrower funding stays a scoped draft across reload until explicit confirmation", async ({ page, context }) => {
  test.skip(process.env.DIY_CONVERSATION !== "true", "Enable the guided funding flag for this test");
  const { id, token } = await borrowerCase();
  await context.addCookies([{ name: "borrower", value: token, url: "http://127.0.0.1:3319", httpOnly: true }]);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => { throw new DOMException("Microphone permission denied", "NotAllowedError"); },
    });
  });
  await page.goto("/borrower");

  const path = "/api/borrower/applications/" + id + "/funding-conversation";
  const origin = "http://127.0.0.1:3319";
  const get = async () => (await (await page.request.get(path)).json()).data;
  const post = (data: object) => page.request.post(path, { data, headers: { origin } });
  const initial = await get();
  const command = {
    requestId: randomUUID(), applicationVersion: initial.applicationVersion, checkpointVersion: initial.version,
    action: "ANSWER", field: "purpose", value: "Inventory",
  };
  expect((await post({ ...command, value: "<script>" })).status()).toBe(422);
  expect((await post(command)).status()).toBe(200);
  expect((await post(command)).status()).toBe(200);
  expect((await post({ ...command, requestId: randomUUID() })).status()).toBe(409);
  const foreign = await borrowerCase();
  expect((await page.request.get(path.replace(id, foreign.id))).status()).toBe(404);

  const panel = page.getByRole("region", { name: "Funding questions" });
  await page.reload();
  const voice = process.env.DIY_VOICE === "true";
  const start = panel.getByRole("button", { name: voice ? "Start with voice" : "Open funding questions" });
  await expect(start).toBeVisible();
  expect(await panel.evaluate(el => Boolean(el.compareDocumentPosition(document.querySelector("#identity")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await start.click();
  await expect(panel.getByRole("heading", { name: /How much funding/ })).toBeFocused();
  if (process.env.DIY_VOICE === "true") {
    await expect(panel.getByRole("button", { name: "Record answer" })).toBeDisabled();
    await panel.getByLabel(/I agree to OpenAI processing/).check();
    await panel.getByRole("button", { name: "Record answer" }).click();
    await expect(panel.getByRole("status").filter({ hasText: /Microphone permission denied/ })).toBeVisible();
  }
  await panel.getByLabel("Your answer").fill("3000000");
  await panel.getByRole("button", { name: "Save and continue" }).click();
  await panel.getByRole("combobox", { name: "Your answer" }).selectOption("UNKNOWN");
  await panel.getByRole("button", { name: "Save and continue" }).click();
  await expect(panel.getByRole("heading", { name: "Review your funding answers" })).toBeFocused();
  await expect(panel.getByText("INR 3000000.00")).toBeVisible();
  expect((await readBorrowerProfile(token, id)).saved?.profile.funding).toBeUndefined();
  await expect(panel.getByRole("button", { name: "Confirm funding details" })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await panel.screenshot({ path: "/tmp/creditos-r02-funding-mobile.png" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await panel.screenshot({ path: "/tmp/creditos-r02-funding-desktop.png" });
  await expect(panel.getByLabel("I confirm these funding details.")).toBeDisabled();
  await fillProfile(page);
  await expect(panel.getByLabel("I confirm these funding details.")).toBeEnabled();
  await expect(panel.getByText("INR 3000000.00")).toBeVisible();
  await panel.getByLabel("I confirm these funding details.").check();
  await panel.getByRole("button", { name: "Confirm funding details" }).click();
  await expect(panel.getByRole("status")).toHaveText("Funding details confirmed and saved.");
  expect((await readBorrowerProfile(token, id)).saved?.profile.funding).toMatchObject({
    purpose: "Inventory", requestedAmount: "3000000.00", ccStatus: "UNKNOWN", limit: null, outstanding: null,
  });
});

test("guided speech requires consent for the current checkpoint and never saves a declaration", async () => {
  test.skip(process.env.DIY_CONVERSATION !== "true" || process.env.DIY_VOICE !== "true", "Enable both flags");
  const { transcribeAnswer, voiceConsentVersion } = await import("../../src/domain/onboarding/voice");
  const { fundingConversation, changeFundingConversation } = await import("../../src/domain/borrower-profile/funding-conversation");
  const { id, token } = await borrowerCase();
  const first = await fundingConversation(token, id);
  const audio = new File(["synthetic-test"], "answer.webm", { type: "audio/webm" });
  const input = { expectedVersion: first.applicationVersion, checkpointVersion: first.version,
    requestId: randomUUID(), field: "funding_purpose", language: "hi", consent: voiceConsentVersion };
  let providerCalls = 0;
  const provider = async () => { providerCalls++; return "इन्वेंटरी"; };
  await expect(transcribeAnswer(token, id, { ...input, consent: false }, audio, provider)).rejects.toThrow();
  await expect(transcribeAnswer(token, id, { ...input, field: "requested_amount" }, audio, provider)).rejects.toMatchObject({ status: 409 });
  expect(providerCalls).toBe(0);
  await expect(transcribeAnswer(token, id, input, audio, provider)).resolves.toEqual({
    value: "Inventory", valid: true, transcript: "इन्वेंटरी",
  });
  const consent = await database().release_consent_events.findUniqueOrThrow({ where: { id: input.requestId } });
  expect(consent).toMatchObject({ purpose: "RECORD", scope: "DIY", granted: true, application_id: id });
  expect(await fundingConversation(token, id)).toEqual(first);
  expect((await readBorrowerProfile(token, id)).saved?.profile.funding).toBeUndefined();
  await expect(transcribeAnswer(token, id, { ...input, requestId: randomUUID(), language: "en" }, audio, async () => {
    await changeFundingConversation(token, id, {
      action: "ANSWER", field: "purpose", value: "Equipment", requestId: randomUUID(),
      applicationVersion: first.applicationVersion, checkpointVersion: first.version,
    });
    return "Inventory";
  })).rejects.toMatchObject({ status: 409 });
  expect((await fundingConversation(token, id)).answers.purpose).toBe("Equipment");
});
