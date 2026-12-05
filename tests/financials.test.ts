import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Prisma } from "../src/generated/prisma/client";
import { calculateFinancials, FinancialInput } from "../src/domain/financials/engine";

const oracle = JSON.parse(readFileSync("fixtures/shree-electricals/expected-results.json","utf8"));
export function fixtureFinancialInput(): FinancialInput {
  const facts: FinancialInput["facts"] = [];
  const add = (key: string,period: string,value: unknown) => facts.push({
    key,period,value:String(value),unit:"INR",factId:key+"/"+period,evidenceId:"test-evidence",
    documentId:"test-document",page:1,sourceHash:"test-hash",sourceMode:"replay",documentVersion:1,
  });
  for(const [period,values] of Object.entries(oracle.financials) as [string,Record<string,number>][])
    for(const [key,value] of Object.entries(values)) add(key,period,value);
  for(const month of oracle.bank_monthly)
    for(const key of ["opening","credits","debits","closing"]) add("bank_"+key,month.month,month[key]);
  add("cc_limit","CURRENT",5000000);
  add("cc_headroom","CURRENT",oracle.forecast_assumptions.verified_undrawn_headroom_inr);
  add("requested_amount","CURRENT",oracle.requested_amount_inr);
  return {facts,assumptions:{asOf:oracle.as_of,minimumReserve:String(oracle.forecast_assumptions.minimum_reserve_inr),
    cashBasisVerified:true,headroomVerified:true,inventoryPurposeVerified:true,reviewNote:"Synthetic bank basis and facility availability reviewed."}};
}
function change(input:FinancialInput,key:string,period:string,value:string) {
  input.facts.find(f=>f.key===key&&f.period===period)!.value=value;
}

test("A10 five ratios, history, six forecast balances and funding match the independent oracle",()=>{
  const result=calculateFinancials(fixtureFinancialInput());
  for(const [key,value] of Object.entries(result.ratios))
    assert.ok(new Prisma.Decimal(value!).sub(String(oracle.ratios[key])).abs().lte("0.000001"),key);
  assert.deepEqual(result.forecast.map(f=>f.closing),oracle.forecast_closing_inr.map((v:number)=>v.toFixed(2)));
  assert.equal(result.recommendation.amount,"3000000.00");
  assert.equal(result.recommendation.peakDeficit,"2900000.00");
  assert.equal(result.recommendation.decision,"INDICATIVE_INVENTORY_FINANCE");
  assert.ok(result.history.every(m=>m.status==="PASS"));
  assert.ok(result.tieOuts.every(t=>t.status==="PASS"));
  assert.deepEqual(result.issues,[]);
});

test("each zero denominator becomes unknown",()=>{
  const variants=[["revenue","FY25","revenue_growth"],["revenue","FY26","ebitda_margin"],
    ["current_liabilities","FY26","current_ratio"],["equity","FY26","debt_equity"],["interest","FY26","interest_coverage"]];
  for(const [key,period,ratio] of variants) {
    const input=fixtureFinancialInput();change(input,key,period,"0");
    assert.equal(calculateFinancials(input).ratios[ratio as keyof ReturnType<typeof calculateFinancials>["ratios"]],null);
  }
});

test("missing history, broken balance continuity and cash mismatch block the forecast",()=>{
  for(const mutate of [
    (i:FinancialInput)=>{i.facts=i.facts.filter(f=>!(f.key==="bank_credits"&&f.period==="2025-06"));},
    (i:FinancialInput)=>change(i,"bank_opening","2025-05","1"),
    (i:FinancialInput)=>change(i,"cash","FY26","1"),
    (i:FinancialInput)=>{i.assumptions!.cashBasisVerified=false;},
  ]) {
    const input=fixtureFinancialInput();mutate(input);
    const result=calculateFinancials(input);
    assert.ok(result.forecast.every(f=>f.closing===null));
    assert.equal(result.recommendation.decision,"HOLD");
  }
});

test("unknown headroom holds the proposal while preserving the unfunded base forecast",()=>{
  const input=fixtureFinancialInput();
  input.facts=input.facts.filter(f=>f.key!=="cc_headroom");
  const result=calculateFinancials(input);
  assert.equal(result.recommendation.rawGap,null);
  assert.equal(result.recommendation.decision,"HOLD");
  assert.deepEqual(result.forecast.map(f=>f.closing),oracle.forecast_closing_inr.map((v:number)=>v.toFixed(2)));
});

test("gap rounds up to the next lakh and requested finance never changes the baseline",()=>{
  const input=fixtureFinancialInput();
  input.assumptions!.minimumReserve="600000.01";
  change(input,"requested_amount","CURRENT","4000000");
  const result=calculateFinancials(input);
  assert.equal(result.recommendation.rawGap,"3000000.01");
  assert.equal(result.recommendation.amount,"3100000.00");
  assert.deepEqual(result.forecast.map(f=>f.closing),oracle.forecast_closing_inr.map((v:number)=>v.toFixed(2)));
  change(input,"requested_amount","CURRENT","2000000");
  assert.equal(calculateFinancials(input).recommendation.decision,"HOLD");
});

test("sufficient existing capacity yields no incremental finance",()=>{
  const input=fixtureFinancialInput();
  change(input,"cc_limit","CURRENT","8500000");
  change(input,"cc_headroom","CURRENT","4000000");
  const result=calculateFinancials(input);
  assert.equal(result.recommendation.rawGap,"0.00");
  assert.equal(result.recommendation.amount,"0.00");
  assert.equal(result.recommendation.decision,"NO_INCREMENTAL_FINANCE");
});

test("insufficient final recovery holds the proposal",()=>{
  const input=fixtureFinancialInput();
  input.assumptions!.minimumReserve="1700000";
  const result=calculateFinancials(input);
  assert.equal(result.recommendation.decision,"HOLD");
  assert.ok(result.issues.some(s=>s.includes("ends below")));
});

test("unconfirmed assumptions, missing or ambiguous inputs remain explicit",()=>{
  const input=fixtureFinancialInput();input.assumptions=null;
  assert.equal(calculateFinancials(input).recommendation.decision,"HOLD");
  assert.ok(calculateFinancials({facts:[],assumptions:null}).forecast.every(f=>f.closing===null));
  assert.throws(()=>calculateFinancials({...input,facts:[...input.facts,input.facts[0]]}),/Ambiguous/);
  const wrongUnit=fixtureFinancialInput();wrongUnit.facts.find(f=>f.key==="revenue"&&f.period==="FY26")!.unit="INR_LAKH";
  assert.equal(calculateFinancials(wrongUnit).ratios.ebitda_margin,null);
});
