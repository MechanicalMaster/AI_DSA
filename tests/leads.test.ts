import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { zipSync } from "fflate";
import { readLeadWorkbook,unzipWorkbook,normalizeLead } from "../src/domain/leads/xlsx";
const fixture="fixtures/shree-electricals/leads.xlsx";
async function variant(change:(parts:Record<string,Uint8Array>)=>void) {
 const parts:Record<string,Uint8Array>={...await unzipWorkbook(await readFile(fixture))};change(parts);return Buffer.from(zipSync(parts));
}
test("A01 reads the original namespace-prefixed XLSX with five rows and preserves blank contacts",async()=>{
 const rows=await readLeadWorkbook(await readFile(fixture));assert.equal(rows.length,5);assert.equal(rows[0].data!.lead_ref,"DEMO-001");
 assert(rows.every(r=>r.errors.length===0&&r.data?.phone===null&&r.data?.email===null));assert.equal(rows[0].raw[3],null);
});
test("exact headers, invalid names/contacts, typed cells, formulas and hostile archives fail closed",async()=>{
 const invalidName=await variant(parts=>{parts["xl/worksheets/sheet1.xml"]=Buffer.from(Buffer.from(parts["xl/worksheets/sheet1.xml"]).toString().replace(/<x:c r="B2"[\s\S]*?<\/x:c>/,'<x:c r="B2" t="str"/>'));});
 assert((await readLeadWorkbook(invalidName))[0].errors.some(e=>e.includes("business_name")));
 const formula=await variant(parts=>{parts["xl/worksheets/sheet1.xml"]=Buffer.from(Buffer.from(parts["xl/worksheets/sheet1.xml"]).toString().replace(/<x:c r="D2"[^>]*\/>/,'<x:c r="D2"><x:f>1+1</x:f><x:v>2</x:v></x:c>'));});
 assert((await readLeadWorkbook(formula))[0].errors.some(e=>e.includes("Formula")));
 const numeric=await variant(parts=>{parts["xl/worksheets/sheet1.xml"]=Buffer.from(Buffer.from(parts["xl/worksheets/sheet1.xml"]).toString().replace(/<x:c r="D2"[^>]*\/>/,'<x:c r="D2"><x:v>12025550100</x:v></x:c>'));});
 assert.deepEqual((await readLeadWorkbook(numeric))[0].raw[3],{type:"number",value:"12025550100"});
 await assert.rejects(()=>readLeadWorkbook(Buffer.from("not a workbook")));
 const badHeader=await variant(parts=>{parts["xl/worksheets/sheet1.xml"]=Buffer.from(Buffer.from(parts["xl/worksheets/sheet1.xml"]).toString().replace("business_name","company"));});await assert.rejects(()=>readLeadWorkbook(badHeader),/Header/);
 const entity=await variant(parts=>{parts["xl/workbook.xml"]=Buffer.from('<!DOCTYPE workbook [<!ENTITY bad "x">]>'+Buffer.from(parts["xl/workbook.xml"]).toString());});await assert.rejects(()=>readLeadWorkbook(entity),/entity/);
 const oversized=await variant(parts=>{parts["xl/huge.xml"]=new Uint8Array(4*1024*1024+1);});await assert.rejects(()=>readLeadWorkbook(oversized),/oversized/);
});
test("business and E.164 normalization retain literal contacts; missing phone is not invented",()=>{
 const row=normalizeLead(["REF","  TEST  Dealer ",null,"+1 (202) 555-0100","DEMO@example.test",null,null],2);
 assert.equal(row.data!.business_normalized,"test dealer");assert.equal(row.data!.phone,"+12025550100");assert.equal(row.data!.email,"demo@example.test");
 assert(normalizeLead(["REF","Name",null,"9000000000","bad",null,null],2).errors.length===2);
 assert.equal(normalizeLead(["REF","Name",null,null,null,null,null],2).data!.phone,null);
});
