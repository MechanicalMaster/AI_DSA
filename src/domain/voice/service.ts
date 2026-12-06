import { VoiceRejected } from "../../adapters/voice";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction, event } from "../cam/service";
import { queueAuthMail } from "../borrower/service";
import { authHash, opaqueToken } from "../borrower/crypto";
import { allowedRecipient, emailPrerequisites } from "../../adapters/email";
import {
  voiceMode,
  voicePrerequisites,
  voiceAdapter,
  type VoiceAdapter,
} from "../../adapters/voice";
import { WorkflowError } from "../../workflows/transition";
import {
  advance,
  prompt,
  faq,
  dialogueVersion,
  type Dialogue,
} from "./dialogue";
export async function adminLead(db: pg.Client, actorId: string, id: string) {
  const actor = (
    await db.query(
      "SELECT * FROM users WHERE id=$1 AND active AND role='ADMIN'",
      [actorId],
    )
  ).rows[0];
  if (!actor) throw new WorkflowError(403, "Active admin access required.");
  const lead = (
    await db.query(
      "SELECT * FROM leads WHERE id=$1 AND tenant_id=$2 FOR UPDATE",
      [z.uuid().parse(id), actor.tenant_id],
    )
  ).rows[0];
  if (!lead) throw new WorkflowError(404, "Lead unavailable.");
  return lead;
}
async function leadEvent(
  db: pg.Client,
  leadId: string,
  actorId: string,
  type: string,
  key: string,
  payload: object,
) {
  await db.query(
    "INSERT INTO lead_events(id,lead_id,actor_id,type,payload,idempotency_key) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(idempotency_key) DO NOTHING",
    [
      randomUUID(),
      leadId,
      actorId,
      type,
      { schemaVersion: 1, ...payload },
      key,
    ],
  );
}
export async function startCall(actorId: string, leadId: string, raw: unknown) {
  const input = z
    .object({
      requestId: z.uuid(),
      expectedVersion: z.number().int().positive(),
      language: z.enum(["en", "hi"]),
      processingConsent: z.literal(true),
      scriptApproved: z.literal(true),
      contactNote: z.string().trim().min(10).max(1000),
    })
    .strict()
    .parse(raw);
  return transaction(async (db) => {
    const lead = await adminLead(db, actorId, leadId);
    const old = (
      await db.query(
        "SELECT * FROM voice_calls WHERE lead_id=$1 AND request_key=$2",
        [lead.id, input.requestId],
      )
    ).rows[0];
    if (old) {
      if (
        old.actor_id !== actorId ||
        old.language !== input.language ||
        old.contact_note !== input.contactNote
      )
        throw new WorkflowError(409, "Request key already used.");
      return { callId: old.id, mode: old.mode };
    }
    if (lead.suppressed_at)
      throw new WorkflowError(
        422,
        "This lead opted out. Further contact is suppressed.",
      );
    if (["INVITED", "CONVERTED"].includes(lead.status))
      throw new WorkflowError(
        422,
        "An invitation already exists for this lead.",
      );
    if (lead.version !== input.expectedVersion)
      throw new WorkflowError(
        409,
        "Lead changed. Refresh before starting a call.",
      );
    await db.query(
      "UPDATE voice_calls SET status='ERROR',disposition=COALESCE(disposition,'ERROR'),issue='Session expired. Manual action required.',ended_at=now() WHERE lead_id=$1 AND status IN ('PENDING','CONNECTING','ACTIVE','UNKNOWN_DELIVERY') AND expires_at<=now()",
      [lead.id],
    );
    if (
      (
        await db.query(
          "SELECT id FROM voice_calls WHERE lead_id=$1 AND status IN ('PENDING','CONNECTING','ACTIVE','UNKNOWN_DELIVERY')",
          [lead.id],
        )
      ).rowCount
    )
      throw new WorkflowError(
        409,
        "A call is active or its connection is uncertain. End or wait for expiry; do not retry automatically.",
      );
    try {
      voicePrerequisites();
    } catch {
      throw new WorkflowError(
        422,
        "Browser voice needs LLM_API_KEY and VOICE_REALTIME_MODEL; use explicit replay until configured.",
      );
    }
    const id = randomUUID(),
      mode = voiceMode();
    if (!["replay", "live"].includes(mode))
      throw new WorkflowError(422, "Invalid voice mode.");
    await db.query(
      "INSERT INTO voice_calls(id,lead_id,actor_id,request_key,mode,language,contact_note,processing_consent,status) VALUES($1,$2,$3,$4,$5,$6,$7,true,$8)",
      [
        id,
        lead.id,
        actorId,
        input.requestId,
        mode,
        input.language,
        input.contactNote,
        mode === "replay" ? "ACTIVE" : "PENDING",
      ],
    );
    await db.query(
      "UPDATE leads SET status='CALLING',version=version+1,updated_at=now() WHERE id=$1",
      [lead.id],
    );
    await leadEvent(db, lead.id, actorId, "call.requested", "call/" + id, {
      callId: id,
      mode,
      transport: "WEBRTC",
      dialogueVersion,
      processingConsent: true,
      scriptApproved: true,
    });
    return { callId: id, mode };
  });
}
export async function connectCall(
  actorId: string,
  id: string,
  sdp: string,
  adapter: VoiceAdapter = voiceAdapter,
) {
  z.string().startsWith("v=0").max(131072).parse(sdp);
  const call = await transaction(async (db) => {
    const ref = (
      await db.query("SELECT lead_id FROM voice_calls WHERE id=$1", [
        z.uuid().parse(id),
      ])
    ).rows[0];
    if (!ref) throw new WorkflowError(404, "Call unavailable.");
    const lead = await adminLead(db, actorId, ref.lead_id);
    const c = (
      await db.query("SELECT * FROM voice_calls WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (
      c.actor_id !== actorId ||
      c.mode !== "live" ||
      c.status !== "PENDING" ||
      c.expires_at <= new Date() ||
      lead.suppressed_at
    )
      throw new WorkflowError(409, "Call cannot be connected or retried.");
    voicePrerequisites();
    await db.query("UPDATE voice_calls SET status='CONNECTING' WHERE id=$1", [
      id,
    ]);
    return c;
  });
  try {
    const result = await adapter({ id, sdp, language: call.language });
    await transaction(async (db) => {
      const saved = await db.query(
        "UPDATE voice_calls SET status='ACTIVE',provider_id=$2,provider_model=$3 WHERE id=$1 AND status='CONNECTING' AND expires_at>now() RETURNING id",
        [id, result.providerId, result.model],
      );
      if (!saved.rowCount)
        throw new WorkflowError(409, "Call ended during connection.");
    });
    return { sdp: result.sdp };
  } catch (error) {
    const rejected = error instanceof VoiceRejected;
    await transaction(async (db) => {
      const changed = await db.query(
        "UPDATE voice_calls SET status=$2,disposition=$3,ended_at=CASE WHEN $2='ERROR' THEN now() ELSE ended_at END,issue=$4 WHERE id=$1 AND status='CONNECTING' RETURNING lead_id",
        [
          id,
          rejected ? "ERROR" : "UNKNOWN_DELIVERY",
          rejected ? "ERROR" : null,
          rejected
            ? "Provider rejected session; check account/billing/model access. Manual retry only."
            : "Voice connection uncertain. Close the browser session; no automatic retry.",
        ],
      );
      if (rejected && changed.rowCount)
        await db.query(
          "UPDATE leads SET status='ERROR',version=version+1 WHERE id=$1 AND status='CALLING'",
          [changed.rows[0].lead_id],
        );
    });
    throw new WorkflowError(
      422,
      rejected
        ? "Voice provider rejected session. Check account, billing and model access."
        : "Voice connection uncertain. Close this session; do not retry automatically.",
    );
  }
}
async function inviteIn(db: pg.Client, call: any, lead: any) {
  if (process.env.MODE === "live" && call.mode !== "live")
    throw new WorkflowError(
      422,
      "Live invitations require live voice evidence; replay cannot trigger external mail.",
    );
  if (call.application_id)
    return { applicationId: call.application_id as string };
  if (
    lead.suppressed_at ||
    call.disposition !== "INTERESTED" ||
    !call.invite_consent ||
    !call.confirmed_email
  )
    throw new WorkflowError(
      422,
      "Explicit interest, confirmed email and invitation permission are required.",
    );
  let email: string;
  try {
    email = allowedRecipient(call.confirmed_email);
    emailPrerequisites();
  } catch {
    throw new WorkflowError(
      422,
      "Invitation not queued: configure the exact test-email allowlist and sender prerequisites.",
    );
  }
  const existing = (
    await db.query("SELECT id FROM applications WHERE lead_id=$1", [lead.id])
  ).rows[0];
  if (existing)
    throw new WorkflowError(409, "This lead already has an application.");
  const borrower = randomUUID(),
    app = randomUUID(),
    invitation = randomUUID(),
    token = opaqueToken();
  await db.query(
    "INSERT INTO borrowers(id,tenant_id,display_name) VALUES($1,$2,$3)",
    [borrower, lead.tenant_id, lead.business_name],
  );
  await db.query(
    "INSERT INTO applications(id,tenant_id,borrower_id,lead_id) VALUES($1,$2,$3,$4)",
    [app, lead.tenant_id, borrower, lead.id],
  );
  await db.query(
    "INSERT INTO invitations(id,application_id,email,token_hash,expires_at,consent_note,created_by,request_key) VALUES($1,$2,$3,$4,now()+interval '72 hours',$5,$6,$7)",
    [
      invitation,
      app,
      email,
      authHash("invite", token),
      "Explicit invitation consent from web call " + call.id,
      call.actor_id,
      call.request_key,
    ],
  );
  await queueAuthMail(
    db,
    { id: invitation, application_id: app, email },
    { kind: "INVITATION", token },
    call.actor_id,
  );
  await db.query(
    "UPDATE voice_calls SET application_id=$2,issue=NULL WHERE id=$1",
    [call.id, app],
  );
  await db.query(
    "UPDATE leads SET status='INVITED',version=version+1,email=$2,updated_at=now() WHERE id=$1",
    [lead.id, email],
  );
  await event(
    db,
    app,
    call.actor_id,
    "application.created",
    "voice-application/" + lead.id,
    { schemaVersion: 1, origin: "WEB_CALL", callId: call.id, leadId: lead.id },
  );
  await event(
    db,
    app,
    call.actor_id,
    "invitation.created",
    "voice-invite/" + lead.id,
    {
      schemaVersion: 1,
      callId: call.id,
      leadId: lead.id,
      invitationId: invitation,
      manualStart: false,
    },
  );
  await leadEvent(
    db,
    lead.id,
    call.actor_id,
    "invite.requested",
    "voice-invite/" + lead.id,
    { applicationId: app, callId: call.id, invitationId: invitation },
  );
  return { applicationId: app };
}
export async function inviteFromCall(actorId: string, id: string) {
  return transaction(async (db) => {
    const ref = (
      await db.query("SELECT lead_id FROM voice_calls WHERE id=$1", [
        z.uuid().parse(id),
      ])
    ).rows[0];
    if (!ref) throw new WorkflowError(404, "Call unavailable.");
    const lead = await adminLead(db, actorId, ref.lead_id);
    const call = (
      await db.query("SELECT * FROM voice_calls WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    return inviteIn(db, call, lead);
  });
}
export async function voiceTurn(
  id: string,
  eventId: string,
  text: string,
  source: "provider" | "replay",
  controllerToken?: string,
) {
  z.string().min(1).max(160).parse(eventId);
  z.string().trim().min(1).max(2000).parse(text);
  return transaction(async (db) => {
    const ref = (
      await db.query("SELECT lead_id FROM voice_calls WHERE id=$1", [id])
    ).rows[0];
    if (!ref) throw new WorkflowError(404, "Call unavailable.");
    const lead = (
      await db.query("SELECT * FROM leads WHERE id=$1 FOR UPDATE", [
        ref.lead_id,
      ])
    ).rows[0];
    const call = (
      await db.query("SELECT * FROM voice_calls WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (
      (source === "replay" && call.mode !== "replay") ||
      (source === "provider" &&
        (call.mode !== "live" ||
          call.controller_token !== controllerToken ||
          !call.lease_until ||
          call.lease_until <= new Date()))
    )
      throw new WorkflowError(403, "Trusted call controller required.");
    if (
      (
        await db.query(
          "SELECT id FROM voice_events WHERE call_id=$1 AND provider_event_id=$2",
          [id, eventId],
        )
      ).rowCount
    )
      return {
        text: prompt(call),
        done: call.stage === "DONE",
        duplicate: true,
        language: call.language,
      };
    if (
      !(
        await db.query(
          "SELECT id FROM users WHERE id=$1 AND active AND role='ADMIN'",
          [call.actor_id],
        )
      ).rowCount
    )
      throw new WorkflowError(403, "Call operator is no longer active.");
    if (
      call.status !== "ACTIVE" ||
      call.expires_at <= new Date() ||
      lead.suppressed_at
    )
      throw new WorkflowError(409, "Call ended or expired.");
    if (call.version > 40)
      throw new WorkflowError(
        422,
        "Conversation limit reached. End this call.",
      );
    const before = call as Dialogue,
      candidate = advance(before, text),
      answer =
        JSON.stringify(candidate) === JSON.stringify(before)
          ? faq(text, call.language)
          : null,
      next = candidate;
    await db.query(
      "UPDATE voice_calls SET stage=$2,language=$3,record_consent=$4,candidate_email=$5,confirmed_email=$6,invite_consent=$7,callback_at=$8,disposition=$9,version=version+1 WHERE id=$1",
      [
        id,
        next.stage,
        next.language,
        next.record_consent,
        next.candidate_email,
        next.confirmed_email,
        next.invite_consent,
        next.callback_at,
        next.disposition,
      ],
    );
    // No raw pre-permission utterance, hash or audio is persisted.
    await db.query(
      "INSERT INTO voice_events(id,call_id,provider_event_id,kind,transcript,payload) VALUES($1,$2,$3,'participant.turn',$4,$5)",
      [
        randomUUID(),
        id,
        eventId,
        call.record_consent && next.record_consent ? text : null,
        {
          stage: next.stage,
          recordConsent: next.record_consent,
          inviteConsent: next.invite_consent,
          source,
          dialogueVersion,
        },
      ],
    );
    if (next.stage === "DONE") {
      await db.query(
        "UPDATE voice_calls SET status='COMPLETED',ended_at=now(),duration_seconds=greatest(0,extract(epoch FROM now()-created_at)::int),intent=$2,summary=$3 WHERE id=$1",
        [
          id,
          next.disposition === "INTERESTED" &&
          call.record_consent &&
          next.record_consent
            ? "HIGH"
            : "UNKNOWN",
          "Explicit outcome: " +
            next.disposition +
            ". Further transcript retention " +
            (next.record_consent ? "permitted." : "not permitted."),
        ],
      );
      await db.query(
        "UPDATE leads SET status=$2,version=version+1,suppressed_at=CASE WHEN $2='OPTED_OUT' THEN now() ELSE suppressed_at END,updated_at=now() WHERE id=$1",
        [lead.id, next.disposition],
      );
      await leadEvent(
        db,
        lead.id,
        call.actor_id,
        "call.completed",
        "call-completed/" + id,
        {
          callId: id,
          disposition: next.disposition,
          callbackAt: next.callback_at,
          recordConsent: next.record_consent,
        },
      );
    }
    return {
      text: answer ? answer + " " + prompt(next) : prompt(next),
      done: next.stage === "DONE",
      duplicate: false,
      language: next.language,
    };
  });
}
export async function endCall(actorId: string, id: string) {
  return transaction(async (db) => {
    const ref = (
      await db.query("SELECT lead_id FROM voice_calls WHERE id=$1", [
        z.uuid().parse(id),
      ])
    ).rows[0];
    if (!ref) throw new WorkflowError(404, "Call unavailable.");
    const lead = await adminLead(db, actorId, ref.lead_id);
    const call = (
      await db.query("SELECT * FROM voice_calls WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (["COMPLETED", "ERROR", "CANCELLED"].includes(call.status)) return;
    const disposition =
      call.stage === "PERMISSION" && ["PENDING", "ACTIVE"].includes(call.status)
        ? "NO_ANSWER"
        : "ERROR";
    await db.query(
      "UPDATE voice_calls SET status='CANCELLED',disposition=$2,ended_at=now(),duration_seconds=greatest(0,extract(epoch FROM now()-created_at)::int),issue='Session ended manually. No invitation was sent.' WHERE id=$1",
      [id, disposition],
    );
    await db.query(
      "UPDATE leads SET status=$2,version=version+1 WHERE id=$1 AND suppressed_at IS NULL",
      [lead.id, disposition],
    );
    await leadEvent(db, lead.id, actorId, "call.ended", "call-ended/" + id, {
      callId: id,
      disposition,
    });
  });
}
export async function suppressLead(actorId: string, id: string, raw: unknown) {
  const input = z
    .object({
      requestId: z.uuid(),
      expectedVersion: z.number().int().positive(),
      optOut: z.literal(true),
      note: z.string().trim().min(10).max(1000),
    })
    .strict()
    .parse(raw);
  return transaction(async (db) => {
    const lead = await adminLead(db, actorId, id);
    if (lead.suppressed_at) return { suppressed: true };
    if (lead.version !== input.expectedVersion)
      throw new WorkflowError(409, "Lead changed. Refresh first.");
    await db.query(
      "UPDATE leads SET suppressed_at=now(),status='OPTED_OUT',version=version+1 WHERE id=$1",
      [id],
    );
    await db.query(
      "UPDATE voice_calls SET status='COMPLETED',stage='DONE',disposition='OPTED_OUT',ended_at=now(),issue='Participant opted out; further contact suppressed.' WHERE lead_id=$1 AND status IN ('PENDING','ACTIVE','CONNECTING','UNKNOWN_DELIVERY')",
      [id],
    );
    await db.query(
      "SELECT id FROM applications WHERE lead_id=$1 ORDER BY id FOR UPDATE",
      [id],
    );
    await db.query(
      "UPDATE invitations SET revoked_at=now() WHERE application_id IN (SELECT id FROM applications WHERE lead_id=$1) AND revoked_at IS NULL",
      [id],
    );
    await db.query(
      "UPDATE borrower_sessions SET revoked_at=now() WHERE application_id IN (SELECT id FROM applications WHERE lead_id=$1) AND revoked_at IS NULL",
      [id],
    );
    await db.query(
      "UPDATE auth_mail SET status='CANCELLED',issue='Contact suppressed before dispatch.' WHERE application_id IN (SELECT id FROM applications WHERE lead_id=$1) AND status='PENDING'",
      [id],
    );
    await leadEvent(
      db,
      id,
      actorId,
      "lead.opted_out",
      "lead-opt-out/" + input.requestId,
      { note: input.note, callAndInviteSuppressed: true },
    );
    return { suppressed: true };
  });
}
