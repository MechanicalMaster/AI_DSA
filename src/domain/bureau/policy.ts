import type pg from "pg";
import { applicableSubjectsIn, mockBureauEnabled } from "./service";
import { bureauAssessmentIn } from "./review";
import { rupees } from "./report";

export async function bureauPolicyIn(db: pg.Client, id: string, asOf?: Date) {
  if (!mockBureauEnabled()) return null;
  const assessment = await bureauAssessmentIn(db, id, asOf);
  const expected = await applicableSubjectsIn(db, id);
  const consumer = assessment.reviewable.filter(row => row.report.type === "CONSUMER");
  const commercial = assessment.reviewable.find(row => row.report.type === "COMMERCIAL");
  const scores = consumer.flatMap(row => row.report.type === "CONSUMER" && row.report.score !== null ? [row.report.score] : []);
  const requiredConsumers = expected.filter(subject => subject.type === "CONSUMER");
  const evidence = (rows: typeof assessment.reviewable) => rows.map(row => row.evidence.report).filter(Boolean);
  const metric = (paise: string | null) => ({
    value: paise === null ? null : rupees(paise), sources: paise === null ? [] : evidence(assessment.reviewable),
  });
  const allConsumers = requiredConsumers.length > 0 && scores.length === requiredConsumers.length;
  const commercialRank = commercial?.report.type === "COMMERCIAL" ? commercial.report.rank : null;
  return {
    fields: {
      consumer_score: { value: allConsumers ? String(Math.min(...scores)) : null, sources: allConsumers ? evidence(consumer) : [] },
      commercial_rank: { value: commercialRank === null ? null : String(commercialRank), sources: commercial ? evidence([commercial]) : [] },
      commercial_report_fresh: { value: commercial ? "VERIFIED" : null, sources: commercial ? evidence([commercial]) : [] },
      bureau_outstanding_inr: metric(assessment.exposures.uniqueOutstanding),
      bureau_overdue_inr: metric(assessment.exposures.overdue),
    },
    documentIds: commercial && allConsumers ? assessment.reviewable.map(row => row.id) : [],
    reports: assessment.reviewable.map(row => ({
      id: row.id, consentId: row.consentId, source: row.evidence.report, shareAllowed: row.shareAllowed,
      validUntil: new Date(Math.min(Date.parse(row.expiresAt), Date.parse(row.report.asOf) + 91 * 86_400_000)).toISOString(),
      subject: row.report.subject, type: row.report.type, asOf: row.report.asOf,
      value: row.report.type === "CONSUMER" ? row.report.score : row.report.rank,
      scale: row.report.scale,
    })),
    exposure: assessment.exposures,
    findings: assessment.findings.filter(finding => finding.evidenceIds.every(sourceId =>
      assessment.reviewable.some(row => Object.values(row.evidence).includes(sourceId)))),
  };
}
export type BureauPolicySnapshot = NonNullable<Awaited<ReturnType<typeof bureauPolicyIn>>>;
