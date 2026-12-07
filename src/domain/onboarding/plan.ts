import { gstinSchema } from "../applications/gst-identity";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import { fields, definitions, type Field } from "./definitions";
export { fields, definitions, type Field } from "./definitions";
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
