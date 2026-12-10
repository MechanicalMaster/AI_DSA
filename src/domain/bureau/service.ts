import { invalidateBureauPackagesIn } from "./invalidation";
import type pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { WorkflowError } from "../../workflows/transition";
import { staffCase } from "../analyst/access";
import { profileIn } from "../borrower-profile/service";
import { demoBusinesses, demoPeople } from "../borrower-profile/directory";
import { equalHash, authHash } from "../borrower/crypto";
import { event, transaction } from "../cam/service";
import { digest } from "../cam/context";
import { lockedBorrower } from "../onboarding/service";
import { release02Features } from "../release02/features";
import { bureauReport, bureauScenarios, reportType, subjectKey, type ReportType } from "./report";

export function mockBureauEnabled() {
  return release02Features().INTELLIGENCE_02A && process.env.MOCK_BUREAU === "true" && process.env.MODE === "replay";
}
function ensureEnabled() {
  if (!mockBureauEnabled()) throw new WorkflowError(404, "Synthetic bureau is available only in replay.");
}

type Subject = { key: string; type: ReportType; profileKey: string; name: string; roles: string[] };
export async function applicableSubjectsIn(db: pg.Client, id: string): Promise<Subject[]> {
  const saved = await profileIn(db, id);
  if (!saved?.completed || saved.profile.mode !== "STUB") return [];
  const { identity, partners } = saved.profile;
  const index = demoBusinesses.findIndex(item => item.pan === identity.pan);
  if (index < 0) return [];
  const business = demoBusinesses[index];
  const subjects: Subject[] = [{
    key: "SYN-BIZ-0" + (index + 1), type: "COMMERCIAL", profileKey: business.pan,
    name: business.registrations.find(row => row.gstin === saved.profile.selectedGstin)?.tradeName ?? business.holderName,
    roles: ["BUSINESS"],
  }];
  if (business.constitution === "Proprietorship") {
    subjects.push({ key: "SYN-PROP-01", type: "CONSUMER", profileKey: business.pan, name: business.holderName, roles: ["PROPRIETOR"] });
  }
  for (const [i, person] of demoPeople.entries()) {
    if (partners.some(partner => partner.pan === person.pan)) subjects.push({
      key: "SYN-PARTNER-0" + (i + 1), type: "CONSUMER", profileKey: person.pan, name: person.name, roles: ["PARTNER"],
    });
  }
  return subjects;
}

type Consent = { id: string; granted: boolean; active: boolean; expires_at: Date; share_allowed: boolean };
export async function latestBureauConsentIn(db: pg.Client, subjectId: string) {
  return (await db.query<Consent>(`SELECT id,granted,expires_at,share_allowed,granted AND expires_at>now() AS active
    FROM bureau_consents WHERE subject_id=$1 ORDER BY sequence DESC LIMIT 1`, [subjectId])).rows[0];
}

const scope = { subject: subjectKey, type: reportType, requestId: z.uuid(), expectedVersion: z.number().int().positive() };
const consentInput = z.object({ ...scope, granted: z.boolean(), confirmed: z.literal(true),
  subjectCredential: z.string().max(128).optional(), allowDisclosure: z.boolean().default(false) }).strict();

export async function changeBureauConsent(token: string, id: string, raw: unknown) {
  ensureEnabled();
  const input = consentInput.parse(raw);
  return transaction(async db => {
    const { app, session } = await lockedBorrower(db, token, id, false);
    const subject = (await applicableSubjectsIn(db, id)).find(row => row.key === input.subject && row.type === input.type);
    if (!subject) throw new WorkflowError(404, "Synthetic subject unavailable.");
    const verification = subject.roles.includes("PARTNER") ? "SEPARATE_DEMO_CREDENTIAL" : "APPLICANT_SESSION";
    if (verification === "SEPARATE_DEMO_CREDENTIAL") {
      const configured = process.env["MOCK_BUREAU_" + subject.key.replaceAll("-", "_") + "_CODE"];
      if (!configured || configured.length < 24 || !input.subjectCredential ||
          !equalHash(authHash(subject.key, configured), authHash(subject.key, input.subjectCredential))) {
        throw new WorkflowError(403, "This subject must independently confirm with their own demo credential.");
      }
    }
    const key = `bureau-consent/${id}/${input.requestId}`;
    const commandHash = digest({ subject: input.subject, type: input.type, granted: input.granted, shareAllowed: input.granted && input.allowDisclosure, session: session.id });
    const prior = (await db.query("SELECT payload FROM workflow_events WHERE idempotency_key=$1", [key])).rows[0];
    if (prior) {
      if (prior.payload.commandHash !== commandHash) throw new WorkflowError(409, "Request key reused.");
      return { consentId: prior.payload.consentId as string };
    }
    if (app.version !== input.expectedVersion) throw new WorkflowError(409, "Application changed. Refresh and try again.");
    const registered = (await db.query<{ id: string }>(`INSERT INTO bureau_subjects(id,application_id,synthetic_key,subject_type,profile_key,roles)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(application_id,synthetic_key) DO UPDATE SET roles=EXCLUDED.roles RETURNING id`,
    [randomUUID(), id, subject.key, subject.type, subject.profileKey, subject.roles])).rows[0];
    const consentId = randomUUID();
    await db.query(`INSERT INTO bureau_consents(id,application_id,subject_id,report_type,session_id,verification,granted,expires_at,share_allowed)
      VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval '30 days',$8)`,
    [consentId, id, registered.id, subject.type, session.id, verification, input.granted, input.granted && input.allowDisclosure]);
    await db.query(`WITH cancelled AS (
      UPDATE bureau_requests SET state='CANCELLED',issue='CONSENT_CHANGED'
      WHERE subject_id=$1 AND state IN ('QUEUED','RUNNING') RETURNING id
    ) UPDATE jobs SET status='FAILED',lease_token=NULL,lease_until=NULL,last_error='CONSENT_CHANGED',updated_at=now()
      WHERE type='bureau.mock.fetch' AND payload->>'requestId' IN (SELECT id::text FROM cancelled)`, [registered.id]);
    await invalidateBureauPackagesIn(db, id, "Bureau permission changed. Review a new package.");
    await db.query("UPDATE applications SET version=version+1,updated_at=now() WHERE id=$1", [id]);
    await event(db, id, null, "bureau.consent_recorded", key, { schemaVersion: 1, commandHash, consentId,
      subjectId: registered.id, reportType: subject.type, granted: input.granted, shareAllowed: input.granted && input.allowDisclosure, verification });
    return { consentId };
  });
}

const requestInput = z.object({ ...scope, consentId: z.uuid(), scenario: z.enum(bureauScenarios) }).strict();
export async function requestMockBureau(actorId: string, id: string, raw: unknown) {
  ensureEnabled();
  const input = requestInput.parse(raw);
  return transaction(async db => {
    const { app } = await staffCase(db, actorId, id, true);
    const candidate = (await applicableSubjectsIn(db, id)).find(row => row.key === input.subject && row.type === input.type);
    if (!candidate) throw new WorkflowError(404, "Synthetic subject unavailable.");
    if (input.scenario === "CONSUMER_SCORE_650" && input.type !== "CONSUMER" ||
        input.scenario === "COMMERCIAL_RANK_7" && input.type !== "COMMERCIAL") {
      throw new WorkflowError(422, "Choose a scenario for this report type.");
    }
    const registered = (await db.query<{ id: string }>(`SELECT id FROM bureau_subjects
      WHERE application_id=$1 AND synthetic_key=$2 AND profile_key=$3 AND subject_type=$4`,
    [id, candidate.key, candidate.profileKey, candidate.type])).rows[0];
    const consent = registered && await latestBureauConsentIn(db, registered.id);
    if (!consent?.active || consent.id !== input.consentId) throw new WorkflowError(422, "Current subject-specific permission required.");
    const existing = (await db.query<{ id: string }>(`SELECT id FROM bureau_requests
      WHERE subject_id=$1 AND consent_id=$2 AND scenario=$3`, [registered.id, consent.id, input.scenario])).rows[0];
    if (existing) return { requestId: existing.id };
    if (app.version !== input.expectedVersion) throw new WorkflowError(409, "Application changed. Refresh and try again.");
    const requestId = randomUUID();
    await db.query(`INSERT INTO bureau_requests(id,application_id,subject_id,report_type,consent_id,scenario)
      VALUES($1,$2,$3,$4,$5,$6)`, [requestId, id, registered.id, candidate.type, consent.id, input.scenario]);
    const jobKey = "bureau-request/" + requestId;
    await event(db, id, actorId, "bureau.requested", jobKey, { schemaVersion: 1, applicationId: id, requestId }, "bureau.mock.fetch");
    const delay = Number(process.env.MOCK_BUREAU_DELAY_MS ?? 500);
    await db.query(`UPDATE jobs SET run_after=now()+($2::int*interval '1 millisecond') WHERE idempotency_key=$1`,
      [jobKey, Number.isSafeInteger(delay) && delay >= 0 && delay <= 10000 ? delay : 500]);
    await invalidateBureauPackagesIn(db, id, "A new bureau request is pending. Review a new package.");
    return { requestId };
  });
}

export async function workbenchIn(db: pg.Client, id: string, internal: boolean) {
  const options = await applicableSubjectsIn(db, id);
  const rows = (await db.query(`SELECT s.id,s.synthetic_key,c.id AS consent_id,c.granted,c.expires_at,c.share_allowed,
    c.granted AND c.expires_at>now() AS active,r.id AS request_id,r.state,r.issue,r.attempt,
    CASE WHEN $2::boolean AND c.granted AND c.expires_at>now() AND r.consent_id=c.id THEN b.payload END AS report,
    CASE WHEN $2::boolean AND c.granted AND c.expires_at>now() AND r.consent_id=c.id THEN b.id END AS report_id
    FROM bureau_subjects s
    LEFT JOIN LATERAL (SELECT * FROM bureau_consents WHERE subject_id=s.id ORDER BY sequence DESC LIMIT 1) c ON true
    LEFT JOIN LATERAL (SELECT * FROM bureau_requests WHERE subject_id=s.id ORDER BY requested_at DESC,id DESC LIMIT 1) r ON true
    LEFT JOIN bureau_reports b ON b.id=r.report_id WHERE s.application_id=$1`, [id, internal])).rows;
  return options.map(option => {
    const row = rows.find(row => row.synthetic_key === option.key);
    const state = row?.active ? "GRANTED" : row?.granted ? "EXPIRED" : row?.consent_id ? "REVOKED" : "NEEDED";
    return { key: option.key, name: option.name, type: option.type, roles: option.roles, consent: state,
      expiresAt: row?.expires_at?.toISOString() as string | undefined, shareAllowed: Boolean(row?.active && row?.share_allowed), requestState: (row?.state ?? null) as string | null,
      ...(internal ? { subjectId: row?.id as string | undefined, consentId: row?.consent_id as string | undefined,
        requestId: row?.request_id as string | undefined, issue: row?.issue as string | undefined,
        reportId: row?.report_id as string | undefined, report: row?.report ? bureauReport.parse(row.report) : null } : {}) };
  });
}

export async function borrowerBureau(token: string, id: string) {
  ensureEnabled();
  return transaction(async db => {
    const { app } = await lockedBorrower(db, token, id, false);
    return { version: app.version as number, subjects: await workbenchIn(db, id, false) };
  });
}
export async function staffBureau(actorId: string, id: string) {
  ensureEnabled();
  return transaction(async db => {
    const { app } = await staffCase(db, actorId, id, true);
    return { version: app.version as number, subjects: await workbenchIn(db, id, true) };
  });
}

export async function cancelMockBureau(actorId: string, id: string, requestId: string) {
  ensureEnabled();
  z.uuid().parse(requestId);
  return transaction(async db => {
    await staffCase(db, actorId, id, true);
    const request = (await db.query(`UPDATE bureau_requests SET state='CANCELLED',issue='ANALYST_CANCELLED'
      WHERE id=$1 AND application_id=$2 AND state IN ('QUEUED','RUNNING') RETURNING id`, [requestId, id])).rows[0];
    if (!request) throw new WorkflowError(409, "Only a queued or running request can be cancelled.");
    await db.query(`UPDATE jobs SET status='FAILED',lease_token=NULL,lease_until=NULL,last_error='ANALYST_CANCELLED',updated_at=now()
      WHERE type='bureau.mock.fetch' AND payload->>'requestId'=$1`, [requestId]);
    await event(db, id, actorId, "bureau.request_cancelled", "bureau-cancel/" + requestId, { schemaVersion: 1, requestId });
    return { cancelled: true };
  });
}
