import { z } from "zod";

export const reportTypes = ["CONSUMER", "COMMERCIAL"] as const;
export const bureauScenarios = ["STANDARD", "NO_HIT", "THIN_FILE", "TIMEOUT", "SUBJECT_MISMATCH", "PARTIAL",
  "STALE", "CONSUMER_SCORE_650", "COMMERCIAL_RANK_7"] as const;
export const reportType = z.enum(reportTypes);
export const subjectKey = z.string().regex(/^SYN-[A-Z]+-\d{2}$/);
const money = z.string().regex(/^\d{1,17}$/);
const token = z.string().regex(/^[A-Z0-9-]{1,48}$/);
export const tradeline = z.object({
  account: token, lender: token, product: z.enum(["CASH_CREDIT", "TERM_LOAN"]),
  role: z.enum(["BUSINESS_BORROWER", "PERSONAL_BORROWER", "PROPRIETOR_LINKED", "GUARANTOR"]),
  limitPaise: money.nullable(), outstandingPaise: money.nullable(), overduePaise: money.nullable(),
  dpd: z.array(z.number().int().min(0).max(999)).max(36), status: z.enum(["OPEN", "CLOSED", "UNKNOWN"]),
}).strict();
const common = {
  id: token, subject: subjectKey, asOf: z.iso.date(), synthetic: z.literal(true),
  coverage: z.enum(["FULL", "THIN_FILE", "PARTIAL"]),
  facilities: z.array(tradeline).max(25),
  inquiries: z.array(z.object({ date: z.iso.date(), product: token }).strict()).max(25),
};
export const bureauReport = z.discriminatedUnion("type", [
  z.object({ ...common, type: z.literal("CONSUMER"), model: z.literal("MOCK-CONSUMER-V1"),
    score: z.number().int().min(300).max(900).nullable(), scale: z.tuple([z.literal(300), z.literal(900)]) }).strict(),
  z.object({ ...common, type: z.literal("COMMERCIAL"), model: z.literal("MOCK-COMMERCIAL-V1"),
    rank: z.number().int().min(1).max(10).nullable(), scale: z.tuple([z.literal(1), z.literal(10)]),
    direction: z.literal("LOWER_BETTER") }).strict(),
]).refine(report => new Set(report.facilities.map(row => row.lender + "/" + row.account)).size === report.facilities.length,
  "Duplicate accounts within one report");
export type BureauReport = z.infer<typeof bureauReport>;
export type ReportType = z.infer<typeof reportType>;
export type BureauScenario = typeof bureauScenarios[number];

export function rupees(paise: string | null) {
  if (paise === null) return "Unknown";
  const digits = paise.padStart(3, "0");
  return digits.slice(0, -2) + "." + digits.slice(-2);
}
