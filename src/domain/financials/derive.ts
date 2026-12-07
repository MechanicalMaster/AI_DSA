import { Prisma } from "../../generated/prisma/client";
import type { Extraction } from "../extraction/schema";
type Field=Extraction["fields"][number];
const D=Prisma.Decimal.clone({precision:40});
const amount=(f:Field)=>f.value===null||!["INR","INR_LAKH"].includes(f.unit)?null:new D(f.value).mul(f.unit==="INR_LAKH"?100000:1);
const rules:[Field["key"],[Field["key"],number][],RegExp][]=[
 ["cogs",[["opening_inventory",1],["purchases",1],["direct_costs",1],["inventory",-1]],/\bCOGS\b|cost of (goods|sales)/i],
 ["gross_profit",[["revenue",1],["cogs",-1]],/gross\s+profit/i],
 ["ebitda",[["revenue",1],["cogs",-1],["opex",-1]],/\bEBITDA\b|before interest.*depreciation/i],
 ["ebit",[["ebitda",1],["depreciation",-1]],/\bEBIT\b|operating profit/i],
 ["pbt",[["ebit",1],["interest",-1]],/\bPBT\b|profit before tax/i],
 ["pat",[["pbt",1],["tax",-1]],/\bPAT\b|profit after tax|net profit/i],
 ["current_assets",[["cash",1],["receivables",1],["inventory",1],["other_current_assets",1]],/current assets/i],
 ["total_assets",[["current_assets",1],["fixed_assets",1]],/total assets|assets total/i],
 ["current_liabilities",[["trade_payables",1],["cc_outstanding",1],["other_current_liabilities",1]],/current liabilities/i],
 ["total_liabilities_equity",[["current_liabilities",1],["long_term_debt",1],["equity",1]],/total liabilities|liabilities.*total|total capital and liabilities/i],
];
export type FinancialDerivation={field:Field;inputs:{key:string;period:string;page:number;quote:string;value:string;unit:string;coefficient:number}[]};
/** Normalize reported account rows; never ask the model to calculate a missing subtotal. */
export function deriveFinancialFields(fields:Field[]):FinancialDerivation[] {
 const derived:FinancialDerivation[]=[];
 for(const period of [...new Set(fields.map(f=>f.period))].filter(p=>/^FY\d{2}$/.test(p))) {
  const available=new Map(fields.filter(f=>f.period===period).map(f=>[f.key,f]));
  for(const [key,terms,label]of rules) {
   const reported=available.get(key);
   if(reported&&!label.test(reported.quote))throw new Error("Financial subtotal source label needs review");
   const components=terms.map(([input,sign])=>({field:available.get(input),sign}));
   if(components.some(c=>!c.field||amount(c.field)===null))continue;
   const value=components.reduce((total,c)=>total.add(amount(c.field!)!.mul(c.sign)),new D(0));
   if(reported) {
    if(amount(reported)!==null&&!amount(reported)!.eq(value))throw new Error("Reported financial subtotal does not reconcile");
    continue;
   }
   const inputs=components.map(c=>c.field!);
   const field:Field={key,period,value:value.toFixed(2),unit:"INR",page:inputs[0].page,quote:inputs[0].quote,confidence:Math.min(...inputs.map(f=>f.confidence))};
   available.set(key,field);
   derived.push({field,inputs:inputs.map((f,i)=>({coefficient:components[i].sign,key:f.key,period:f.period,page:f.page,quote:f.quote,value:amount(f)!.toFixed(2),unit:"INR"}))});
  }
 }
 return derived;
}
