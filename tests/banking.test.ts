import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixtureOutput } from "./helpers/pdf-output";
import { pdfPages } from "../src/adapters/pdf-pages";
import { aggregateBankStatement,bankDateToIso,BankStatement } from "../src/domain/banking/aggregate";
import { validateExtraction } from "../src/domain/extraction/schema";

test("72 actual PDF transactions aggregate with exact paise into the unchanged underwriting months",async()=>{
 const file="fixtures/shree-electricals/bank-statement.pdf",pages=await pdfPages(await readFile(file)),raw=await fixtureOutput(file);
 const result=validateExtraction(raw,pages,"Shree Electricals");
 assert.equal(result.fields.length,0);assert.equal(result.bankStatement!.transactions.length,72);
 const bank=aggregateBankStatement(result.bankStatement,pages),oracle=JSON.parse(await readFile("fixtures/shree-electricals/expected-results.json","utf8"));
 assert.equal(bank.months.length,12);
 for(const [i,month] of bank.months.entries())for(const key of ["opening","credits","debits","closing"] as const)assert.equal(month[key],oracle.bank_monthly[i][key].toFixed(2));
 assert(bank.months.every(m=>m.complete&&m.transactionCount===6));
 assert.throws(()=>aggregateBankStatement({...result.bankStatement!,transactions:result.bankStatement!.transactions.filter(t=>t.page<4)},pages.slice(0,3)),/pages are incomplete/);
 const missing=structuredClone(result.bankStatement!);missing.transactions.splice(3,1);assert.throws(()=>aggregateBankStatement(missing,pages),/coverage/);
 const duplicate=structuredClone(result.bankStatement!);duplicate.transactions[1]={...duplicate.transactions[0],sequence:2};assert.throws(()=>aggregateBankStatement(duplicate,pages),/order|balance/);
 const corrupted=structuredClone(result.bankStatement!);corrupted.transactions[0].credit="999999.00";assert.throws(()=>aggregateBankStatement(corrupted,pages),/amount|balance/);
 assert.throws(()=>validateExtraction({...raw,fields:[{key:"bank_credits",period:"2025-04",value:"4800000",unit:"INR",page:1,quote:result.bankStatement!.transactions[0].quote,confidence:1}]},pages,"Shree Electricals"),/server-side/);
 assert.throws(()=>validateExtraction({...raw,bankStatement:null},pages,"Shree Electricals"));
});

test("two-month PDF shows two months without inventing the other ten",async()=>{
 const file="fixtures/shree-electricals/bank-demo-two-months.pdf",raw=await fixtureOutput(file),pages=await pdfPages(await readFile(file));
 const result=aggregateBankStatement(raw.bankStatement,pages);
 assert.equal(result.statement.transactions.length,12);assert.equal(result.months.length,2);assert.equal(result.months[1].closing,"2500000.00");
});

function minimal(start="2025-04-01",end="2025-04-30") {
 const rows=["03/04/25 Customer SAME 03/04/25 - 100.10 -899.90","05/04/25 Supplier SAME 05/04/25 20.05 - -919.95"];
 const header=`Account No.: XXXX01 Currency: INR Statement From ${start} To ${end} Opening balance -1000.00`;
 const tx=rows.map((quote,i)=>({sequence:i+1,date:i?"2025-04-05":"2025-04-03",valueDate:i?"2025-04-05":"2025-04-03",description:i?"Supplier":"Customer",reference:"SAME",debit:i?"20.05":"0.00",credit:i?"0.00":"100.10",balance:i?"-919.95":"-899.90",page:1,quote,confidence:1}));
 return {statement:{account:"XXXX01",startDate:start,endDate:end,periodPage:1,periodQuote:header,openingBalance:"-1000.00",openingPage:1,openingQuote:header,transactions:tx} satisfies BankStatement,pages:[header+"\n"+rows.join("\n")]};
}
test("OD signs and repeat references are preserved; partial months and zero activity are explicit",()=>{
 const od=minimal();const month=aggregateBankStatement(od.statement,od.pages).months[0];
 assert.equal(month.credits,"100.10");assert.equal(month.debits,"20.05");assert.equal(month.closing,"-919.95");assert.equal(month.transactionCount,2);
 const partial=minimal("2025-04-03","2025-04-15");assert.equal(aggregateBankStatement(partial.statement,partial.pages).months[0].complete,false);
 const gap=minimal("2025-04-01","2025-05-31");const quiet=aggregateBankStatement(gap.statement,gap.pages).months[1];assert.equal(quiet.transactionCount,0);assert.equal(quiet.credits,"0.00");assert.equal(quiet.closing,"-919.95");
 const noZero=minimal();noZero.statement.transactions[0].balance="0.00";assert.throws(()=>aggregateBankStatement(noZero.statement,noZero.pages),/amount/);
 const wrong=structuredClone(od.statement);wrong.transactions[1].balance="-999.00";assert.throws(()=>aggregateBankStatement(wrong,od.pages));
 assert.throws(()=>aggregateBankStatement(od.statement,[od.pages[0]+"\nAccount No.: DIFFERENT"]),/Multiple bank accounts/);
});

test("live bank batches preserve original pages, bound concurrency and merge before validation",async()=>{
 const {extractionAdapter}=await import("../src/adapters/extraction");
 const pdf=await readFile("fixtures/shree-electricals/bank-statement.pdf"),pages=await pdfPages(pdf),raw=await fixtureOutput("fixtures/shree-electricals/bank-statement.pdf");
 const env={MODE:process.env.MODE,LLM_API_KEY:process.env.LLM_API_KEY,LLM_MODEL:process.env.LLM_MODEL},fetch=globalThis.fetch;
 process.env.MODE="live";process.env.LLM_API_KEY="test-key";process.env.LLM_MODEL="test-model";
 let calls=0,active=0,maxActive=0;
 try {
  globalThis.fetch=async(_url,options)=>{
   const body=JSON.parse(String(options?.body));
   const entries=JSON.parse(body.input[0].content.find((c:{type:string})=>c.type==="input_text").text) as {page:number;text:string;contextOnly?:boolean}[];
   assert(!body.input[0].content.some((c:{type:string})=>c.type==="input_file"));
   const current=entries.find(e=>!e.contextOnly)!;
   if(current.page>1){assert.equal(entries[0].page,1);assert(!/^\d{2}\/\d{2}\/\d{2}\s/m.test(entries[0].text));}
   active++;calls++;maxActive=Math.max(maxActive,active);await new Promise(r=>setTimeout(r,5));active--;
   const output={...raw,bankStatement:{...raw.bankStatement!,transactions:raw.bankStatement!.transactions.filter(t=>t.page===current.page).map((t,i)=>({...t,sequence:i+1}))}};
   return Response.json({id:"batch-"+current.page,status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify(output)}]}]});
  };
  const output=await extractionAdapter({pdf,pages,hash:"test",retry:false});
  const result=validateExtraction(output.raw,pages,"Shree Electricals");
  assert.equal(result.bankStatement!.transactions.length,72);assert.equal(calls,4);assert.equal(maxActive,2);assert.equal(output.providerId,"batch-1,batch-2,batch-3,batch-4");
 }finally{
  globalThis.fetch=fetch;for(const [key,value]of Object.entries(env))if(value===undefined)delete process.env[key];else process.env[key]=value;
 }
});

test("Indian source dates are converted by code, including leap days and value-date boundaries",()=>{
 assert.equal(bankDateToIso("29/02/2024"),"2024-02-29");assert.throws(()=>bankDateToIso("29/02/2025"));
 const input=minimal();input.statement.startDate="01/04/2025";input.statement.endDate="30/04/2025";
 input.statement.transactions[0].date="03/04/25";input.statement.transactions[0].valueDate="31/03/25";
 input.pages[0]=input.pages[0].replace("03/04/25 - 100.10","31/03/25 - 100.10");
 input.statement.transactions[0].quote=input.statement.transactions[0].quote.replace("SAME 03/04/25","SAME 31/03/25");
 const result=aggregateBankStatement(input.statement,input.pages);
 assert.equal(result.statement.startDate,"2025-04-01");assert.equal(result.statement.transactions[0].date,"2025-04-03");assert.equal(result.statement.transactions[0].valueDate,"2025-03-31");
 input.statement.startDate="0104-02-25";assert.throws(()=>aggregateBankStatement(input.statement,input.pages));
});
