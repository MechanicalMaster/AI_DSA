import { bureauReport, type BureauReport, type BureauScenario, type ReportType } from "./report";

const cc = { account: "CC-01", lender: "MOCK-BANK-X", product: "CASH_CREDIT", limitPaise: "500000000",
  outstandingPaise: "450000000", overduePaise: "0", dpd: [0, 0, 0], status: "OPEN" } as const;
const reports = [
  { id: "MOCK-C-01", subject: "SYN-PROP-01", type: "CONSUMER", asOf: "2026-12-01", synthetic: true,
    model: "MOCK-CONSUMER-V1", score: 720, scale: [300, 900], coverage: "FULL",
    facilities: [{ ...cc, role: "PROPRIETOR_LINKED" },
      { account: "PL-01", lender: "MOCK-NBFC-Z", product: "TERM_LOAN", role: "PERSONAL_BORROWER",
        limitPaise: "100000000", outstandingPaise: "80000000", overduePaise: "0", dpd: [0, 0, 0], status: "OPEN" }],
    inquiries: [{ date: "2026-11-15", product: "BUSINESS-LOAN" }] },
  { id: "MOCK-B-01", subject: "SYN-BIZ-01", type: "COMMERCIAL", asOf: "2026-12-01", synthetic: true,
    model: "MOCK-COMMERCIAL-V1", rank: 4, scale: [1, 10], direction: "LOWER_BETTER", coverage: "FULL",
    facilities: [{ ...cc, role: "BUSINESS_BORROWER" },
      { account: "TL-01", lender: "MOCK-BANK-Y", product: "TERM_LOAN", role: "BUSINESS_BORROWER",
        limitPaise: "200000000", outstandingPaise: "120000000", overduePaise: "5000000", dpd: [0, 0, 30], status: "OPEN" }],
    inquiries: [] },
].map(value => bureauReport.parse(value));

export function mockResult(subject: string, type: ReportType, scenario: BureauScenario):
  { kind: "TIMEOUT" | "NO_HIT" } | { kind: "RESULT"; report: BureauReport } {
  if (scenario === "TIMEOUT") return { kind: "TIMEOUT" };
  const fixture = reports.find(report => report.subject === subject && report.type === type);
  if (scenario === "NO_HIT" || !fixture) return { kind: "NO_HIT" };
  const report = structuredClone(fixture);
  if (scenario !== "STANDARD") report.id += "-" + scenario.replaceAll("_", "-");
  if (scenario === "SUBJECT_MISMATCH") report.subject = "SYN-OTHER-99";
  if (scenario === "STALE") report.asOf = "2025-01-01";
  if (scenario === "CONSUMER_SCORE_650" && report.type === "CONSUMER") report.score = 650;
  if (scenario === "COMMERCIAL_RANK_7" && report.type === "COMMERCIAL") report.rank = 7;
  if (scenario === "THIN_FILE" || scenario === "PARTIAL") {
    const thin = scenario === "THIN_FILE";
    report.coverage = scenario;
    report.facilities = thin ? [] : report.facilities.slice(0, 1);
    if (report.type === "CONSUMER") report.score = null;
    else report.rank = null;
  }
  return { kind: "RESULT", report: bureauReport.parse(report) };
}
