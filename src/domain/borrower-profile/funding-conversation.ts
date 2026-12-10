import { z } from "zod";
import { digest } from "../cam/context";
import { event, transaction } from "../cam/service";
import { lockedBorrower } from "../onboarding/service";
import { normalizeAnswer } from "../onboarding/plan";
import { WorkflowError } from "../../workflows/transition";
import { release02Features } from "../release02/features";
import { profileIn, saveFundingIn } from "./service";
import type pg from "pg";

const fields = ["purpose", "requestedAmount", "ccStatus", "limit", "outstanding"] as const;
const purpose = z.enum(["Inventory", "Working capital", "Equipment", "Other"]);
const facility = z.enum(["NONE", "EXISTING", "UNKNOWN"]);
const answersSchema = z.object({
  purpose: purpose.optional(),
  requestedAmount: z.string().optional(),
  ccStatus: facility.optional(),
  limit: z.string().optional(),
  outstanding: z.string().optional(),
}).strict();
const base = {
  requestId: z.uuid(),
  applicationVersion: z.number().int().positive(),
  checkpointVersion: z.number().int().nonnegative(),
};
const sourceFields = { requestedAmount: "requested_amount", limit: "cc_limit", outstanding: "cc_outstanding" } as const;
const sourcesSchema = z.object({ requested_amount: z.uuid().optional(), cc_limit: z.uuid().optional(), cc_outstanding: z.uuid().optional() }).strict();
const previewSchema = z.object({ field: z.enum(["requestedAmount", "limit", "outstanding"]), value: z.string().max(30) }).strict();
const turnSchema = z.object({ ...base, action: z.literal("VOICE_PROPOSALS"),
  turnId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  proposals: z.array(z.object({ field: z.enum(fields), value: z.string().max(40) }).strict()).min(1).max(fields.length),
}).strict();
const commandSchema = z.discriminatedUnion("action", [
  z.object({ ...base, action: z.literal("ANSWER"), field: z.enum(fields), value: z.string().max(40), sourceFactId: z.uuid().optional() }).strict(),
  z.object({ ...base, action: z.literal("EDIT"), field: z.enum(fields), value: z.string().max(40), sourceFactId: z.uuid().optional() }).strict(),
  z.object({ ...base, ...previewSchema.shape, action: z.literal("PREVIEW") }).strict(),
  z.object({ ...base, action: z.literal("RESTART") }).strict(),
  z.object({ ...base, action: z.literal("CONFIRM"), attested: z.literal(true) }).strict(),
]);
type Answers = z.infer<typeof answersSchema>;
type Field = typeof fields[number];
const type = "borrower.funding_conversation";

function nextField(answers: Answers): Field | null {
  if (!answers.purpose) return "purpose";
  if (!answers.requestedAmount) return "requestedAmount";
  if (!answers.ccStatus) return "ccStatus";
  if (answers.ccStatus === "EXISTING") {
    if (!answers.limit) return "limit";
    if (!answers.outstanding) return "outstanding";
  }
  return null;
}

function requireEnabled() {
  if (!release02Features().DIY_CONVERSATION) throw new WorkflowError(404, "Conversation unavailable.");
}

async function checkpointIn(db: pg.Client, id: string, profileId: string | null) {
  const latest = (await db.query(
    "SELECT payload FROM workflow_events WHERE application_id=$1 AND type=$2 ORDER BY (payload->>'version')::int DESC LIMIT 1",
    [id, type],
  )).rows[0]?.payload;
  const version = Number(latest?.version ?? 0);
  // Drafts started before identity can carry into the first confirmed profile only.
  const firstProfile = latest?.profileId === null && profileId !== null &&
    !(await db.query("SELECT 1 FROM borrower_profile_revisions WHERE application_id=$1 AND completed AND id<>$2 LIMIT 1",
      [id, profileId])).rowCount;
  const answers = latest && (latest.profileId === profileId || firstProfile) ? answersSchema.parse(latest.answers) : {};
  const sourceFacts = latest && (latest.profileId === profileId || firstProfile)
    ? sourcesSchema.parse(latest.sourceFacts ?? {}) : {};
  const preview = latest && (latest.profileId === profileId || firstProfile) ? previewSchema.nullable().parse(latest.preview ?? null) : null;
  return { version, answers, field: nextField(answers), sourceFacts, preview };
}

const voiceFields = {
  funding_purpose: "purpose",
  requested_amount: "requestedAmount",
  cc_limit: "limit",
  cc_outstanding: "outstanding",
} as const;

export async function requireFundingVoiceQuestion(
  db: pg.Client, id: string, field: string, checkpointVersion: number,
) {
  requireEnabled();
  if (!release02Features().DIY_VOICE) throw new WorkflowError(404, "Voice input is unavailable.");
  const profile = await profileIn(db, id);
  const checkpoint = await checkpointIn(db, id, profile?.completed ? profile.id : null);
  const key = field as keyof typeof voiceFields;
  if (!Object.hasOwn(voiceFields, key) || checkpoint.field !== voiceFields[key] || checkpoint.version !== checkpointVersion)
    throw new WorkflowError(409, "The funding question changed. Open the latest question before recording again.");
}

export async function fundingConversation(token: string, id: string) {
  requireEnabled();
  return transaction(async db => {
    const { app } = await lockedBorrower(db, token, id);
    const profile = await profileIn(db, id);
    const profileId = profile?.completed ? profile.id : null;
    return { ...await checkpointIn(db, id, profileId), applicationVersion: app.version, profileReady: profileId !== null };
  });
}

function answer(answers: Answers, field: Field, value: string): Answers {
  switch (field) {
    case "purpose": return { ...answers, purpose: purpose.parse(value) };
    case "ccStatus": return { ...answers, ccStatus: facility.parse(value) };
    case "requestedAmount": return { ...answers, requestedAmount: normalizeAnswer("requested_amount", value) };
    case "limit": return { ...answers, limit: normalizeAnswer("cc_limit", value) };
    case "outstanding": return { ...answers, outstanding: normalizeAnswer("cc_outstanding", value) };
  }
}

export function changeFundingConversation(token: string, id: string, raw: unknown) {
  return applyFundingCommand(token, id, commandSchema.parse(raw));
}

export function proposeFundingTurn(token: string, id: string, raw: unknown) {
  if (!release02Features().BORROWER_REALTIME_VOICE) throw new WorkflowError(404, "Realtime voice is unavailable.");
  return applyFundingCommand(token, id, turnSchema.parse(raw));
}

async function applyFundingCommand(token: string, id: string,
  command: z.infer<typeof commandSchema> | z.infer<typeof turnSchema>) {
  requireEnabled();
  return transaction(async db => {
    const { app } = await lockedBorrower(db, token, id);
    const key = command.action === "VOICE_PROPOSALS" ? `funding-conversation/${id}/voice/${command.turnId}`
      : `funding-conversation/${id}/${command.requestId}`;
    const previous = (await db.query(
      "SELECT payload FROM workflow_events WHERE application_id=$1 AND idempotency_key=$2", [id, key],
    )).rows[0]?.payload;
    if (previous) {
      if (previous.commandHash !== digest(command)) throw new WorkflowError(409, "Request key reused.");
      return { saved: true, version: Number(previous.version) };
    }
    const profile = await profileIn(db, id);
    const profileId = profile?.completed ? profile.id : null;
    const current = await checkpointIn(db, id, profileId);
    if (app.version !== command.applicationVersion || current.version !== command.checkpointVersion)
      throw new WorkflowError(409, "Your application changed. Reload the latest question.");
    let answers = current.answers;
    let sourceFacts = current.sourceFacts;
    let preview = null;
    if (command.action === "PREVIEW") {
      if (!release02Features().BORROWER_UX_02 || current.field !== command.field)
        throw new WorkflowError(409, "Open the current amount question before editing its draft.");
      try {
        normalizeAnswer(sourceFields[command.field], command.value);
      } catch {
        throw new WorkflowError(422, "Enter a valid INR amount.");
      }
      preview = { field: command.field, value: command.value };
    }
    if (command.action === "ANSWER" || command.action === "EDIT") {
      const editing = command.action === "EDIT" && release02Features().BORROWER_UX_02 && Object.hasOwn(answers, command.field);
      if (!editing && current.field !== command.field) throw new WorkflowError(409, "Answer the current question first.");
      try {
        answers = answer(answers, command.field, command.value);
        const sourceField = sourceFields[command.field as keyof typeof sourceFields];
        if (command.sourceFactId && (!sourceField || !release02Features().INTELLIGENCE_02A))
          throw new Error("Unexpected proposed source");
        if (sourceField) sourceFacts = { ...sourceFacts, [sourceField]: command.sourceFactId };
        if (command.field === "ccStatus" && answers.ccStatus !== "EXISTING") {
          delete answers.limit;
          delete answers.outstanding;
          sourceFacts = { requested_amount: sourceFacts.requested_amount };
        }
      } catch {
        throw new WorkflowError(422, "Enter an amount in INR or choose one of the listed answers.");
      }
    }
    if (command.action === "VOICE_PROPOSALS") {
      if (new Set(command.proposals.map(proposal => proposal.field)).size !== command.proposals.length)
        throw new WorkflowError(422, "Resolve conflicting values before proposing an answer.");
      const savedFunding = profile?.profile.funding;
      if (!Object.keys(answers).length && savedFunding) {
        answers = { purpose: purpose.parse(savedFunding.purpose), requestedAmount: savedFunding.requestedAmount,
          ccStatus: savedFunding.ccStatus, ...(savedFunding.limit !== null ? { limit: savedFunding.limit } : {}),
          ...(savedFunding.outstanding !== null ? { outstanding: savedFunding.outstanding } : {}) };
      }
      try {
        for (const proposal of command.proposals) {
          answers = answer(answers, proposal.field, proposal.value);
          const sourceField = sourceFields[proposal.field as keyof typeof sourceFields];
          if (sourceField) sourceFacts = { ...sourceFacts, [sourceField]: undefined };
        }
        if ((answers.limit || answers.outstanding) && answers.ccStatus !== "EXISTING") {
          if (command.proposals.some(proposal => proposal.field === "limit" || proposal.field === "outstanding"))
            throw Error("Confirm that there is an existing facility first.");
          delete answers.limit;
          delete answers.outstanding;
          sourceFacts = { requested_amount: sourceFacts.requested_amount };
        }
      } catch (error) {
        throw new WorkflowError(422, error instanceof Error && error.message.startsWith("Confirm that")
          ? error.message : "Review the proposed values before continuing.");
      }
    }
    if (command.action === "RESTART") { answers = {}; sourceFacts = {}; }
    if (command.action === "CONFIRM") {
      if (!profileId) throw new WorkflowError(422, "Save your business profile before confirming funding details.");
      const { purpose, requestedAmount, ccStatus, limit, outstanding } = answers;
      if (current.field || !purpose || !requestedAmount || !ccStatus)
        throw new WorkflowError(422, "Complete the funding questions before confirming.");
      await saveFundingIn(db, token, id, {
        purpose, requestedAmount, ccStatus, limit, outstanding, affirmed: true,
        requestId: command.requestId, expectedVersion: app.version,
        ...(Object.values(sourceFacts).some(Boolean) ? { sourceFacts } : {}),
      });
    }
    await event(db, id, null, type, key, {
      schemaVersion: 1, actorType: "BORROWER", action: command.action,
      version: current.version + 1, profileId,
      answers: command.action === "CONFIRM" ? {} : answers,
      ...(command.action === "VOICE_PROPOSALS" ? { turnId: command.turnId, fields: command.proposals.map(p => p.field) } : {}),
      preview,
      sourceFacts: command.action === "CONFIRM" ? {} : sourceFacts,
      commandHash: digest(command),
    });
    return { saved: true, version: current.version + 1 };
  });
}
