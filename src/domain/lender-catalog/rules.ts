import { bureauFields } from "../bureau/fields";
import { z } from "zod";

export const fields = {
  vintage_years: { label:"Years in business", unit:"YEARS", kind:"number" },
  revenue_fy26_inr: { label:"FY26 revenue", unit:"INR", kind:"number" },
  requested_amount_inr: { label:"Requested amount", unit:"INR", kind:"number" },
  debt_equity: { label:"Debt to equity", unit:"RATIO", kind:"number" },
  bureau_score: { label:"Bureau score", unit:"POINTS", kind:"number" },
  category: { label:"Business category", unit:"TEXT", kind:"text" },
  ...bureauFields,
} as const;

const decimal = z.string().regex(/^\d{1,16}(\.\d{1,6})?$/);
const text = z.string().trim().min(1).max(120);
export const rule = z.object({
  id:z.string().regex(/^[A-Z0-9_-]{1,24}$/),
  field:z.enum(Object.keys(fields) as [keyof typeof fields,...(keyof typeof fields)[]]),
  op:z.enum(["gte","lte","eq","in","exists","between"]),
  values:z.array(text).max(20),
  type:z.enum(["mandatory","deviable","preference"]),
  evidence:z.enum(["reviewed","reviewed_or_confirmed"]),
  reason:z.string().trim().min(5).max(500),
}).strict().superRefine((row,ctx) => {
  const count = row.op==="exists" ? 0 : row.op==="between" ? 2 : 1;
  const validCount = row.op==="in" ? row.values.length>=1 : row.values.length===count;
  const numeric = fields[row.field].kind==="number";
  const compatible = numeric || !["gte","lte","between"].includes(row.op);
  const validNumbers = !numeric || row.values.every(value => decimal.safeParse(value).success);
  const ordered = row.op!=="between" || !numeric || !validCount || !validNumbers || compareDecimals(row.values[0],row.values[1])<=0;
  const typedRank = row.field !== "commercial_rank" ||
    !["gte"].includes(row.op) && row.values.every(value => /^(?:[1-9]|10)$/.test(value));
  const typedScore = row.field !== "consumer_score" || row.values.every(value => /^(?:[3-8][0-9]{2}|900)$/.test(value));
  if (!validCount || !compatible || !validNumbers || !ordered || !typedRank || !typedScore)
    ctx.addIssue({code:"custom",path:["values"],message:"Rule operator and thresholds must match the selected field."});
});

function compareDecimals(a:string,b:string) {
  const normalize = (value:string) => {
    const [whole,fraction=""] = value.split(".");
    return BigInt(whole+fraction.padEnd(6,"0"));
  };
  const left = normalize(a), right = normalize(b);
  return left===right ? 0 : left<right ? -1 : 1;
}

export const draftSchema = z.object({
  annualRate:decimal, processingFee:decimal, fixedFee:decimal,
  tenorDays:z.number().int().min(1).max(3650), tatDays:z.number().int().min(1).max(365),
  purpose:z.enum(["inventory","working_capital","equipment","other"]).optional(),
  repayment:z.enum(["bullet","installments"]).optional(),
  collateral:z.enum(["none","inventory","receivables","property"]),
  documents:z.array(z.enum(["FINANCIALS","BANK","GST","BUREAU"])).max(4),
  rules:z.array(rule).min(1).max(20),
}).strict().superRefine((draft,ctx) => {
  for (const key of ["annualRate","processingFee"] as const) {
    if (decimal.safeParse(draft[key]).success && compareDecimals(draft[key],"100")>0) ctx.addIssue({code:"custom",path:[key],message:"Percentage must be at most 100."});
  }
  if (new Set(draft.rules.map(row => row.id)).size!==draft.rules.length)
    ctx.addIssue({code:"custom",path:["rules"],message:"Rule IDs must be unique."});
  if (new Set(draft.documents).size!==draft.documents.length)
    ctx.addIssue({code:"custom",path:["documents"],message:"Document requirements must be unique."});
});
