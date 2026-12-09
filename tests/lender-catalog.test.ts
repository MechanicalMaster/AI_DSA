import test from "node:test";
import assert from "node:assert/strict";
import { matchRule } from "../src/domain/lender-catalog/matches";
import { rule } from "../src/domain/lender-catalog/rules";

test("preliminary lender rules use reviewed values and exact decimal thresholds",()=>{
  const base = {id:"B7",field:"debt_equity",type:"deviable",evidence:"reviewed",reason:"Synthetic leverage threshold"};
  const old = rule.parse({...base,op:"lte",values:["1.0"]});
  const revised = rule.parse({...base,op:"lte",values:["1.1"]});
  assert.equal(matchRule(old,null),"UNKNOWN");
  assert.equal(matchRule(old,"1.043956"),"DEVIATION");
  assert.equal(matchRule(revised,"1.043956"),"PASS");
  const bureau = rule.parse({...base,field:"bureau_score",type:"mandatory",op:"gte",values:["700"]});
  assert.equal(matchRule(bureau,null),"UNKNOWN");
  assert.equal(matchRule(bureau,"650"),"FAIL");
  assert.equal(matchRule(bureau,"720"),"PASS");
  const boundary = rule.parse({...base,field:"requested_amount_inr",type:"mandatory",op:"lte",values:["9999999999999999.01"]});
  assert.equal(matchRule(boundary,"9999999999999999.02"),"FAIL");
});

import { rankLenders, type RankCandidate } from "../src/domain/lender-catalog/ranking";

test("lender ranking matches the common-scenario cost and score oracle",()=>{
  const a:RankCandidate = {id:"A",eligible:true,terms:{annualRate:"14",processingFee:"1",fixedFee:"0",tenorDays:180,tatDays:5,collateral:"inventory",purpose:"inventory",repayment:"bullet"}};
  const b:RankCandidate = {id:"B",eligible:true,terms:{...a.terms,annualRate:"16",processingFee:"0.5",tatDays:3,collateral:"none"}};
  const result = rankLenders([a,b],"3000000.00",180,"inventory");
  assert.deepEqual(result.ranked.map(({id,cost,score})=>[id,cost,score]),[
    ["B","251712.33","97.97"],["A","237123.29","91.50"],
  ]);
  assert.equal(rankLenders([a,b],"3000000",181,"inventory").ranked.length,0);
  assert.equal(rankLenders([a,{...b,eligible:false}],"3000000",180,"inventory").ranked.length,1);
  assert.equal(rankLenders([a],"3000000",180,null).ranked.length,0);
  const zero = {...a,terms:{...a.terms,annualRate:"0",processingFee:"0"}};
  assert.equal(rankLenders([zero,b],"3000000",180,"inventory").ranked.find(row=>row.id==="A")?.cost,"0.00");
});
