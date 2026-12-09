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
