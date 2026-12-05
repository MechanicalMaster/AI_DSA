import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";

export type VarianceFact = {id:string;key:string;period:string;value:string|null;documentId:string;evidenceId:string;page:number;sourceHash:string};
export function assessVariance(facts:VarianceFact[]) {
  const years=facts.filter(f=>f.key==="revenue"&&/^FY\d{2}$/.test(f.period)).map(f=>f.period).sort();
  const period=years.at(-1) ?? null;
  const sources=facts.filter(f=>f.period===period&&["revenue","gst_total"].includes(f.key)).sort((a,b)=>a.id.localeCompare(b.id));
  const basisHash=createHash("sha256").update(JSON.stringify(sources)).digest("hex");
  const get=(key:string)=>{
    const values=[...new Set(sources.filter(f=>f.key===key).map(f=>f.value))];
    if(values.length!==1||values[0]===null||! /^-?\d+(\.\d{1,2})?$/.test(values[0])) return null;
    return new Prisma.Decimal(values[0]);
  };
  const revenue=get("revenue"), gst=get("gst_total");
  if(!period||revenue===null||gst===null||revenue.lte(0)||gst.lt(0)) return {
    status:"UNKNOWN" as const,period,basisHash,amount:null,fraction:null,sources,
  };
  const amount=gst.sub(revenue),fraction=amount.div(revenue);
  return {status:fraction.abs().gt("0.05")?"MATERIAL" as const:"WITHIN_THRESHOLD" as const,
    period,basisHash,amount:amount.toFixed(2),fraction:fraction.toFixed(8),sources};
}
export type VarianceResult=ReturnType<typeof assessVariance>;
