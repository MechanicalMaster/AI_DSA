import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { borrowerCase } from "../helpers/borrower-case";
import { database } from "../../src/server/db";
import { fundingConversation, proposeFundingTurn } from "../../src/domain/borrower-profile/funding-conversation";
import { readBorrowerProfile } from "../../src/domain/borrower-profile/service";

test.skip(process.env.BORROWER_REALTIME_VOICE !== "true", "Enable the continuous voice rollout flag");
test.afterAll(async () => { await database().$disconnect(); });

test("mobile Realtime UI requests consent once and stays usable when microphone permission is denied", async ({ page, context, baseURL }, info) => {
  const { id, token } = await borrowerCase();
  await context.addCookies([{ name: "borrower", value: token, url: baseURL!, httpOnly: true }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => { throw new DOMException("Microphone permission denied", "NotAllowedError"); },
    });
  });
  await page.goto("/borrower#assistant");
  await expect(page.getByRole("button", { name: "Start conversation" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /record answer|hear question|stop playback/i })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("voice-ready-mobile.png"), animations: "disabled" });
  await page.getByLabel(/I agree to OpenAI processing/).check();
  await page.getByRole("button", { name: "Start conversation" }).click();
  await expect(page.getByText("Microphone permission denied")).toBeVisible();
  await expect(page.getByText("Microphone off")).toBeVisible();
  await expect(page.getByLabel("What would you like to know?")).toBeVisible();

  const route = `/api/borrower/applications/${id}/realtime`;
  const headers = { origin: baseURL! };
  expect((await page.request.post(route, { headers, data: { action: "START", sdp: "v=0", consent: "missing" } })).status()).toBe(400);
  expect((await page.request.post(route, { headers, data: { action: "START", sdp: "v=0", consent: "borrower-realtime-v1" } })).status()).toBe(503);
  expect((await page.request.get(route, { headers: { "X-Borrower-Voice": randomUUID() } })).status()).toBe(410);
  const other = await borrowerCase();
  expect((await page.request.get(route.replace(id, other.id))).status()).toBe(404);
});

test("a batch creates scoped, resumable draft proposals without granting any declaration", async ({ page, context, baseURL }) => {
  const { id, token } = await borrowerCase();
  const before = await fundingConversation(token, id);
  const command = { requestId: randomUUID(), action: "VOICE_PROPOSALS", turnId: "item_test",
    checkpointVersion: before.version, applicationVersion: before.applicationVersion,
    proposals: [{ field: "purpose", value: "Inventory" }, { field: "requestedAmount", value: "3000000.00" }] };
  await context.addCookies([{ name: "borrower", value: token, url: baseURL!, httpOnly: true }]);
  expect((await page.request.post(`/api/borrower/applications/${id}/funding-conversation`, { headers: { origin: baseURL! }, data: command })).status()).toBe(400);
  const other = await borrowerCase();
  await expect(proposeFundingTurn(other.token, id, command)).rejects.toMatchObject({ status: 404 });
  const result = await proposeFundingTurn(token, id, command);
  expect(await proposeFundingTurn(token, id, command)).toEqual(result);
  await expect(proposeFundingTurn(token, id, { ...command, requestId: randomUUID() })).rejects.toMatchObject({ status: 409 });
  expect((await fundingConversation(token, id)).answers).toMatchObject({ purpose: "Inventory", requestedAmount: "3000000.00" });
  expect((await readBorrowerProfile(token, id)).legacy.requested_amount).toBeUndefined();
  await page.goto("/borrower#assistant");
  await page.getByRole("button", { name: "Financing details" }).click();
  await expect(page.getByRole("heading", { name: "Do you already use cash credit?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start conversation" })).toBeVisible();
});

test("WebRTC events drive the conversation and text, mute, pause and end control capture", async ({ page, context, baseURL }) => {
  const { token } = await borrowerCase();
  await context.addCookies([{ name: "borrower", value: token, url: baseURL!, httpOnly: true }]);
  const requests: string[] = [];
  await page.route("**/api/borrower/applications/*/realtime", async route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: { data: { revision: 1, card: "documents" } } });
    const command = request.postDataJSON();
    requests.push(command.action);
    return route.fulfill({ json: { data: command.action === "START" ? { key: "synthetic", sdp: "v=0" } : { ok: true } } });
  });
  await page.addInitScript(() => {
    const tracks: Array<{ stopped: boolean; stop: () => void }> = [];
    const channel = { readyState: "connecting", onopen: undefined as (() => void) | undefined,
      onmessage: undefined as ((e: { data: string }) => void) | undefined, close: () => { channel.readyState = "closed"; } };
    const browser = window as typeof window & { injectVoiceEvent?: (data: object) => void; captureStopped?: () => boolean };
    browser.injectVoiceEvent = data => channel.onmessage?.({ data: JSON.stringify(data) });
    browser.captureStopped = () => tracks.length > 0 && tracks.every(track => track.stopped);
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => {
      const track = { stopped: false, stop() { this.stopped = true; } };
      tracks.push(track);
      return { getAudioTracks: () => [track], getTracks: () => [track] };
    } });
    Object.defineProperty(window, "RTCPeerConnection", { value: function () {
      return {
        connectionState: "connected", createOffer: async () => ({ type: "offer", sdp: "v=0" }),
        addTrack: () => ({ replaceTrack: async () => {} }),
        createDataChannel: () => channel, setLocalDescription: async () => {}, close: () => {},
        setRemoteDescription: async () => { channel.readyState = "open"; channel.onopen?.(); },
      };
    } });
  });
  await page.goto("/borrower#assistant");
  const voice = page.getByRole("region", { name: "Conversational voice" });
  await voice.getByLabel(/I agree to OpenAI processing/).check();
  await voice.getByRole("button", { name: "Start conversation" }).click();
  await expect(voice.getByRole("heading", { name: "Listening" })).toBeVisible();
  async function event(type: string, rest: object = {}) {
    await page.evaluate(event => (window as unknown as { injectVoiceEvent: (data: object) => void }).injectVoiceEvent(event), { type, ...rest });
  }
  await event("input_audio_buffer.speech_stopped");
  await expect(voice.getByRole("heading", { name: "Thinking" })).toBeVisible();
  await event("output_audio_buffer.started");
  await expect(voice.getByRole("heading", { name: "Speaking" })).toBeVisible();
  await event("input_audio_buffer.speech_started");
  await event("output_audio_buffer.cleared");
  await expect(voice.getByRole("heading", { name: "Listening" })).toBeVisible();
  await expect(voice).toHaveAttribute("data-interrupt-ms", /\d+/);
  await expect(voice.getByRole("heading", { name: "Leave the paperwork to us." })).toBeVisible();
  const upload = page.waitForResponse(response => response.url().endsWith("/documents") && response.request().method() === "POST");
  await voice.getByLabel("Business PDFs").setInputFiles("fixtures/shree-electricals/financials.pdf");
  expect((await upload).status()).toBe(201);
  await expect(voice.getByRole("button", { name: "End session" })).toBeVisible();
  await voice.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(voice.getByRole("heading", { name: "Paused" })).toBeVisible();
  const captureStopped = () => page.evaluate(() => (window as unknown as { captureStopped: () => boolean }).captureStopped());
  await expect.poll(captureStopped).toBe(true);
  await voice.getByRole("button", { name: "Keyboard" }).click();
  await voice.getByLabel("Message your assistant").fill("What documents are missing?");
  await voice.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => requests.includes("TEXT")).toBe(true);
  await voice.getByRole("button", { name: "Use voice" }).click();
  await expect(voice.getByText("Microphone on")).toBeVisible();
  await expect.poll(captureStopped).toBe(false);
  await voice.getByRole("button", { name: "Mute", exact: true }).click();
  await expect.poll(captureStopped).toBe(true);
  await voice.getByRole("button", { name: "End session" }).click();
  await expect(voice.getByText("Microphone off")).toBeVisible();
  await expect.poll(() => requests.includes("END")).toBe(true);
  expect(requests.filter(action => action === "START")).toHaveLength(1);
});
