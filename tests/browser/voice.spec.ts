import { VoiceRejected } from "../../src/adapters/voice";
import { issueInvitation } from "../../src/domain/borrower/service";
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { database } from "../../src/server/db";
import { previewLeads, commitLeads } from "../../src/domain/leads/service";
import {
  startCall,
  voiceTurn,
  inviteFromCall,
  endCall,
  suppressLead,
  connectCall,
} from "../../src/domain/voice/service";
import { transaction } from "../../src/domain/cam/service";
import {
  claimAuthMailJob,
  processAuthMailJob,
} from "../../src/domain/borrower/jobs";
import { jobConnection } from "../../src/workflows/document-jobs";
async function leads() {
  const admin = await database().user.findUniqueOrThrow({
    where: { authSubject: "demo-admin" },
  });
  const preview = await previewLeads(
    admin.id,
    new File(
      [await readFile("fixtures/shree-electricals/leads.xlsx")],
      "leads.xlsx",
    ),
  );
  await commitLeads(admin.id, {
    previewToken: preview.previewToken,
    requestId: randomUUID(),
  });
  return {
    admin,
    rows: await database().leads.findMany({
      where: { tenant_id: admin.tenantId },
      orderBy: { lead_ref: "asc" },
    }),
  };
}
const input = (version: number) => ({
  expectedVersion: version,
  requestId: randomUUID(),
  language: "en" as const,
  processingConsent: true as const,
  scriptApproved: true as const,
  contactNote:
    "Synthetic test participant explicitly consented to this browser demo and audio processing.",
});
test.afterAll(async () => {
  await database().$disconnect();
});
test("web voice: separate consents, replay dedupe, one application/invite, and role guards", async ({
  page,
}) => {
  const { admin, rows } = await leads(),
    lead = rows.find((l) => l.status === "IMPORTED")!,
    analyst = await database().user.findUniqueOrThrow({
      where: { authSubject: "demo-analyst" },
    });
  await expect(
    startCall(analyst.id, lead.id, input(lead.version)),
  ).rejects.toMatchObject({ status: 403 });
  const command = input(lead.version),
    [a, b] = await Promise.all([
      startCall(admin.id, lead.id, command),
      startCall(admin.id, lead.id, command),
    ]);
  expect(a.callId).toBe(b.callId);
  let dialed = 0;
  await expect(
    connectCall(admin.id, a.callId, "v=0\r\n", async () => {
      dialed++;
      throw new Error();
    }),
  ).rejects.toMatchObject({ status: 409 });
  expect(dialed).toBe(0);
  await expect(inviteFromCall(admin.id, a.callId)).rejects.toMatchObject({
    status: 422,
  });
  const first = randomUUID();
  await voiceTurn(a.callId, first, "yes", "replay");
  await voiceTurn(a.callId, first, "yes", "replay");
  for (const text of ["yes", "yes", "borrower@example.test", "yes", "yes"])
    await voiceTurn(a.callId, randomUUID(), text, "replay");
  const [one, two] = await Promise.all([
    inviteFromCall(admin.id, a.callId),
    inviteFromCall(admin.id, a.callId),
  ]);
  expect(one.applicationId).toBe(two.applicationId);
  expect(
    await database().applications.count({ where: { lead_id: lead.id } }),
  ).toBe(1);
  expect(
    await database().invitations.count({
      where: { application_id: one.applicationId },
    }),
  ).toBe(1);
  expect(
    await database().auth_mail.count({
      where: { application_id: one.applicationId, kind: "INVITATION" },
    }),
  ).toBe(1);
  const events = await database().voice_events.findMany({
    where: { call_id: a.callId },
  });
  expect(events.filter((e) => e.transcript !== null).length).toBe(4);
  expect(
    events.find((e) => e.provider_event_id === first)?.transcript,
  ).toBeNull();
  const queue = await jobConnection();
  try {
    for (
      let j = await claimAuthMailJob(queue);
      j;
      j = await claimAuthMailJob(queue)
    )
      await processAuthMailJob(j);
  } finally {
    await queue.end();
  }
  await page.goto("/");
  await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Signed in as Admin.")).toBeVisible();
  await page.goto("/leads/" + lead.id);
  await expect(
    page.getByRole("link", { name: "Open linked application" }),
  ).toBeVisible();
  await expect(page.getByText("HIGH", { exact: false })).toBeVisible();
  await page.screenshot({
    path: "/tmp/creditos-t14-web-call.png",
    fullPage: true,
  });
});
test("web voice negatives: no transcript without retention permission, callback, opt-out and cross-tenant isolation", async () => {
  const { admin, rows } = await leads();
  let available = rows.filter((l) => l.status === "IMPORTED");
  expect(available.length).toBeGreaterThanOrEqual(3);
  const callbackLead = available[0],
    call = await startCall(
      admin.id,
      callbackLead.id,
      input(callbackLead.version),
    );
  for (const text of [
    "yes",
    "yes",
    "stop recording",
    "callback",
    new Date(Date.now() + 86400000).toISOString().slice(0, 10) + " 10:30",
  ])
    await voiceTurn(call.callId, randomUUID(), text, "replay");
  const saved = await database().voice_calls.findUniqueOrThrow({
    where: { id: call.callId },
  });
  expect(saved.disposition).toBe("CALLBACK_REQUESTED");
  expect(saved.callback_at).not.toBeNull();
  expect(
    await database().voice_events.count({
      where: { call_id: call.callId, transcript: { not: null } },
    }),
  ).toBe(0);
  await expect(inviteFromCall(admin.id, call.callId)).rejects.toMatchObject({
    status: 422,
  });
  const opt = available[1],
    c = await startCall(admin.id, opt.id, input(opt.version));
  await voiceTurn(c.callId, randomUUID(), "do not call", "replay");
  await expect(
    startCall(
      admin.id,
      opt.id,
      input(
        (await database().leads.findUniqueOrThrow({ where: { id: opt.id } }))
          .version,
      ),
    ),
  ).rejects.toMatchObject({ status: 422 });
  const blank = available[2],
    noanswer = await startCall(admin.id, blank.id, input(blank.version));
  await endCall(admin.id, noanswer.callId);
  expect(
    (
      await database().voice_calls.findUniqueOrThrow({
        where: { id: noanswer.callId },
      })
    ).disposition,
  ).toBe("NO_ANSWER");
  const foreign = await database().user.create({
    data: {
      authSubject: "voice-foreign-" + randomUUID(),
      role: "ADMIN",
      tenantId: randomUUID(),
    },
  });
  await expect(startCall(foreign.id, blank.id, input(1))).rejects.toMatchObject(
    { status: 404 },
  );
  await expect(inviteFromCall(foreign.id, call.callId)).rejects.toMatchObject({
    status: 404,
  });
  await expect(
    transaction(async (db) => {
      await db.query(
        "INSERT INTO voice_events(id,call_id,provider_event_id,kind,transcript) VALUES($1,$2,$3,'bad','not permitted')",
        [randomUUID(), noanswer.callId, randomUUID()],
      );
    }),
  ).rejects.toThrow("Transcript retention not permitted");
});
test("web voice UI replay has real consent actions and opt-out cancels a queued invitation", async ({
  page,
}) => {
  const { admin, rows } = await leads(),
    lead = rows.find((l) => l.status === "IMPORTED")!;
  expect(lead).toBeTruthy();
  await page.goto("/");
  await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Signed in as Admin.")).toBeVisible();
  await page.goto("/leads/" + lead.id);
  await page
    .getByLabel("Prior contact permission source")
    .fill(
      "Synthetic participant is present and consents to the web voice demo.",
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
    "no",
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
  const latest = await database().leads.findUniqueOrThrow({
    where: { id: lead.id },
  });
  await suppressLead(admin.id, lead.id, {
    expectedVersion: latest.version,
    requestId: randomUUID(),
    optOut: true,
    note: "Synthetic participant revoked contact permission before invitation dispatch.",
  });
  const app = await database().applications.findUniqueOrThrow({
    where: { lead_id: lead.id },
  });
  expect(
    (
      await database().auth_mail.findFirstOrThrow({
        where: { application_id: app.id },
      })
    ).status,
  ).toBe("CANCELLED");
  await expect(
    issueInvitation(admin.id, app.id, {
      email: "borrower@example.test",
      emailConfirmed: true,
      inviteConsent: true,
      consentNote:
        "Synthetic request after explicit contact suppression must be blocked.",
      expectedVersion: app.version,
      requestId: randomUUID(),
    }),
  ).rejects.toMatchObject({ status: 422 });
  expect(
    (
      await database().invitations.findFirstOrThrow({
        where: { application_id: app.id },
      })
    ).revoked_at,
  ).not.toBeNull();
});

test("provider rejection and uncertain connection are visible and never automatically retried", async () => {
  const { admin, rows } = await leads(),
    lead = rows.find((l) => l.status === "NO_ANSWER")!;
  expect(lead).toBeTruthy();
  const old = {
    VOICE_MODE: process.env.VOICE_MODE,
    VOICE_REALTIME_MODEL: process.env.VOICE_REALTIME_MODEL,
    LLM_API_KEY: process.env.LLM_API_KEY,
  };
  try {
    Object.assign(process.env, {
      VOICE_MODE: "live",
      VOICE_REALTIME_MODEL: "isolated-model",
      LLM_API_KEY: "isolated-key",
    });
    let attempts = 0;
    const first = await startCall(admin.id, lead.id, input(lead.version));
    await expect(
      connectCall(admin.id, first.callId, "v=0\r\n", async () => {
        attempts++;
        throw new VoiceRejected("Rejected");
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(
      (
        await database().voice_calls.findUniqueOrThrow({
          where: { id: first.callId },
        })
      ).status,
    ).toBe("ERROR");
    const current = await database().leads.findUniqueOrThrow({
        where: { id: lead.id },
      }),
      second = await startCall(admin.id, lead.id, input(current.version));
    await expect(
      connectCall(admin.id, second.callId, "v=0\r\n", async () => {
        attempts++;
        throw new Error("Acknowledgement lost");
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(
      (
        await database().voice_calls.findUniqueOrThrow({
          where: { id: second.callId },
        })
      ).status,
    ).toBe("UNKNOWN_DELIVERY");
    await expect(
      startCall(
        admin.id,
        lead.id,
        input(
          (await database().leads.findUniqueOrThrow({ where: { id: lead.id } }))
            .version,
        ),
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(attempts).toBe(2);
    expect(
      await database().applications.count({ where: { lead_id: lead.id } }),
    ).toBe(0);
    await endCall(admin.id, second.callId);
  } finally {
    for (const [key, value] of Object.entries(old))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
});
