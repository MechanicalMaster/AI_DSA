import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
const money=z.string().regex(/^-?\d{1,18}(\.\d{1,2})?$/);
const nonnegative=money.refine(v=>new Prisma.Decimal(v).gte(0));
const date=z.string().regex(/^(?:(?:19|20)\d{2}-\d{2}-\d{2}|\d{2}\/\d{2}\/(?:\d{2}|(?:19|20)\d{2}))$/).describe("Copy date exactly as printed: DD/MM/YY or DD/MM/YYYY. ISO YYYY-MM-DD is also accepted. The server converts dates; do not rearrange source digits.");
const coverageDate=z.string().regex(/^(?:(?:19|20)\d{2}-\d{2}-\d{2}|\d{2}\/\d{2}\/(?:19|20)\d{2})$/).describe("Statement coverage date as printed, DD/MM/YYYY with FOUR-DIGIT year, or ISO YYYY-MM-DD. Copy the full year.");
const source={page:z.number().int().min(1).max(100),quote:z.string().min(1).max(3000)};
export const bankStatementSchema=z.object({
  account:z.string().min(1).max(80).describe("Masked account identifier; one account per extraction."),
  startDate:coverageDate,endDate:coverageDate,
  periodPage:source.page,periodQuote:source.quote,
  openingBalance:money,openingPage:source.page,openingQuote:source.quote,
  transactions:z.array(z.object({
    sequence:z.number().int().positive(),date,valueDate:date,
    description:z.string().min(1).max(500),reference:z.string().min(1).max(100),
    debit:nonnegative,credit:nonnegative,balance:money,...source,
    confidence:z.number().min(0).max(1),
  }).strict()).min(1).max(1500),
}).strict();
export type BankStatement=z.infer<typeof bankStatementSchema>;
export type BankMonth={month:string;opening:string;credits:string;debits:string;closing:string;net:string;transactionCount:number;complete:boolean;pages:number[];sequences:number[];confidence:number};
const normalize=(s:string)=>s.replace(/\s+/g," ").trim();
const D=Prisma.Decimal.clone({precision:40});
const sourceDate=(iso:string)=>[iso,iso.slice(8,10)+"/"+iso.slice(5,7)+"/"+iso.slice(2,4),iso.slice(8,10)+"/"+iso.slice(5,7)+"/"+iso.slice(0,4)];
function evidence(pages:string[],page:number,quote:string) {
 const text=pages[page-1];if(!text||!normalize(text).includes(normalize(quote)))throw new Error("Invalid bank source evidence");return normalize(quote);
}
function hasAmount(quote:string,amount:string) {
 const tokens=quote.replace(/,/g,"").match(/(?<![A-Za-z0-9])-?\d+(?:\.\d+)?(?![A-Za-z0-9])/g)??[];
 return tokens.some(v=>new D(v).eq(amount));
}
export function bankDateToIso(value:string,start?:string,end?:string):string {
 if(/^\d{4}-/.test(value))return z.iso.date().parse(value);
 const [day,month,year]=value.split("/");
 const candidates=year.length===4?[year+"-"+month+"-"+day]:["19"+year+"-"+month+"-"+day,"20"+year+"-"+month+"-"+day].filter(v=>start&&end&&v>=start&&v<=end);
 if(candidates.length!==1)throw new Error("Ambiguous bank date needs review");
 return z.iso.date().parse(candidates[0]);
}
export function aggregateBankStatement(raw:unknown,pages:string[]) {
 const parsed=bankStatementSchema.parse(raw),startDate=bankDateToIso(parsed.startDate),endDate=bankDateToIso(parsed.endDate);
 const valueStart=(Number(startDate.slice(0,4))-1)+"-01-01",valueEnd=(Number(endDate.slice(0,4))+1)+"-12-31";
 const statement={...parsed,startDate,endDate,transactions:parsed.transactions.map(t=>({...t,date:bankDateToIso(t.date,startDate,endDate),valueDate:bankDateToIso(t.valueDate,valueStart,valueEnd)}))},tx=statement.transactions;
 if(!pages.some(p=>p.includes(statement.account)))throw new Error("Bank account needs review");
 const accounts=pages.flatMap(p=>[...p.matchAll(/Account No\.:\s*(\S+)/g)].map(m=>m[1]));
 if(accounts.some(account=>account!==statement.account))throw new Error("Multiple bank accounts need separate statements");
 if(!pages.some(p=>/Currency\s*:?\s*INR\b|amounts?\s+in\s+INR\b/i.test(p)))throw new Error("Bank source currency must be INR");
 const counters=pages.flatMap(p=>[...p.matchAll(/\bPage\s+(\d+)\s+of\s+(\d+)\b/gi)]);
 if(counters.length&&(counters.some(m=>Number(m[2])!==pages.length)||new Set(counters.map(m=>Number(m[1]))).size!==pages.length))throw new Error("Bank statement pages are incomplete");
 const period=evidence(pages,statement.periodPage,statement.periodQuote);
 if(statement.startDate>statement.endDate || ![statement.startDate,statement.endDate].every(d=>sourceDate(d).some(s=>period.includes(s))))throw new Error("Bank statement coverage needs review");
 const opening=evidence(pages,statement.openingPage,statement.openingQuote);
 if(!/opening|brought forward/i.test(opening)||!hasAmount(opening,statement.openingBalance))throw new Error("Bank opening balance needs review");
 const datedRows=pages.reduce((n,p)=>n+p.split("\n").filter(line=>/^\s*(?:\d{2}\/\d{2}\/\d{2,4}|\d{4}-\d{2}-\d{2})\s+/.test(line)).length,0);
 if(datedRows!==tx.length)throw new Error("Bank transaction coverage needs review");
 let balance=new D(statement.openingBalance),lastDate=statement.startDate,lastPage=0;
 const cursors=new Map<number,number>();
 for(const [i,row] of tx.entries()) {
  const quote=evidence(pages,row.page,row.quote),page=normalize(pages[row.page-1]);
  const position=page.indexOf(quote,cursors.get(row.page)??0);
  if(row.sequence!==i+1||row.date<lastDate||row.date<statement.startDate||row.date>statement.endDate||row.page<lastPage||position<0)throw new Error("Bank transaction order needs review");
  if(!sourceDate(row.date).some(d=>quote.startsWith(d+" "))||!sourceDate(row.valueDate).some(d=>quote.includes(d))||!quote.includes(normalize(row.description))||!quote.includes(row.reference))throw new Error("Bank transaction identity needs review");
  if(!hasAmount(quote,row.balance)||![row.debit,row.credit].every(v=>hasAmount(quote,v)||new D(v).isZero()))throw new Error("Unsupported bank transaction amount");
  const debit=new D(row.debit),credit=new D(row.credit);
  if(debit.gt(0)===credit.gt(0))throw new Error("Exactly one bank debit or credit required");
  balance=balance.add(credit).sub(debit);
  if(!balance.eq(row.balance))throw new Error("Bank running balance does not reconcile");
  cursors.set(row.page,position+quote.length);lastPage=row.page;lastDate=row.date;
 }
 const months:BankMonth[]=[];
 let month=statement.startDate.slice(0,7),carried=new D(statement.openingBalance);
 while(month<=statement.endDate.slice(0,7)) {
  if(months.length>=120)throw new Error("Bank coverage exceeds supported range");
  const [year,m]=month.split("-").map(Number),end=new Date(Date.UTC(year,m,0)).toISOString().slice(0,10);
  const rows=tx.filter(t=>t.date.startsWith(month));
  const credits=rows.reduce((v,t)=>v.add(t.credit),new D(0)),debits=rows.reduce((v,t)=>v.add(t.debit),new D(0));
  const closing=carried.add(credits).sub(debits);
  months.push({month,opening:carried.toFixed(2),credits:credits.toFixed(2),debits:debits.toFixed(2),closing:closing.toFixed(2),net:credits.sub(debits).toFixed(2),transactionCount:rows.length,
   complete:statement.startDate<=month+"-01"&&statement.endDate>=end,pages:[...new Set(rows.map(t=>t.page))],sequences:rows.map(t=>t.sequence),confidence:rows.length?Math.min(...rows.map(t=>t.confidence)):1});
  carried=closing;month=new Date(Date.UTC(year,m,1)).toISOString().slice(0,7);
 }
 return {schemaVersion:1 as const,method:"bank-monthly-v1" as const,statement,months};
}
export type BankAggregation=ReturnType<typeof aggregateBankStatement>;
