import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixtureOutput } from "./helpers/pdf-output";
import { pdfPages } from "../src/adapters/pdf-pages";
import { validateExtraction,normalizedValue } from "../src/domain/extraction/schema";
import { deriveFinancialFields } from "../src/domain/financials/derive";
import { calculateFinancials,FinancialInput } from "../src/domain/financials/engine";

test("ledger-style financial source rows compute missing subtotals and all five ratios exactly",async()=>{
 const file="fixtures/shree-electricals/financials.pdf",raw=await fixtureOutput(file),pages=await pdfPages(await readFile(file));
 validateExtraction(raw,pages,"Shree Electricals");
 assert.equal(pages.length,5);
 assert(!raw.fields.some(f=>["cogs","ebitda","ebit","pbt","current_assets","current_liabilities"].includes(f.key)));
 const computed=deriveFinancialFields(raw.fields);assert.equal(computed.length,12);
 const all=[...raw.fields,...computed.map(d=>d.field)],oracle=JSON.parse(await readFile("fixtures/shree-electricals/expected-results.json","utf8"));
 for(const [year,expected]of Object.entries(oracle.financials) as [string,Record<string,number>][])for(const[key,value]of Object.entries(expected)) {
  const field=all.find(f=>f.key===key&&f.period===year)!;assert(field,key+" missing");assert.equal(Number(normalizedValue(field)),value);
 }
 const facts:FinancialInput["facts"]=all.map((f,i)=>({key:f.key,period:f.period,value:normalizedValue(f),unit:f.unit==="INR_LAKH"?"INR":f.unit,factId:"f"+i,evidenceId:"e"+i,documentId:"document",page:f.page,sourceHash:"source",sourceMode:"replay",documentVersion:1}));
 const result=calculateFinancials({facts,assumptions:null});
 assert.deepEqual(result.ratios,{revenue_growth:"0.14814815",ebitda_margin:"0.07903226",current_ratio:"1.55038760",debt_equity:"1.04395604",interest_coverage:"3.07142857"});
 assert(result.tieOuts.every(t=>t.status==="PASS"));
 const cost=computed.find(d=>d.field.key==="cogs"&&d.field.period==="FY26")!;assert.equal(cost.field.value,"49600000.00");assert.equal(cost.inputs.length,4);assert(cost.inputs.some(i=>i.page===5));
});

test("incomplete costs stay unknown and contradictory or mislabeled reported totals require review",async()=>{
 const raw=await fixtureOutput("fixtures/shree-electricals/financials.pdf");
 const missing=deriveFinancialFields(raw.fields.filter(f=>f.key!=="direct_costs"));assert(!missing.some(d=>["cogs","ebitda","ebit","pbt"].includes(d.field.key)));
 const base={key:"ebitda" as const,period:"FY26",value:"50",unit:"INR_LAKH" as const,page:4,quote:"EBITDA 50",confidence:1};
 assert.throws(()=>deriveFinancialFields([...raw.fields,base]),/does not reconcile/);
 assert.throws(()=>deriveFinancialFields([...raw.fields,{...base,value:"49",quote:"Accumulated depreciation 49"}]),/source label/);
 const unknown=deriveFinancialFields([...raw.fields,{...base,value:null}]);assert(!unknown.some(d=>d.field.key==="ebitda"&&d.field.period==="FY26"));
});

test("matching repeated statement disclosures consolidate only after both source quotes validate",async()=>{
 const file="fixtures/shree-electricals/financials.pdf",raw=await fixtureOutput(file),pages=await pdfPages(await readFile(file));
 const stock=raw.fields.find(f=>f.key==="inventory"&&f.period==="FY25")!;
 const repeat={...stock,page:1,quote:"By Closing stock 70 82",confidence:0.95};
 const result=validateExtraction({...raw,fields:[...raw.fields,repeat]},pages,"Shree Electricals");
 assert.equal(result.fields.length,raw.fields.length);assert.equal(result.fields.find(f=>f.key==="inventory"&&f.period==="FY25")!.confidence,0.95);
 assert.throws(()=>validateExtraction({...raw,fields:[...raw.fields,{...repeat,value:"71",page:2,quote:"Inventory 71 82"}]},pages.map((p,i)=>i===1?p+"\nInventory 71 82":p),"Shree Electricals"),/Conflicting/);
 assert.throws(()=>validateExtraction({...raw,fields:[...raw.fields,{...repeat,quote:"Invented inventory row 70"}]},pages,"Shree Electricals"),/source evidence/);
});


test("explicit financial year columns recover the second value and correct column association without inventing amounts",async()=>{
 const file="fixtures/shree-electricals/financials.pdf",raw=await fixtureOutput(file),pages=await pdfPages(await readFile(file));
 const firstYear={...raw,fields:raw.fields.filter(f=>f.period!=="FY26").map(f=>f.key==="cc_outstanding"&&f.period==="FY25"?{...f,value:"45"}:f)};
 const result=validateExtraction(firstYear,pages,"Shree Electricals");
 assert.equal(result.fields.find(f=>f.key==="revenue"&&f.period==="FY26")?.value,"620");
 assert.equal(result.fields.find(f=>f.key==="cc_outstanding"&&f.period==="FY25")?.value,"40");
 assert.equal(result.fields.find(f=>f.key==="cc_outstanding"&&f.period==="FY26")?.value,"45");
 const fabricated={...firstYear,fields:firstYear.fields.map(f=>f.key==="revenue"?{...f,value:"9999"}:f)};
 assert.throws(()=>validateExtraction(fabricated,pages,"Shree Electricals"),/Unsupported amount/);
});
