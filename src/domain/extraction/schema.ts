import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";

export const fieldKeys = [
  "revenue","cogs","opex","ebitda","depreciation","ebit","interest","pbt","tax","pat",
  "cash","receivables","inventory","other_current_assets","fixed_assets","current_assets","total_assets",
  "trade_payables","cc_outstanding","other_current_liabilities","current_liabilities","long_term_debt","equity","total_liabilities_equity",
  "vintage_years","category","constitution","cc_limit","cc_headroom","requested_amount",
  "bank_opening","bank_credits","bank_debits","bank_closing","gst_supplies","gst_total",
  "reconciliation_adjustment","reconciliation_residual",
] as const;

export const extractionSchema = z.object({
  docType: z.enum(["FINANCIALS","BANK","GST","RECONCILIATION","UNKNOWN"]),
  entity: z.string().min(1).max(160),
  period: z.string().min(1).max(40),
  currency: z.literal("INR"),
  fields: z.array(z.object({
    key: z.enum(fieldKeys), period: z.string().min(1).max(40),
    value: z.string().max(200).nullable(),
    unit: z.enum(["INR","INR_LAKH","YEARS","TEXT"]),
    page: z.number().int().min(1).max(100),
    quote: z.string().min(1).max(2000),
    confidence: z.number().min(0).max(1),
  }).strict()).max(300),
  issues: z.array(z.string().max(300)).max(30),
}).strict();

export type Extraction = z.infer<typeof extractionSchema>;
export const normalize = (s: string) => s.replace(/\s+/g," ").trim();
const entityName = (s: string) => normalize(s).toLowerCase();
export function validateExtraction(raw: unknown, pages: string[], borrower: string) {
  const result = extractionSchema.parse(raw);
  if (entityName(result.entity) !== entityName(borrower) ||
      !pages.some(p => entityName(p).includes(entityName(result.entity))))
    throw new Error("Document entity needs review");
  if (result.docType === "UNKNOWN" || !result.fields.length || result.issues.length)
    throw new Error("Incomplete document needs review");
  const seen = new Set<string>();
  for (const field of result.fields) {
    const page = pages[field.page - 1];
    if (!page || !normalize(page).includes(normalize(field.quote))) throw new Error("Invalid source evidence");
    const token = field.key + "/" + field.period;
    if (seen.has(token)) throw new Error("Duplicate field");
    seen.add(token);
    if (!/^(FY\d{2}|\d{4}-(0[1-9]|1[0-2])|CURRENT)$/.test(field.period)) throw new Error("Invalid field period");
    const text = ["category","constitution"].includes(field.key);
    if (text !== (field.unit === "TEXT")) throw new Error("Invalid unit");
    if (field.key === "vintage_years" && field.unit !== "YEARS") throw new Error("Invalid vintage unit");
    if (!text && field.key !== "vintage_years" && !["INR","INR_LAKH"].includes(field.unit)) throw new Error("Invalid money unit");
    if (!text && field.key !== "vintage_years" && /INR\s+lakh/i.test(page) && field.unit !== "INR_LAKH")
      throw new Error("Source currency scale mismatch");
    if (field.period.startsWith("FY") && !page.includes(field.period) && !page.includes("20"+field.period.slice(2)))
      throw new Error("Fiscal period missing from source page");
    if (/^\d{4}-\d{2}$/.test(field.period) && !field.quote.includes(field.period))
      throw new Error("Month missing from evidence");
    if (field.value !== null) {
      if (text) {
        if (!normalize(field.quote).includes(normalize(field.value))) throw new Error("Unsupported text");
      } else {
        if (!/^-?\d+(\.\d{1,2})?$/.test(field.value)) throw new Error("Invalid decimal");
        const value = new Prisma.Decimal(field.value);
        const tokens = field.quote.replace(/,/g,"").match(/-?\d+(?:\.\d+)?/g) ?? [];
        if (!tokens.some(t => new Prisma.Decimal(t).eq(value))) throw new Error("Unsupported amount");
      }
    }
  }
  return result;
}

export function normalizedValue(field: Extraction["fields"][number]) {
  if (field.value === null) return null;
  return field.unit === "INR_LAKH" ? new Prisma.Decimal(field.value).mul(100000).toFixed(2) : field.value;
}
