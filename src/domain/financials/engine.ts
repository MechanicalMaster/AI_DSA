import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";

const D = Prisma.Decimal.clone({ precision: 40, rounding: Prisma.Decimal.ROUND_HALF_UP });
const money = z.string().regex(/^-?\d{1,18}(\.\d{1,2})?$/);
const nonnegativeMoney = money.refine(s => new D(s).gte(0), "Nonnegative INR required");
export const assumptionsSchema = z.object({
  asOf: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-01$/),
  minimumReserve: nonnegativeMoney,
  cashBasisVerified: z.boolean(),
  headroomVerified: z.boolean(),
  inventoryPurposeVerified: z.boolean(),
  reviewNote: z.string().trim().min(1).max(2000),
}).strict();
export type Assumptions = z.infer<typeof assumptionsSchema>;

export const inputSchema = z.object({
  facts: z.array(z.object({
    key: z.string(), period: z.string(), value: z.string().nullable(), unit: z.string(),
    factId: z.string(), evidenceId: z.string(), documentId: z.string(), page: z.number().int().positive(),
    sourceHash: z.string(), sourceMode: z.enum(["replay","live","unknown"]), documentVersion: z.number().int().positive(),
  }).strict()),
  assumptions: assumptionsSchema.nullable(),
}).strict();
export type FinancialInput = z.infer<typeof inputSchema>;
export const calculationVersion = "financial-v1";
export const spreadKeys = [
  "revenue","cogs","opex","ebitda","depreciation","ebit","interest","pbt","tax","pat","cash",
  "receivables","inventory","other_current_assets","fixed_assets","current_assets","total_assets",
  "trade_payables","cc_outstanding","other_current_liabilities","current_liabilities","long_term_debt","equity","total_liabilities_equity",
] as const;

function monthAt(asOf: string, offset: number) {
  const [year,month] = asOf.split("-").map(Number);
  const date = new Date(Date.UTC(year,month - 1 + offset,1));
  return date.toISOString().slice(0,7);
}

export function calculateFinancials(raw: FinancialInput) {
  const input = inputSchema.parse(raw);
  const selected = new Map<string, FinancialInput["facts"][number]>();
  for (const fact of input.facts) {
    const key = fact.key + "/" + fact.period;
    if (selected.has(key)) throw new Error("Ambiguous financial inputs");
    selected.set(key,fact);
  }
  const get = (key: string,period: string | null) => {
    const fact = selected.get(key + "/" + period);
    if (!fact || fact.unit !== "INR" || fact.value === null || !money.safeParse(fact.value).success) return null;
    return new D(fact.value);
  };
  const issues: string[] = [];
  const asOf = input.assumptions?.asOf ?? null;
  const years = input.facts.map(f => /^FY(\d{2})$/.exec(f.period)).filter(m => m !== null).map(m => Number(m![1]));
  const currentYear = asOf ? Number(asOf.slice(2,4)) - (Number(asOf.slice(5,7)) < 4 ? 1 : 0) :
    years.length ? Math.max(...years) : null;
  const currentPeriod = currentYear === null ? null : "FY" + String(currentYear).padStart(2,"0");
  const priorPeriod = currentYear === null ? null : "FY" + String(currentYear - 1).padStart(2,"0");
  const spread = spreadKeys.map(key => ({ key, prior: get(key,priorPeriod)?.toFixed(2) ?? null,
    current: get(key,currentPeriod)?.toFixed(2) ?? null }));
  const current = (key: string) => get(key,currentPeriod);
  const ratio = (numerator: Prisma.Decimal | null,denominator: Prisma.Decimal | null) =>
    numerator !== null && denominator !== null && denominator.gt(0) ? numerator.div(denominator).toFixed(8) : null;
  const sum = (...values: (Prisma.Decimal | null)[]) =>
    values.every(v => v !== null) ? values.reduce<Prisma.Decimal>((a,b) => a.add(b!),new D(0)) : null;
  const previousRevenue = get("revenue",priorPeriod);
  const revenue = current("revenue");
  const ratios = {
    revenue_growth: ratio(revenue !== null && previousRevenue !== null ? revenue.sub(previousRevenue) : null,previousRevenue),
    ebitda_margin: ratio(current("ebitda"),revenue),
    current_ratio: ratio(current("current_assets"),current("current_liabilities")),
    debt_equity: ratio(sum(current("cc_outstanding"),current("long_term_debt")),current("equity")),
    interest_coverage: ratio(current("ebit"),current("interest")),
  };
  for (const [name,value] of Object.entries(ratios)) if (value === null) issues.push(name + " is unknown because inputs are missing or its denominator is nonpositive.");

  const tieOuts: { period: string; check: string; status: "PASS" | "FAIL" | "UNKNOWN" }[] = [];
  for (const period of [priorPeriod,currentPeriod]) {
    if (!period) continue;
    const check = (name:string,left:string,terms:[string,number][]) => {
      const values = terms.map(([key,sign]) => get(key,period)?.mul(sign) ?? null);
      const calculated = sum(...values), reported = get(left,period);
      const status = calculated === null || reported === null ? "UNKNOWN" : calculated.eq(reported) ? "PASS" : "FAIL";
      tieOuts.push({period,check:name,status});
      if(status === "FAIL") issues.push(period + " " + name + " does not reconcile.");
    };
    check("EBITDA","ebitda",[["revenue",1],["cogs",-1],["opex",-1]]);
    check("EBIT","ebit",[["ebitda",1],["depreciation",-1]]);
    check("PBT","pbt",[["ebit",1],["interest",-1]]);
    check("PAT","pat",[["pbt",1],["tax",-1]]);
    check("current assets","current_assets",[["cash",1],["receivables",1],["inventory",1],["other_current_assets",1]]);
    check("total assets","total_assets",[["current_assets",1],["fixed_assets",1]]);
    check("current liabilities","current_liabilities",[["trade_payables",1],["cc_outstanding",1],["other_current_liabilities",1]]);
    check("balance sheet","total_assets",[["current_liabilities",1],["long_term_debt",1],["equity",1]]);
    check("reported total liabilities and equity","total_liabilities_equity",[["total_assets",1]]);
  }

  const historyMonths = asOf ? Array.from({length:12},(_,i) => monthAt(asOf,i - 12)) :
    [...new Set(input.facts.filter(f => f.key.startsWith("bank_") && /^\d{4}-\d{2}$/.test(f.period)).map(f => f.period))].sort();
  const history = historyMonths.map(month => {
    const opening = get("bank_opening",month), credits = get("bank_credits",month),
      debits = get("bank_debits",month), closing = get("bank_closing",month);
    const net = credits !== null && debits !== null ? credits.sub(debits) : null;
    const complete = opening !== null && credits !== null && debits !== null && closing !== null;
    const status = !complete ? "UNKNOWN" : opening!.add(net!).eq(closing!) && closing!.gte(0) && credits!.gte(0) && debits!.gte(0) ? "PASS" : "FAIL";
    return {month,opening:opening?.toFixed(2) ?? null,credits:credits?.toFixed(2) ?? null,
      debits:debits?.toFixed(2) ?? null,closing:closing?.toFixed(2) ?? null,net:net?.toFixed(2) ?? null,status};
  });
  let historyValid = history.length === 12 && history.every(r => r.status === "PASS");
  for(let i = 1;i < history.length;i++) {
    if (history[i].opening !== null && history[i-1].closing !== null && history[i].opening !== history[i-1].closing) {
      historyValid = false;
      issues.push("Bank balance continuity failed at " + history[i].month + ".");
    }
  }
  const openingHistory = get("cash",priorPeriod), closingCash = current("cash");
  const financialCashMatches = openingHistory !== null && closingCash !== null && history.length === 12 &&
    openingHistory.toFixed(2) === history[0].opening && closingCash.toFixed(2) === history[11].closing;
  if(!asOf) issues.push("Confirm the financial as-of date and forecast assumptions.");
  if(asOf && !historyValid) issues.push("Twelve complete and continuous bank months are required.");
  if(asOf && !financialCashMatches) issues.push("Bank opening and closing cash must match the financial statements.");
  if(!input.assumptions?.cashBasisVerified) issues.push("Review transfer/funding exclusions and embedded existing debt service.");
  const forecastReady = historyValid && financialCashMatches && Boolean(input.assumptions?.cashBasisVerified);
  let cash = closingCash;
  const forecast = Array.from({length:6},(_,i) => {
    const net = forecastReady ? new D(history[i].net!) : null;
    cash = net !== null && cash !== null ? cash.add(net) : null;
    return {day:(i+1)*30,sourceMonth:asOf ? monthAt(asOf,i - 12) : null,
      net:net?.toFixed(2) ?? null,closing:cash?.toFixed(2) ?? null};
  });
  const reserve = input.assumptions ? new D(input.assumptions.minimumReserve) : null;
  const headroom = get("cc_headroom","CURRENT"), limit = get("cc_limit","CURRENT"),
    outstanding = get("cc_outstanding","CURRENT") ?? current("cc_outstanding");
  const available = headroom !== null && limit !== null && outstanding !== null && headroom.gte(0) &&
    limit.gte(0) && outstanding.gte(0) && limit.gte(outstanding) && limit.sub(outstanding).eq(headroom) && Boolean(input.assumptions?.headroomVerified);
  if(!available) issues.push("Confirm accessible undrawn headroom against the sanctioned limit and outstanding balance.");
  const balances = forecastReady ? forecast.map(r => new D(r.closing!)) : [];
  const minimum = balances.length ? D.min(...balances) : null;
  const gap = minimum !== null && reserve !== null && available ? D.max(0,reserve.sub(minimum).sub(headroom!)) : null;
  const roundedGap = gap?.div(100000).ceil().mul(100000) ?? null;
  const requested = get("requested_amount","CURRENT");
  const recovered = forecastReady && reserve !== null && balances[5].gte(reserve);
  if(forecastReady && reserve !== null && !recovered) issues.push("Forecast ends below the minimum reserve.");
  if(!input.assumptions?.inventoryPurposeVerified) issues.push("Confirm the inventory funding purpose.");
  if(requested === null || requested.lte(0)) issues.push("Confirm a positive requested amount.");
  if(roundedGap !== null && requested !== null && requested.lt(roundedGap)) issues.push("Requested amount is below the rounded incremental funding gap.");
  const ready = roundedGap !== null && recovered && Object.values(ratios).every(v => v !== null) &&
    !tieOuts.some(t => t.status === "FAIL") && Boolean(input.assumptions?.inventoryPurposeVerified) &&
    requested !== null && requested.gt(0) && requested.gte(roundedGap);
  const recommendation = {
    decision: ready ? roundedGap!.eq(0) ? "NO_INCREMENTAL_FINANCE" : "INDICATIVE_INVENTORY_FINANCE" : "HOLD",
    amount: ready ? roundedGap!.toFixed(2) : null,
    requested: requested?.toFixed(2) ?? null, rawGap:gap?.toFixed(2) ?? null,
    roundedGap:roundedGap?.toFixed(2) ?? null, minimumCash:minimum?.toFixed(2) ?? null,
    peakDeficit:minimum !== null ? D.max(0,minimum.neg()).toFixed(2) : null,
    reserve:reserve?.toFixed(2) ?? null, headroom:available ? headroom!.toFixed(2) : null,
  };
  return {schemaVersion:1,calculationVersion,asOf,priorPeriod,currentPeriod,spread,ratios,tieOuts,history,forecast,
    recommendation,issues:[...new Set(issues)]};
}
export type FinancialResult = ReturnType<typeof calculateFinancials>;
