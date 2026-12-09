import { Prisma } from "../../generated/prisma/client";
import type { draftSchema } from "./rules";
import type { z } from "zod";

type Terms = Pick<z.infer<typeof draftSchema>,
  "annualRate" | "processingFee" | "fixedFee" | "tenorDays" | "tatDays" | "collateral" | "purpose" | "repayment">;
export type RankCandidate = { id:string; eligible:boolean; terms:Terms };
const D = Prisma.Decimal.clone({precision:55,rounding:Prisma.Decimal.ROUND_HALF_UP});
const collateral = { none:"1",inventory:"0.7",receivables:"0.7",property:"0.2" };

export function rankLenders(candidates:RankCandidate[], amount:string|null, days:number, purpose:string|null) {
  const principal = amount && /^\d+(\.\d{1,2})?$/.test(amount) ? new D(amount) : null;
  const validScenario = Boolean(principal?.gt(0) && Number.isInteger(days) && days>0 && purpose);
  const results = candidates.map(candidate=>{
    const { terms } = candidate;
    const reason = !candidate.eligible ? "Complete policy and credit review first."
      : !validScenario ? "A reviewed amount and purpose are required."
      : !terms.purpose || !terms.repayment ? "Purpose or repayment terms are missing."
      : terms.purpose!==purpose ? "Product purpose does not match."
      : terms.repayment!=="bullet" || terms.tenorDays<days ? "Repayment or tenor is not comparable."
      : null;
    if (reason || !principal) return {id:candidate.id,reason,cost:null,interest:null,fee:null,fixed:null,tat:terms.tatDays,collateral:terms.collateral};
    const interest = principal.mul(terms.annualRate).mul(days).div(36500);
    const fee = principal.mul(terms.processingFee).div(100);
    const fixed = new D(terms.fixedFee);
    return {id:candidate.id,reason,cost:interest.plus(fee).plus(fixed),interest,fee,fixed,tat:terms.tatDays,collateral:terms.collateral};
  });
  const comparable = results.filter(row=>row.cost!==null);
  const minimum = comparable.length ? D.min(...comparable.map(row=>row.cost!)) : new D(0);
  const fastest = comparable.length ? Math.min(...comparable.map(row=>row.tat)) : 1;
  const ranked = comparable.map(row=>{
    const costWeight = minimum.isZero() ? new D(row.cost!.isZero()?1:0) : minimum.div(row.cost!);
    const score = new D(40).plus(costWeight.mul(35)).plus(new D(collateral[row.collateral]).mul(15)).plus(new D(fastest).div(row.tat).mul(10));
    return {...row,score};
  }).sort((a,b)=>b.score.cmp(a.score)||a.id.localeCompare(b.id));
  return {
    ranked:ranked.map((row,index)=>({id:row.id,rank:index+1,score:row.score.toFixed(2),cost:row.cost!.toFixed(2),interest:row.interest!.toFixed(2),processingFee:row.fee!.toFixed(2),fixedFee:row.fixed!.toFixed(2)})),
    unranked:results.filter(row=>row.reason).map(({id,reason})=>({id,reason})),
  };
}
