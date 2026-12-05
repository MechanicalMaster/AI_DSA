import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { policySchema,evaluatePolicy,policyInputs,PolicyInputs } from "../src/domain/policy/engine";
import { calculateFinancials,FinancialInput } from "../src/domain/financials/engine";
const policy=policySchema.parse(JSON.parse(readFileSync("fixtures/shree-electricals/lender-policy.json","utf8")));
const source={key:"source",period:"CURRENT",value:"8",unit:"YEARS",factId:"fact",evidenceId:"evidence",documentId:"document",page:1,sourceHash:"hash",sourceMode:"replay" as const,documentVersion:1};
function inputs():PolicyInputs {
  return Object.fromEntries(Object.entries({vintage_years:"8",revenue_fy26_inr:"62000000",requested_amount_inr:"3000000",debt_equity:"1.043956043956",category:"Electrical goods dealer"})
    .map(([key,value])=>[key,{value,sources:[source]}])) as PolicyInputs;
}
test("A13 baseline passes all five seeded rules, low turnover fails and absent vintage stays unknown",()=>{
  assert.equal(evaluatePolicy(policy,inputs()).decision,"PASS");
  assert.ok(evaluatePolicy(policy,inputs()).results.every(r=>r.result==="PASS"));
  const low=inputs();low.revenue_fy26_inr.value="10000000";
  assert.equal(evaluatePolicy(policy,low).results.find(r=>r.id==="R2")!.result,"FAIL");
  assert.equal(evaluatePolicy(policy,low).decision,"FAIL");
  const missing=inputs();missing.vintage_years.value=null;missing.vintage_years.sources=[];
  assert.equal(evaluatePolicy(policy,missing).results.find(r=>r.id==="R1")!.result,"UNKNOWN");
  assert.equal(evaluatePolicy(policy,missing).decision,"UNKNOWN");
});
test("amount and leverage boundaries are inclusive, and missing evidence cannot pass",()=>{
  for(const amount of ["2500000","10000000"]) {
    const values=inputs();values.requested_amount_inr.value=amount;assert.equal(evaluatePolicy(policy,values).decision,"PASS");
  }
  const values=inputs();values.requested_amount_inr.value="12000000";assert.equal(evaluatePolicy(policy,values).decision,"FAIL");
  values.requested_amount_inr.value="3000000";values.debt_equity.value="2.000000001";
  assert.equal(evaluatePolicy(policy,values).decision,"FAIL");
  values.debt_equity.value="2";assert.equal(evaluatePolicy(policy,values).decision,"PASS");
  values.category.sources=[];assert.equal(evaluatePolicy(policy,values).decision,"UNKNOWN");
});
test("policy compares leverage from source decimals without rounding a hard failure into a pass",()=>{
  const financial:FinancialInput={assumptions:null,facts:[
    {...source,key:"cc_outstanding",period:"FY26",unit:"INR",value:"20000000.01"},
    {...source,key:"long_term_debt",period:"FY26",unit:"INR",value:"0.00"},
    {...source,key:"equity",period:"FY26",unit:"INR",value:"10000000.00"},
  ]};
  const calculated=calculateFinancials(financial);
  assert.equal(calculated.ratios.debt_equity,"2.00000000");
  assert.equal(evaluatePolicy(policy,policyInputs(financial,calculated)).results.find(r=>r.id==="R4")!.result,"FAIL");
});
