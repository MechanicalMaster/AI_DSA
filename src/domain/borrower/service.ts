import pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { allowedRecipient, emailPrerequisites, emailSetupMessage } from "../../adapters/email";
import { replayConfig } from "../../server/config";
import { WorkflowError } from "../../workflows/transition";
import { transaction, event } from "../cam/service";
import {
  authHash,
  equalHash,
  opaqueToken,
  otpCode,
  sealMail,
  validToken,
} from "./crypto";

async function adminCase(db: pg.Client, actorId: string, id: string) {
  const actor = (
    await db.query(
      "SELECT * FROM users WHERE id=$1 AND active AND role='ADMIN'",
      [actorId],
    )
  ).rows[0];
  if (!actor) throw new WorkflowError(404, "Case unavailable.");
  const binding = (
    await db.query(
      "SELECT lead_id FROM applications WHERE id=$1 AND tenant_id=$2",
      [id, actor.tenant_id],
    )
  ).rows[0];
  // Lead-bound outreach shares one lock order with opt-out and borrower verification.
  const lead = binding?.lead_id
    ? (
        await db.query(
          "SELECT suppressed_at FROM leads WHERE id=$1 FOR UPDATE",
          [binding.lead_id],
        )
      ).rows[0]
    : null;
  const app = (
    await db.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE", [id])
  ).rows[0];
  if (!app || actor.tenant_id !== app.tenant_id)
    throw new WorkflowError(404, "Case unavailable.");
  if (lead?.suppressed_at)
    throw new WorkflowError(
      422,
      "Lead contact is suppressed. No invitation may be created or reissued.",
    );
  return app;
}
export async function queueAuthMail(
  db: pg.Client,
  invitation: { id: string; application_id: string; email: string },
  body: { kind: "INVITATION"; token: string } | { kind: "OTP"; code: string },
  actorId: string | null,
  challengeId?: string,
) {
  const id = randomUUID(),
    mode = replayConfig().MODE;
  await db.query(
    `INSERT INTO auth_mail(id,application_id,invitation_id,challenge_id,kind,recipient,encrypted_body,mode,expires_at)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+CASE WHEN $5='OTP' THEN interval '10 minutes' ELSE interval '72 hours' END)`,
    [
      id,
      invitation.application_id,
      invitation.id,
      challengeId ?? null,
      body.kind,
      invitation.email,
      sealMail(id, body),
      mode,
    ],
  );
  await event(
    db,
    invitation.application_id,
    actorId,
    "auth_mail.requested",
    "auth-mail/" + id,
    { schemaVersion: 1, actorType: actorId ? "STAFF" : "BORROWER", mailId: id },
    "auth_mail.send",
  );
  return id;
}
export async function issueInvitation(
  actorId: string,
  applicationId: string,
  raw: unknown,
) {
  const input = z
    .object({
      email: z.email().max(254),
      emailConfirmed: z.literal(true),
      inviteConsent: z.literal(true),
      consentNote: z.string().trim().min(10).max(2000),
      expectedVersion: z.number().int().positive(),
      requestId: z.uuid(),
    })
    .strict()
    .parse(raw);
  return transaction(async (db) => {
    const app = await adminCase(db, actorId, applicationId);
    const prior = (
      await db.query(
        "SELECT * FROM invitations WHERE application_id=$1 AND request_key=$2",
        [app.id, input.requestId],
      )
    ).rows[0];
    if (prior) {
      if (
        prior.email !== input.email.toLowerCase() ||
        prior.consent_note !== input.consentNote ||
        prior.created_by !== actorId
      )
        throw new WorkflowError(409, "Request key already used.");
      return { invitationId: prior.id };
    }
    if (app.version !== input.expectedVersion)
      throw new WorkflowError(409, "Case changed.");
    if (!["DRAFT", "ONBOARDING", "COLLECTING"].includes(app.state))
      throw new WorkflowError(
        422,
        "Invitations require an open onboarding case.",
      );
    let email: string;
    try {
      email = allowedRecipient(input.email);
      emailPrerequisites();
    } catch (error) {
      throw new WorkflowError(
        422,
        emailSetupMessage(error),
      );
    }
    if (
      replayConfig().MODE === "live" &&
      new URL(replayConfig().APP_BASE_URL).protocol !== "https:"
    )
      throw new WorkflowError(422, "Live borrower access requires HTTPS.");
    await db.query(
      "UPDATE invitations SET revoked_at=now() WHERE application_id=$1 AND revoked_at IS NULL",
      [app.id],
    );
    await db.query(
      "UPDATE borrower_sessions SET revoked_at=now() WHERE application_id=$1 AND revoked_at IS NULL",
      [app.id],
    );
    const id = randomUUID(),
      token = opaqueToken();
    await db.query(
      "INSERT INTO invitations(id,application_id,email,token_hash,expires_at,consent_note,created_by,request_key) VALUES($1,$2,$3,$4,now()+interval '72 hours',$5,$6,$7)",
      [
        id,
        app.id,
        email,
        authHash("invite", token),
        input.consentNote,
        actorId,
        input.requestId,
      ],
    );
    await queueAuthMail(
      db,
      { id, application_id: app.id, email },
      { kind: "INVITATION", token },
      actorId,
    );
    await db.query(
      "UPDATE applications SET version=version+1,updated_at=now() WHERE id=$1",
      [app.id],
    );
    await event(db, app.id, actorId, "invitation.created", "invitation/" + id, {
      schemaVersion: 1,
      invitationId: id,
      consentConfirmed: true,
      manualStart: true,
    });
    return { invitationId: id };
  });
}
export async function revokeInvitation(
  actorId: string,
  invitationId: string,
  expectedVersion: number,
) {
  return transaction(async (db) => {
    const invitation = (
      await db.query("SELECT * FROM invitations WHERE id=$1", [
        z.uuid().parse(invitationId),
      ])
    ).rows[0];
    if (!invitation) throw new WorkflowError(404, "Invitation unavailable.");
    const app = await adminCase(db, actorId, invitation.application_id);
    if (
      (
        await db.query("SELECT revoked_at FROM invitations WHERE id=$1", [
          invitationId,
        ])
      ).rows[0].revoked_at
    )
      return;
    if (app.version !== expectedVersion)
      throw new WorkflowError(409, "Case changed.");
    await db.query("UPDATE invitations SET revoked_at=now() WHERE id=$1", [
      invitationId,
    ]);
    await db.query(
      "UPDATE borrower_sessions SET revoked_at=now() WHERE invitation_id=$1 AND revoked_at IS NULL",
      [invitationId],
    );
    await db.query("UPDATE applications SET version=version+1 WHERE id=$1", [
      app.id,
    ]);
    await event(
      db,
      app.id,
      actorId,
      "invitation.revoked",
      "invite-revoked/" + invitationId,
      { schemaVersion: 1, invitationId },
    );
  });
}
async function limit(db: pg.Client, key: string, max: number) {
  const value = (
    await db.query(
      `INSERT INTO auth_rate_limits(key_hash,window_start,attempts)
  VALUES($1,date_bin(interval '15 minutes',now(),timestamptz '2000-01-01'),1)
  ON CONFLICT(key_hash,window_start) DO UPDATE SET attempts=auth_rate_limits.attempts+1 RETURNING attempts`,
      [authHash("rate", key)],
    )
  ).rows[0].attempts;
  return value <= max;
}
async function activeInvitation(db: pg.Client, token: string) {
  if (!validToken(token)) return null;
  const found = (
    await db.query(
      "SELECT i.application_id,a.lead_id FROM invitations i JOIN applications a ON a.id=i.application_id WHERE i.token_hash=$1",
      [authHash("invite", token)],
    )
  ).rows[0];
  if (!found) return null;
  // Match outreach/revoke ordering: lead (if bound), application, invitation.
  if (found.lead_id)
    await db.query("SELECT id FROM leads WHERE id=$1 FOR UPDATE", [
      found.lead_id,
    ]);
  await db.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE", [
    found.application_id,
  ]);
  return (
    (
      await db.query(
        "SELECT * FROM invitations WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now() FOR UPDATE",
        [authHash("invite", token)],
      )
    ).rows[0] ?? null
  );
}
export async function requestOtp(
  token: string,
  raw: unknown,
  clientKey: string,
) {
  const input = z.object({ requestId: z.uuid() }).strict().parse(raw),
    fakeId = randomUUID();
  // Returning failures as values commits counters and wrong-attempt limits.
  const result = await transaction(async (db) => {
    if (!(await limit(db, "otp-ip/" + clientKey, 20)))
      return { limited: true, challengeId: fakeId };
    const invite = await activeInvitation(db, token);
    if (!invite) return { challengeId: fakeId };
    const previous = (
      await db.query(
        "SELECT id FROM otp_challenges WHERE invitation_id=$1 AND request_key=$2",
        [invite.id, input.requestId],
      )
    ).rows[0];
    if (previous) return { challengeId: previous.id as string };
    if (!(await limit(db, "otp-invite/" + invite.id, 5)))
      return { limited: true, challengeId: fakeId };
    try {
      allowedRecipient(invite.email);
      emailPrerequisites();
    } catch {
      return { challengeId: fakeId };
    }
    await db.query(
      "UPDATE otp_challenges SET consumed_at=now() WHERE invitation_id=$1 AND consumed_at IS NULL",
      [invite.id],
    );
    const id = randomUUID(),
      code = otpCode();
    await db.query(
      "INSERT INTO otp_challenges(id,invitation_id,code_hash,expires_at,request_key) VALUES($1,$2,$3,now()+interval '10 minutes',$4)",
      [id, invite.id, authHash("otp/" + id, code), input.requestId],
    );
    await queueAuthMail(db, invite, { kind: "OTP", code }, null, id);
    return { challengeId: id };
  });
  if (result.limited)
    throw new WorkflowError(429, "Too many requests. Try again later.");
  return {
    challengeId: result.challengeId,
    message:
      "If this invitation is valid, a verification code has been queued for its confirmed email.",
  };
}
export async function verifyOtp(
  token: string,
  raw: unknown,
  clientKey: string,
) {
  const input = z
    .object({
      challengeId: z.uuid(),
      code: z.string().regex(/^\d{6}$/),
      onboardingConsent: z.literal(true),
    })
    .strict()
    .parse(raw);
  const result = await transaction(async (db) => {
    if (!(await limit(db, "verify-ip/" + clientKey, 30)))
      return { limited: true };
    const invite = await activeInvitation(db, token);
    if (!invite) return { invalid: true };
    const challenge = (
      await db.query(
        "SELECT * FROM otp_challenges WHERE id=$1 AND invitation_id=$2 AND consumed_at IS NULL AND expires_at>now() AND attempts<5 FOR UPDATE",
        [input.challengeId, invite.id],
      )
    ).rows[0];
    if (!challenge) return { invalid: true };
    const matches = equalHash(
      challenge.code_hash,
      authHash("otp/" + challenge.id, input.code),
    );
    await db.query(
      "UPDATE otp_challenges SET attempts=attempts+1,consumed_at=CASE WHEN $1 OR attempts>=4 THEN now() ELSE consumed_at END WHERE id=$2",
      [matches, challenge.id],
    );
    if (!matches) return { invalid: true };
    await db.query(
      "UPDATE borrower_sessions SET revoked_at=now() WHERE invitation_id=$1 AND revoked_at IS NULL",
      [invite.id],
    );
    const sessionToken = opaqueToken(),
      sessionId = randomUUID();
    await db.query(
      "INSERT INTO borrower_sessions(id,invitation_id,application_id,verified_email,session_hash,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '24 hours')",
      [
        sessionId,
        invite.id,
        invite.application_id,
        invite.email,
        authHash("session", sessionToken),
      ],
    );
    await db.query(
      "INSERT INTO borrower_consents(id,application_id,invitation_id,purpose,value) VALUES($1,$2,$3,'ONBOARD',true) ON CONFLICT(invitation_id) DO NOTHING",
      [randomUUID(), invite.application_id, invite.id],
    );
    await db.query(
      "UPDATE applications SET state='ONBOARDING',version=version+1,updated_at=now() WHERE id=$1 AND state='DRAFT'",
      [invite.application_id],
    );
    await db.query(
      "UPDATE leads SET status='CONVERTED',version=version+1,updated_at=now() WHERE id=(SELECT lead_id FROM applications WHERE id=$1) AND suppressed_at IS NULL",
      [invite.application_id],
    );
    await event(
      db,
      invite.application_id,
      null,
      "borrower.verified",
      "borrower-verified/" + challenge.id,
      {
        schemaVersion: 1,
        actorType: "BORROWER",
        invitationId: invite.id,
        sessionId,
      },
    );
    return {
      token: sessionToken,
      applicationId: invite.application_id as string,
    };
  });
  if (result.limited)
    throw new WorkflowError(429, "Too many attempts. Try again later.");
  if (!result.token)
    throw new WorkflowError(
      401,
      "Code or invitation invalid, expired or already used.",
    );
  return { token: result.token, applicationId: result.applicationId! };
}
export async function borrowerSession(token?: string) {
  if (!token || !validToken(token)) return null;
  return transaction(async (db) => {
    const row = (
      await db.query(
        `UPDATE borrower_sessions s SET last_seen_at=now() FROM invitations i,applications a,borrowers b
   WHERE s.session_hash=$1 AND s.invitation_id=i.id AND i.application_id=s.application_id AND s.application_id=a.id AND a.borrower_id=b.id
   AND s.verified_email=i.email AND s.revoked_at IS NULL AND s.expires_at>now() AND s.last_seen_at>now()-interval '30 minutes'
   AND i.revoked_at IS NULL AND i.expires_at>now()
   RETURNING s.id,s.application_id,s.verified_email,s.expires_at,a.state,COALESCE(a.business_name,b.display_name) AS display_name`,
        [authHash("session", token)],
      )
    ).rows[0];
    return row
      ? {
          id: row.id as string,
          applicationId: row.application_id as string,
          email: row.verified_email as string,
          expiresAt: row.expires_at as Date,
          state: row.state as string,
          business: row.display_name as string,
        }
      : null;
  });
}
export async function logoutBorrower(token?: string) {
  if (!token || !validToken(token)) return;
  await transaction(async (db) => {
    await db.query(
      "UPDATE borrower_sessions SET revoked_at=now() WHERE session_hash=$1 AND revoked_at IS NULL",
      [authHash("session", token)],
    );
  });
}
