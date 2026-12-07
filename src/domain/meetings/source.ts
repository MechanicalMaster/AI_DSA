import { Prisma } from "../../generated/prisma/client";
import type { Field } from "../onboarding/definitions";
export function meetingSourceSupports(field:Field,value:string,quote:string){
 if(['requested_amount','cc_limit','cc_outstanding','vintage_years'].includes(field)){
  const tokens=quote.match(/-?\d[\d,]*(?:\.\d+)?/g)??[];
  return tokens.some(token=>{try{return new Prisma.Decimal(token.replaceAll(',','')).eq(value);}catch{return false;}});
 }
 const escaped=value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 return new RegExp('(^|[^\\p{L}\\p{N}])'+escaped+'($|[^\\p{L}\\p{N}])','iu').test(quote);
}
