import { gstinSchema } from "../applications/gst-identity";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
export const fields=["constitution","vintage_years","category","funding_purpose","requested_amount","cc_limit","cc_outstanding","gstin"] as const;
export type Field=typeof fields[number];
export const definitions:Record<Field,{label:string;question:string;component:"text"|"choice"|"amount";unit:string;options?:string[]}>= {
 gstin:{label:"Business GSTIN",question:"What is your business GSTIN? Enter it from your registration record, independently of the uploaded GST report.",component:"text",unit:"TEXT"},
 constitution:{label:"Business constitution",question:"What is your business constitution?",component:"choice",unit:"TEXT",options:["Proprietorship","Partnership","Private limited company","Other"]},
 vintage_years:{label:"Years active",question:"How many complete years has the business been active?",component:"text",unit:"YEARS"},
 category:{label:"Business category",question:"What does your business sell or do?",component:"text",unit:"TEXT"},
 funding_purpose:{label:"Funding purpose",question:"What will the funding be used for?",component:"choice",unit:"TEXT",options:["Inventory","Working capital","Equipment","Other"]},
 requested_amount:{label:"Requested amount (INR)",question:"How much funding are you requesting in INR?",component:"amount",unit:"INR"},
 cc_limit:{label:"Existing sanctioned CC limit (INR)",question:"What is your sanctioned cash-credit limit in INR? Enter zero if none.",component:"amount",unit:"INR"},
 cc_outstanding:{label:"Existing CC utilization (INR)",question:"How much of that cash-credit limit is currently outstanding in INR? Enter zero if none.",component:"amount",unit:"INR"},
};
export function normalizeAnswer(field:Field,raw:string) {
 if(field==="gstin")return gstinSchema.parse(raw);
 const value=z.string().trim().min(1).max(160).parse(raw),definition=definitions[field];
 if(definition.component==="amount") {
  if(!/^\d{1,16}(\.\d{1,2})?$/.test(value))throw new Error("Use a nonnegative INR amount with at most two decimal places.");
  const decimal=new Prisma.Decimal(value);if(field==="requested_amount"&&!decimal.gt(0))throw new Error("Requested amount must be positive.");return decimal.toFixed(2);
 }
 if(field==="vintage_years") {if(!/^\d{1,3}$/.test(value)||Number(value)>100)throw new Error("Enter complete years from zero to one hundred.");return String(Number(value));}
 if(definition.options&&!definition.options.includes(value))throw new Error("Choose a listed option.");
 return value;
}
export type Candidate={id:string;field:Field;value:string;documentId:string;page:number;quote:string;sourceHash:string};
export function nextField(confirmed:Partial<Record<Field,string>>,candidates:Candidate[]) {
 const field=fields.find(f=>confirmed[f]===undefined);if(!field)return null;
 const available=candidates.filter(c=>c.field===field);
 return {field,...definitions[field],component:available.length?"confirm" as const:definitions[field].component,candidates:available,conflict:new Set(available.map(c=>c.value)).size>1};
}
