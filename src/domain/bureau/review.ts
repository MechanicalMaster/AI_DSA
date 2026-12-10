import { financialInput } from "../financials/snapshots";
import { invalidateBureauPackagesIn } from "./invalidation";
import type pg from "pg";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { WorkflowError } from "../../workflows/transition";
import { staffCase } from "../analyst/access";
import { digest } from "../cam/context";
import { event, transaction } from "../cam/service";
import { mockBureauEnabled, workbenchIn } from "./service";
import type { BureauReport } from "./report";

type Facility = BureauReport["facilities"][number];
type CurrentReport = {
  id: string; consentId: string; expiresAt: string; shareAllowed: boolean; report: BureauReport; ageDays: number; reviewed: boolean; held: boolean;
  evidence: Record<string, string>;
};
const facilityKey = (row: Facility) => "facility/" + row.lender + "/" + row.account;

export async function currentBureauIn(db: pg.Client, id: string, asOf = new Date()) {
  if (!mockBureauEnabled()) return [];
  const subjects = await workbenchIn(db, id, true);
  const reports: CurrentReport[] = [];
  for (const { report, reportId, consentId, subjectId, expiresAt, shareAllowed } of subjects) {
    if (!report || !reportId || !consentId || !expiresAt) continue;
    const disposition = (await db.query(`SELECT payload->>'disposition' AS disposition FROM workflow_events
      WHERE application_id=$1 AND type='bureau.report_reviewed' AND payload->>'reportId'=$2 AND payload->>'consentId'=$3
      ORDER BY occurred_at DESC,id DESC LIMIT 1`, [id, reportId, consentId])).rows[0]?.disposition;
    const conflict = (await db.query(`SELECT 1 FROM workflow_events WHERE application_id=$1 AND type='bureau.report_conflict'
      AND payload->>'subjectId'=$2 AND payload->>'providerReportId'=$3 LIMIT 1`, [id, subjectId, report.id])).rowCount;
    const evidence = (await db.query<{ row_key: string; evidence_id: string }>(`SELECT row_key,evidence_id FROM bureau_report_evidence
      WHERE application_id=$1 AND report_id=$2 ORDER BY row_key`, [id, reportId])).rows;
    const day = Date.parse(asOf.toISOString().slice(0, 10));
    reports.push({ id: reportId, consentId, expiresAt, shareAllowed, report,
      ageDays: (day - Date.parse(report.asOf)) / 86_400_000,
      held: Boolean(conflict || disposition === "HOLD"), reviewed: !conflict && disposition === "REVIEWED",
      evidence: Object.fromEntries(evidence.map(row => [row.row_key, row.evidence_id])),
    });
  }
  return reports;
}
const freshReviewed = (report: CurrentReport) => report.reviewed && !report.held &&
  report.ageDays >= 0 && report.ageDays <= 90 && report.report.coverage === "FULL";

function total(rows: Facility[], field: "limitPaise" | "outstandingPaise" | "overduePaise") {
  if (rows.some(row => row[field] === null)) return null;
  return rows.reduce((sum, row) => sum + BigInt(row[field]!), 0n).toString();
}

export async function bureauAssessmentIn(db: pg.Client, id: string, asOf?: Date) {
  const reports = await currentBureauIn(db, id, asOf);
  const reviewable = reports.filter(freshReviewed);
  const all = reports.flatMap(item => item.report.facilities.map(row => ({
    row, item, evidenceId: item.evidence[facilityKey(row)],
  })));
  const possible = all.filter(row => ["PROPRIETOR_LINKED", "GUARANTOR"].includes(row.row.role)).flatMap(secondary =>
    all.filter(primary => primary.row.role === "BUSINESS_BORROWER" && primary.item.id !== secondary.item.id &&
      primary.row.lender === secondary.row.lender && primary.row.account === secondary.row.account)
      .map(primary => ({ primary, secondary })));
  const linkDecisions = reports.length ? (await db.query(`SELECT DISTINCT ON(payload->>'basis') payload
    FROM workflow_events WHERE application_id=$1 AND type='bureau.facility_reviewed'
    ORDER BY payload->>'basis',occurred_at DESC,id DESC`, [id])).rows : [];
  const links = possible.map(({ primary, secondary }) => {
    const basis = digest([primary.item.id, primary.item.consentId, primary.evidenceId, secondary.item.id, secondary.item.consentId, secondary.evidenceId]);
    const disposition = linkDecisions.find(row => row.payload.basis === basis)?.payload.disposition ?? null;
    return { basis, account: primary.row.account, lender: primary.row.lender, disposition: disposition as "LINKED" | "DISTINCT" | null,
      sourceIds: [primary.evidenceId, secondary.evidenceId], amountsAgree: primary.row.outstandingPaise === secondary.row.outstandingPaise,
      reviewable: freshReviewed(primary.item) && freshReviewed(secondary.item) };
  });
  const distinctOverlap = (sourceId: string) => links.some(link =>
    link.reviewable && link.disposition === "DISTINCT" && link.sourceIds[1] === sourceId);
  const business = all.filter(({ row, item, evidenceId }) => freshReviewed(item) &&
    (row.role === "BUSINESS_BORROWER" || row.role === "PROPRIETOR_LINKED" && distinctOverlap(evidenceId))).map(item => item.row);
  const personal = all.filter(row => freshReviewed(row.item) && row.row.role === "PERSONAL_BORROWER").map(row => row.row);
  const guarantees = all.filter(row => freshReviewed(row.item) && row.row.role === "GUARANTOR").map(row => row.row);
  const unlinked = all.some(({ row, item, evidenceId }) => row.role === "PROPRIETOR_LINKED" && freshReviewed(item) &&
    !distinctOverlap(evidenceId) && !links.some(link => link.reviewable && link.disposition === "LINKED" && link.amountsAgree && link.sourceIds[1] === evidenceId));
  const businessOutstanding = reviewable.some(report => report.report.type === "COMMERCIAL") ? total(business, "outstandingPaise") : null;
  const personalOutstanding = reviewable.some(report => report.report.type === "CONSUMER") ? total(personal, "outstandingPaise") : null;
  const findings = all.flatMap(({ row, evidenceId }) => [
    ...(BigInt(row.overduePaise ?? 0) > 0n || row.dpd.some(value => value >= 30) ?
      [{ text: `Reported overdue or at least 30 days past due on ${row.account}.`, evidenceIds: [evidenceId] }] : []),
    ...(row.role === "PERSONAL_BORROWER" && BigInt(row.outstandingPaise ?? 0) > 0n ?
      [{ text: `Confirm whether personal obligation ${row.account} was declared and is relevant to repayment.`, evidenceIds: [evidenceId] }] : []),
  ]);
  const sourceLinks: Record<string,string> = {};
  const businessCc = all.filter(({row})=>row.role==="BUSINESS_BORROWER" && row.product==="CASH_CREDIT");
  if (businessCc.length === 1) {
    const {input}=await financialInput(db,id);
    const source = input.facts.find(fact=>fact.key==="cc_limit" && fact.period==="CURRENT" && fact.unit==="INR");
    const reported = businessCc[0];
    const amount = /^([0-9]{1,16})(?:\.([0-9]{1,2}))?$/.exec(source?.value??"");
    if (source && amount && reported.row.limitPaise!==null) {
      const sourcePaise=BigInt(amount[1]+(amount[2]??"").padEnd(2,"0"));
      if (sourcePaise!==BigInt(reported.row.limitPaise)) {
        sourceLinks[source.evidenceId]=`/documents/${source.documentId}/pages/${source.page}`;
        findings.push({text:"The reported business cash-credit limit differs from the reviewed financial schedule. Confirm the account and dates.",
          evidenceIds:[reported.evidenceId,source.evidenceId]});
      }
    }
  }
  for (const item of reports) {
    if (item.ageDays > 90 || item.ageDays < 0 || item.held || item.report.coverage !== "FULL") {
      findings.push({ text: `Review the date, coverage and source agreement for ${item.report.id}.`, evidenceIds: [item.evidence.report] });
    }
    item.report.inquiries.forEach((inquiry, index) => {
      const age = (Date.parse(item.report.asOf) - Date.parse(inquiry.date)) / 86_400_000;
      if (age >= 0 && age <= 90) findings.push({ text: `Recent reported credit inquiry dated ${inquiry.date}.`, evidenceIds: [item.evidence["inquiry/" + index]] });
    });
  }
  return { reports, reviewable, links, findings, sourceLinks, exposures: {
    businessOutstanding, personalOutstanding, guaranteedLimit: reviewable.length ? total(guarantees, "limitPaise") : null,
    uniqueOutstanding: !unlinked && businessOutstanding !== null && personalOutstanding !== null
      ? (BigInt(businessOutstanding) + BigInt(personalOutstanding)).toString() : null,
    overdue: !unlinked && businessOutstanding !== null && personalOutstanding !== null ? total([...business, ...personal], "overduePaise") : null,
  } };
}

const base = { expectedVersion: z.number().int().positive(), requestId: z.uuid(), reason: z.string().trim().min(10).max(1000) };
const command = z.discriminatedUnion("action", [
  z.object({ ...base, action: z.literal("REVIEW"), reportId: z.uuid(), disposition: z.enum(["REVIEWED", "HOLD"]) }).strict(),
  z.object({ ...base, action: z.literal("LINK"), basis: z.string().regex(/^[a-f0-9]{64}$/),
    disposition: z.enum(["LINKED", "DISTINCT"]) }).strict(),
]);

export async function reviewMockBureau(actorId: string, id: string, raw: unknown) {
  if (!mockBureauEnabled()) throw new WorkflowError(404, "Synthetic bureau unavailable.");
  const input = command.parse(raw);
  return transaction(async db => {
    const { app } = await staffCase(db, actorId, id, true);
    const key = `bureau-review/${id}/${input.requestId}`;
    const prior = (await db.query("SELECT payload FROM workflow_events WHERE idempotency_key=$1", [key])).rows[0];
    const commandHash = digest(input);
    if (prior) {
      if (prior.payload.commandHash !== commandHash) throw new WorkflowError(409, "Request key reused.");
      return { reviewed: true };
    }
    if (app.version !== input.expectedVersion) throw new WorkflowError(409, "Application changed. Refresh before reviewing.");
    const assessment = await bureauAssessmentIn(db, id);
    const common = { schemaVersion: 1, commandHash, disposition: input.disposition, reason: input.reason };
    if (input.action === "REVIEW") {
      const report = assessment.reports.find(row => row.id === input.reportId);
      if (!report) throw new WorkflowError(404, "Current report unavailable.");
      if (input.disposition === "REVIEWED" && report.held && (await db.query(`SELECT 1 FROM workflow_events
        WHERE application_id=$1 AND type='bureau.report_conflict' AND payload->>'providerReportId'=$2 LIMIT 1`, [id, report.report.id])).rowCount) {
        throw new WorkflowError(422, "Resolve the source disagreement with a new report before review.");
      }
      if (input.disposition === "REVIEWED" && report.reviewed || input.disposition === "HOLD" && report.held) return { reviewed: true };
      await event(db, id, actorId, "bureau.report_reviewed", key, { ...common, reportId: report.id, consentId: report.consentId });
    } else {
      const link = assessment.links.find(row => row.basis === input.basis);
      if (!link?.reviewable || input.disposition === "LINKED" && !link.amountsAgree) {
        throw new WorkflowError(422, "Review both current reports and resolve any difference before linking.");
      }
      if (link.disposition === input.disposition) return { reviewed: true };
      await event(db, id, actorId, "bureau.facility_reviewed", key, { ...common, basis: link.basis, evidenceIds: link.sourceIds });
    }
    await invalidateBureauPackagesIn(db, id, "Bureau review changed. Review a new package.");
    await db.query("UPDATE applications SET version=version+1,updated_at=now() WHERE id=$1", [id]);
    return { reviewed: true };
  });
}

export async function bureauReviewData(actorId: string, id: string) {
  if (!mockBureauEnabled()) throw new WorkflowError(404, "Synthetic bureau unavailable.");
  return transaction(async db => {
    await staffCase(db, actorId, id, true);
    return bureauAssessmentIn(db, id);
  });
}

export async function bureauEvidence(actorId: string, id: string, evidenceId: string) {
  if (!mockBureauEnabled()) throw new WorkflowError(404, "Synthetic bureau unavailable.");
  return transaction(async db => {
    await staffCase(db, actorId, id, true);
    const reports = await currentBureauIn(db, id);
    if (!reports.some(report => Object.values(report.evidence).includes(evidenceId))) throw new WorkflowError(404, "Current evidence unavailable.");
    return (await db.query("SELECT quote,locator,document_id FROM evidence WHERE id=$1 AND application_id=$2", [evidenceId, id])).rows[0];
  });
}
