import { Prisma } from "../../generated/prisma/client";
import type { Extraction } from "../extraction/schema";
type Field=Extraction["fields"][number];
const normalize=(s:string)=>s.replace(/\s+/g," ").trim();
const labels:Partial<Record<Field["key"],RegExp>>={
 revenue:/^(?:net )?(?:sales|revenue|turnover)$/i,
 opening_inventory:/^opening (?:stock|inventory)$/i,purchases:/^(?:net )?purchases$/i,
 direct_costs:/^(?:total )?direct (?:charges|costs)$/i,gross_profit:/^gross profit$/i,
 inventory:/^(?:closing )?(?:stock|inventory)$/i,
 cash:/^cash(?: and (?:bank|bank balances))?(?: balances)?$/i,
 receivables:/^(?:trade receivables|sundry debtors|receivables)$/i,
 other_current_assets:/^other current assets$/i,fixed_assets:/^(?:net fixed assets|net fixed asset book value|fixed assets)$/i,
 equity:/^(?:closing )?(?:proprietor'?s? capital|equity|capital account)$/i,
 long_term_debt:/^long[- ]term (?:borrowings|debt)$/i,
 cc_outstanding:/^(?:cash credit|cc) outstanding$/i,trade_payables:/^(?:trade payables|sundry creditors)$/i,
 other_current_liabilities:/^other current liabilities$/i,
 total_assets:/^total assets$/i,total_liabilities_equity:/^total (?:liabilities and equity|capital and liabilities|liabilities equity)$/i,
 current_assets:/^(?:total )?current assets$/i,current_liabilities:/^(?:total )?current liabilities$/i,
 opex:/^(?:total )?(?:operating expenses|opex)$/i,
 interest:/^(?:finance cost - interest|interest|finance costs?)$/i,depreciation:/^(?:depreciation|depreciation charge)$/i,
 tax:/^(?:income tax provision|tax|tax provision)$/i,pat:/^(?:net profit after tax|profit after tax|pat)$/i,
 pbt:/^(?:profit before tax|pbt)$/i,ebitda:/^ebitda$/i,ebit:/^(?:ebit|operating profit)$/i,cogs:/^(?:cogs|cost of goods sold|cost of sales)$/i,
};
export function financialColumnSource(field:Field,pages:string[]) {
 const page=pages[field.page-1];
 if(!/^FY\d{2}$/.test(field.period)||!page||field.value===null||!["INR","INR_LAKH"].includes(field.unit)||!labels[field.key]||!normalize(page).includes(normalize(field.quote)))return null;
 const header=page.split("\n").find(line=>{
  const tokens=line.match(/\bFY\d{2}\b/g)??[];
  return tokens.length>=2&&!/FY\d{2}:|FY\d{2}\s+and\s+FY\d{2}/i.test(line);
 });
 const periods=[...new Set(header?.match(/\bFY\d{2}\b/g)??[])];
 if(periods.length!==2||!periods.includes(field.period))return null;
 const candidates=[...normalize(field.quote).matchAll(/([A-Za-z][A-Za-z &()/'.,:-]*?)\s+(-?\d[\d,]*(?:\.\d+)?)\s+(-?\d[\d,]*(?:\.\d+)?)(?=\s|$)/g)]
  .filter(m=>labels[field.key]!.test(m[1].replace(/^(?:To|By)\s+/i,"").trim()));
 if(candidates.length!==1)return null;
 const row=candidates[0],values=[row[2],row[3]].map(v=>v.replaceAll(",",""));
 // Correct a column association only when the model copied one of the actual printed row values.
 if(!values.some(v=>new Prisma.Decimal(v).eq(field.value!)))return null;
 return {periods,values,quote:row[0]};
}
/** The model identifies a reported line; explicit source columns bind its periods and values. */
export function bindFinancialColumns(fields:Field[],pages:string[]):Field[] {
 return fields.flatMap(field=>{
  const source=financialColumnSource(field,pages);
  if(!source)return [field];
  return source.periods.map((period,index)=>({...field,period,value:source.values[index],quote:source.quote}));
 });
}
