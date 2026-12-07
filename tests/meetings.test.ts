import test from "node:test";import assert from "node:assert/strict";
import { suggestedQuestions } from "../src/domain/meetings/questions";
import { indiaLocal,indiaToIso } from "../src/domain/meetings/time";
import { meetingSourceSupports } from "../src/domain/meetings/source";
test("meeting schedule timezone conversion is deterministic and rejects impossible dates",()=>{
 assert.equal(indiaToIso('2026-12-08T10:30'),'2026-12-08T05:00:00.000Z');assert.equal(indiaLocal('2026-12-08T05:00:00.000Z'),'2026-12-08T10:30');assert.throws(()=>indiaToIso('2026-02-31T10:30'));
});
test("contextual meeting questions prioritize identity and source issues and never decide credit",()=>{
 const q=suggestedQuestions({missing:['gstin','category'],blocked:3,identityIssue:true,finding:true,asked:[]});assert.equal(q[0].id,'identity');assert(q.some(q=>q.id==='gst-reconciliation'));assert(q.every(q=>q.hindi.length>5));
 assert(!suggestedQuestions({missing:['gstin'],blocked:0,identityIssue:false,finding:false,asked:['field/gstin','repayment']}).length);
});
test("meeting fact support binds exact source tokens without arithmetic or substring matches",()=>{
 assert(meetingSourceSupports('cc_limit','5000000.00','Sanctioned CC limit INR 50,00,000.00.'));
 assert(!meetingSourceSupports('cc_limit','500000.00','Limit 1500000.00'));
 assert(!meetingSourceSupports('vintage_years','8','Operating for 80 years'));
 assert(!meetingSourceSupports('cc_limit','500000.00','Five lakh rupees'));
 assert(meetingSourceSupports('constitution','Proprietorship','The merchant confirmed proprietorship.'));
 assert(!meetingSourceSupports('category','Retail','Retailing equipment'));
});

import { boundedJson } from "../src/server/bounded-json";
test("meeting command bodies are bounded even without a Content-Length header",async()=>{
 const body=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode('{"note":"'+ 'x'.repeat(100)+'"}'));controller.close();}});
 const request=new Request('http://localhost/meeting',{method:'POST',body,duplex:'half'} as RequestInit&{duplex:'half'});
 await assert.rejects(boundedJson(request,32),e=>(e as {status?:number}).status===413);
 await assert.rejects(boundedJson(new Request('http://localhost/meeting',{method:'POST',body:'private-not-json'})),e=>(e as {status?:number}).status===400);
});
