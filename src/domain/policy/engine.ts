import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { FinancialInput,FinancialResult } from "../financials/engine";

export const policyFields=["vintage_years","revenue_fy26_inr","requested_amount_inr","debt_equity","category"] as const;
const ruleBase={id:z.enum(["R1","R2","R3","R4","R5"]),field:z.enum(policyFields)};
const rule=z.union([
  z.object({...ruleBase,op:z.enum(["gte","lte"]),value:z.number().finite()}).strict(),
  z.object({...ruleBase,op:z.literal("eq"),value:z.string()}).strict(),
  z.object({...ruleBase,op:z.literal("between"),value:z.tuple([z.number().finite(),z.number().finite()])}).strict(),
]);
export const policySchema=z.object({
  lender:z.string().min(1),product:z.string().min(1),version:z.number().int().positive(),currency:z.literal("INR"),
  terms:z.object({annual_rate_pct:z.number().nonnegative(),tenor_days:z.number().int().positive(),indicative_only:z.literal(true)}).strict(),
  rules:z.array(rule).length(5),
}).strict().refine(p=>new Set(p.rules.map(r=>r.id)).size===5&&new Set(p.rules.map(r=>r.field)).size===5,"Five distinct hard rules are required");
export type Policy=z.infer<typeof policySchema>;
export type PolicyInputs=Record<typeof policyFields[number],{value:string|null;sources:FinancialInput["facts"]}>;

export function policyInputs(input:FinancialInput,metrics:Omit<FinancialResult,"forecast">):PolicyInputs {
  const fact=(key:string,period:string,unit:string)=>{
    const source=input.facts.find(f=>f.key===key&&f.period===period&&f.unit===unit&&f.value!==null);
    return {value:source?.value??null,sources:source?[source]:[]};
  };
  const debtSources=["cc_outstanding","long_term_debt","equity"].map(key=>input.facts.find(f=>f.key===key&&f.period===metrics.currentPeriod&&f.unit==="INR"&&f.value!==null));
  const D=Prisma.Decimal.clone({precision:40});
  let debtRatio:string|null=null;
  if(metrics.ratios.debt_equity!==null&&debtSources.every(f=>f&&/^-?\d+(\.\d{1,2})?$/.test(f.value!))) {
    const [cc,longTerm,equity]=debtSources.map(f=>new D(f!.value!));
    if(equity.gt(0)) debtRatio=cc.add(longTerm).div(equity).toFixed(30);
  }
  return {
    vintage_years:fact("vintage_years","CURRENT","YEARS"),
    revenue_fy26_inr:fact("revenue","FY26","INR"),
    requested_amount_inr:fact("requested_amount","CURRENT","INR"),
    category:fact("category","CURRENT","TEXT"),
    debt_equity:{value:debtRatio,sources:debtSources.filter(f=>f!==undefined)},
  };
}

export function evaluatePolicy(raw:Policy,inputs:PolicyInputs) {
  const policy=policySchema.parse(raw);
  const results=policy.rules.map(rule=>{
    const observed=inputs[rule.field];
    let result:"PASS"|"FAIL"|"UNKNOWN"="UNKNOWN";
    if(observed?.value!==null&&observed?.value!==undefined&&observed.sources.length) {
      if(rule.op==="eq") result=observed.value===rule.value?"PASS":"FAIL";
      else if(/^-?\d+(\.\d+)?$/.test(observed.value)) {
        const value=new Prisma.Decimal(observed.value);
        const pass=rule.op==="gte"?value.gte(String(rule.value)):
          rule.op==="lte"?value.lte(String(rule.value)):Array.isArray(rule.value)&&value.gte(String(rule.value[0]))&&value.lte(String(rule.value[1]));
        result=pass?"PASS":"FAIL";
      }
    }
    return {id:rule.id,field:rule.field,op:rule.op,threshold:rule.value,observed:observed?.value??null,result,
      sources:observed?.sources??[],reason:result==="UNKNOWN"?"Reviewed input is missing or invalid.":result==="PASS"?"Reviewed input meets this hard rule.":"Reviewed input fails this hard rule."};
  });
  return {schemaVersion:1,policyVersion:policy.version,lender:policy.lender,product:policy.product,
    decision:results.some(r=>r.result==="FAIL")?"FAIL" as const:results.every(r=>r.result==="PASS")?"PASS" as const:"UNKNOWN" as const,results};
}
