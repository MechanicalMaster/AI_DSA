import { bindFinancialColumns } from "../financials/columns";
import { bankStatementSchema,aggregateBankStatement } from "../banking/aggregate";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";

export const fieldKeys = [
  "revenue","cogs","opex","ebitda","depreciation","ebit","interest","pbt","tax","pat",
  "opening_inventory","purchases","direct_costs","gross_profit",
  "cash","receivables","inventory","other_current_assets","fixed_assets","current_assets","total_assets",
  "trade_payables","cc_outstanding","other_current_liabilities","current_liabilities","long_term_debt","equity","total_liabilities_equity",
  "vintage_years","category","constitution","cc_limit","cc_headroom","requested_amount",
  "bank_opening","bank_credits","bank_debits","bank_closing","gst_supplies","gst_total",
  "gst_purchases","gst_entity_name","gst_entity_gstin",
  "gst_supplier_1_name","gst_supplier_1_gstin","gst_supplier_1_purchases",
  "gst_supplier_2_name","gst_supplier_2_gstin","gst_supplier_2_purchases",
  "gst_supplier_3_name","gst_supplier_3_gstin","gst_supplier_3_purchases",
  "reconciliation_adjustment","reconciliation_residual",
] as const;

export const extractionSchema = z.object({
  docType: z.enum(["FINANCIALS","BANK","GST","RECONCILIATION","UNKNOWN"]),
  entity: z.string().min(1).max(160),
  period: z.string().min(1).max(40),
  currency: z.literal("INR"),
  fields: z.array(z.object({
    key: z.enum(fieldKeys), period: z.string().min(1).max(40),
    value: z.string().max(200).nullable().describe("For money/YEARS: decimal digits only, e.g. 540 or 120.50, never labels, currency, commas or a whole row. For TEXT: only the requested name/GSTIN/text. Null when unknown."),
    unit: z.enum(["INR","INR_LAKH","YEARS","TEXT"]),
    page: z.number().int().min(1).max(100),
    quote: z.string().min(1).max(2000).describe("Verbatim contiguous substring of supplied page text supporting the value. Labels belong here, not in value."),
    confidence: z.number().min(0).max(1),
  }).strict()).max(300),
  bankStatement: bankStatementSchema.nullable().default(null).describe("For transaction-level BANK documents: raw statement and every transaction, no aggregation. Null for other documents or legacy monthly summaries."),
  issues: z.array(z.string().max(300)).max(30),
}).strict();

export type Extraction = z.infer<typeof extractionSchema>;
export const normalize = (s: string) => s.replace(/\s+/g," ").trim();
const entityName = (s: string) => normalize(s).toLowerCase();
export function validateExtraction(raw: unknown, pages: string[], borrower: string, confirmedGstin?: string) {
  const result = extractionSchema.parse(raw);
  if (!pages.some(p=>entityName(p).includes(entityName(result.entity))))throw new Error("Document entity unsupported by source");
  if (entityName(result.entity)!==entityName(borrower))throw new Error("Document entity needs review");
  if (result.docType === "UNKNOWN" || (!result.fields.length && !result.bankStatement) || result.issues.length)
    throw new Error("Incomplete document needs review");
  if(result.bankStatement) {
    if(result.docType!=="BANK"||result.fields.length) throw new Error("Bank transactions must be aggregated server-side only");
    aggregateBankStatement(result.bankStatement,pages);
  } else if(result.docType==="BANK" && pages.some(p=>/^\s*(?:\d{2}\/\d{2}\/\d{2,4}|\d{4}-\d{2}-\d{2})\s+/m.test(p))) throw new Error("Transaction-level banking extraction required");
  if(result.docType==="FINANCIALS")result.fields=bindFinancialColumns(result.fields,pages);
  const seen = new Map<string,Extraction["fields"][number]>();
  for (const field of result.fields) {
    const page = pages[field.page - 1];
    if (!page || !normalize(page).includes(normalize(field.quote))) throw new Error("Invalid source evidence");
    const token = field.key + "/" + field.period;

    if (!/^(FY\d{2}|\d{4}-(0[1-9]|1[0-2])|CURRENT)$/.test(field.period)) throw new Error("Invalid field period");
    const text = ["category","constitution","gst_entity_name","gst_entity_gstin"].includes(field.key) || /^gst_supplier_[123]_(name|gstin)$/.test(field.key);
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
    const previous=seen.get(token);
    if(previous) {
      const currency=["INR","INR_LAKH"].includes(field.unit)&&["INR","INR_LAKH"].includes(previous.unit);
      const same=field.value===null||previous.value===null ? field.value===previous.value : currency ?
        new Prisma.Decimal(normalizedValue(field)!).eq(normalizedValue(previous)!) : field.unit===previous.unit&&normalize(field.value)===normalize(previous.value);
      if(result.docType!=="FINANCIALS"||!same)throw new Error("Conflicting or duplicate field");
      previous.confidence=Math.min(previous.confidence,field.confidence);
    }else seen.set(token,field);
  }
  result.fields=[...seen.values()];
  if (result.docType === "GST") validateGst(result, pages, borrower, confirmedGstin);
  return result;
}

export function normalizedValue(field: Extraction["fields"][number]) {
  if (field.value === null) return null;
  return field.unit === "INR_LAKH" ? new Prisma.Decimal(field.value).mul(100000).toFixed(2) : field.value;
}


/** A narrow persistence contract: source page text remains evidence, never extra financial facts. */
function validateGst(result: Extraction, pages: string[], borrower: string, confirmedGstin?: string) {
  const allowed = /^(gst_total|gst_purchases|gst_entity_name|gst_entity_gstin|gst_supplier_[123]_(name|gstin|purchases))$/;
  if (result.fields.some(f => !allowed.test(f.key))) throw new Error("GST field outside underwriting scope");
  const identity = (key: string) => result.fields.find(f => f.key === key && f.period === "CURRENT");
  const name = identity("gst_entity_name"), gstin = identity("gst_entity_gstin");
  if(gstin?.value&&confirmedGstin&&gstin.value!==confirmedGstin&&name?.value&&name.page===gstin.page&&/Entity\s+Profile/i.test(pages[gstin.page-1])&&/GSTIN/i.test(gstin.quote))throw new Error("Confirmed GSTIN mismatch");
  if (!name?.value || !gstin?.value || !confirmedGstin || gstin.value !== confirmedGstin || name.page !== gstin.page ||
      !/Entity\s+Profile/i.test(pages[name.page-1]) || !/Trade\s+Name/i.test(name.quote) ||
      !/GSTIN/i.test(gstin.quote) || entityName(name.value) !== entityName(borrower) ||
      entityName(result.entity) !== entityName(name.value) || !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin.value))
    throw new Error("GST Entity Profile needs review");
  const years = [...new Set(result.fields.filter(f=>f.key === "gst_total").map(f=>f.period))].sort();
  if (years.length !== 2 || years.some(y=>!/^FY\d{2}$/.test(y)) || Number(years[1].slice(2)) !== Number(years[0].slice(2))+1)
    throw new Error("Two consecutive complete GST years required");
  const required = ["gst_total","gst_purchases", ...[1,2,3].flatMap(rank=>[
    `gst_supplier_${rank}_name`,`gst_supplier_${rank}_gstin`,`gst_supplier_${rank}_purchases`])];
  if (result.fields.length !== 2 + 2*required.length) throw new Error("Incomplete GST underwriting summary");
  for (const year of years) {
    const field = (key: string) => result.fields.find(f=>f.key===key && f.period===year);
    if (required.some(key=>!field(key)?.value)) throw new Error("Incomplete GST year");
    const sales = field("gst_total")!, purchases = field("gst_purchases")!;
    if (!/(?:total|net)\s+(?:sales|revenue|supplies)/i.test(sales.quote) || !/(?:total|net)\s+purchases/i.test(purchases.quote))
      throw new Error("GST annual measure needs review");
    if (![sales,purchases].every(f=>/taxable/i.test(pages[f.page-1]) && /excluding GST/i.test(pages[f.page-1])))
      throw new Error("GST taxable basis needs review");
    let previous = new Prisma.Decimal(normalizedValue(purchases)!);
    let supplierTotal = new Prisma.Decimal(0);
    const identities = new Set<string>();
    for (const rank of [1,2,3]) {
      const n=field(`gst_supplier_${rank}_name`)!, id=field(`gst_supplier_${rank}_gstin`)!, amount=field(`gst_supplier_${rank}_purchases`)!;
      if (n.page!==id.page || n.page!==amount.page || !/Supplier-wise Purchases/i.test(pages[n.page-1]) || identities.has(id.value!))
        throw new Error("GST supplier row needs review");
      // Bind cell-level model citations to one explicitly ranked source row. Never repair unsupported values.
      const lines=pages[n.page-1].split("\n");
      const start=lines.findIndex(line=>new RegExp(`^${rank}\\s+`).test(line.trim()));
      if(start<0) throw new Error("GST source supplier rank needs review");
      let end=start+1;
      while(end<lines.length && !/^\d+\s+|^Total\s+purchases/i.test(lines[end].trim()))end++;
      const row=lines.slice(start,end).join("\n").trim(), source=normalize(row);
      if (![n,id,amount].every(f=>source.includes(normalize(f.quote))) || !source.includes(n.value!) || !source.includes(id.value!))
        throw new Error("GST supplier row needs review");
      // Money must be a standalone numeric token, not digits from the GSTIN or the source rank.
      const numeric=source.replace(/^\d+\s+/,"").match(/(?<![A-Za-z0-9])-?\d[\d,]*(?:\.\d+)?(?![A-Za-z0-9])/g) ?? [];
      if(!numeric.some(v=>new Prisma.Decimal(v.replaceAll(",","")).eq(amount.value!))) throw new Error("GST supplier amount needs review");
      n.quote=id.quote=amount.quote=row;
      identities.add(id.value!);
      const value = new Prisma.Decimal(normalizedValue(amount)!);
      if (value.lt(0) || value.gt(previous)) throw new Error("GST supplier ranking needs review");
      previous=value; supplierTotal=supplierTotal.add(value);
    }
    if (supplierTotal.gt(normalizedValue(purchases)!) || new Prisma.Decimal(normalizedValue(sales)!).lt(0))
      throw new Error("Invalid GST annual total");
  }
}
