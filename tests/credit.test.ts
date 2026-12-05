import test from "node:test";
import assert from "node:assert/strict";
import { assessVariance,VarianceFact } from "../src/domain/credit/variance";
const facts=(gst:string,revenue="62000000"):VarianceFact[]=>[
  {id:"1",key:"revenue",period:"FY26",value:revenue,documentId:"financial",evidenceId:"e1",page:1,sourceHash:"h1"},
  {id:"2",key:"gst_total",period:"FY26",value:gst,documentId:"gst",evidenceId:"e2",page:1,sourceHash:"h2"},
];
test("A11 raw GST variance and strict absolute threshold",()=>{
  const result=assessVariance(facts("67000000"));
  assert.equal(result.status,"MATERIAL");assert.equal(result.amount,"5000000.00");assert.equal(result.fraction,"0.08064516");
  assert.equal(assessVariance(facts("105","100")).status,"WITHIN_THRESHOLD");
  assert.equal(assessVariance(facts("105.01","100")).status,"MATERIAL");
  assert.equal(assessVariance(facts("94.99","100")).status,"MATERIAL");
});
test("missing, conflicting, misaligned and zero-denominator evidence stays unknown",()=>{
  assert.equal(assessVariance(facts("67000000","0")).status,"UNKNOWN");
  assert.equal(assessVariance(facts("67000000").slice(0,1)).status,"UNKNOWN");
  const mismatch=facts("67000000");mismatch[1].period="FY25";
  assert.equal(assessVariance(mismatch).status,"UNKNOWN");
  const conflict=facts("67000000");conflict.push({...conflict[0],id:"3",value:"1"});
  assert.equal(assessVariance(conflict).status,"UNKNOWN");
});
