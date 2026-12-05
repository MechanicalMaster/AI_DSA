import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { pdfPages } from "../src/adapters/pdf-pages";
import { extractionAdapter } from "../src/adapters/extraction";
import { validateExtraction, normalizedValue } from "../src/domain/extraction/schema";

const output = {
  docType:"FINANCIALS",entity:"Shree Electricals",period:"FY26",currency:"INR",
  fields:[{key:"revenue",period:"FY26",value:"620",unit:"INR_LAKH",page:1,quote:"Revenue 540 620",confidence:0.98}],
  issues:[],
};
test("actual PDF pages support validated quotes and exact decimal unit normalization", async () => {
  const pages=await pdfPages(await readFile("fixtures/shree-electricals/financials.pdf"));
  assert.equal(pages.length,3);
  const result=validateExtraction(output,pages,"Shree Electricals");
  assert.equal(normalizedValue(result.fields[0]),"62000000.00");
  assert.equal(normalizedValue({...result.fields[0],value:null}),null);
  for (const change of [{page:5},{quote:"Invented source"},{value:"9999"},{unit:"TEXT"},{period:"future"}])
    assert.throws(()=>validateExtraction({...output,fields:[{...output.fields[0],...change}]},pages,"Shree Electricals"));
  assert.throws(()=>validateExtraction({...output,entity:"Other business"},pages,"Shree Electricals"));
  assert.throws(()=>validateExtraction({...output,send_email:"arbitrary@example.invalid"},pages,"Shree Electricals"));
});
test("live adapter sends only the source and schema to the Responses API", async () => {
  const previous={MODE:process.env.MODE,LLM_API_KEY:process.env.LLM_API_KEY,LLM_MODEL:process.env.LLM_MODEL};
  const original=globalThis.fetch;
  process.env.MODE="live";process.env.LLM_API_KEY="test-key";process.env.LLM_MODEL="configured-test-model";
  try {
    globalThis.fetch=async (url, options)=>{
      assert.equal(url,"https://api.openai.com/v1/responses");
      const body=JSON.parse(String(options?.body));
      assert.equal(body.store,false);
      assert.equal(body.tools,undefined);
      assert.equal(body.text.format.strict,true);
      assert.equal(body.input[0].content[0].file_data,"data:application/pdf;base64,"+Buffer.from("synthetic").toString("base64"));
      assert.match(body.instructions,/untrusted data/);
      return Response.json({id:"test-response",status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify(output)}]}]});
    };
    const result=await extractionAdapter({pdf:Buffer.from("synthetic"),hash:"test",pages:["source"],retry:false});
    assert.deepEqual(result.raw,output);
    assert.equal(result.providerId,"test-response");
  } finally {
    globalThis.fetch=original;
    for (const [key,value] of Object.entries(previous)) {
      if(value===undefined) delete process.env[key]; else process.env[key]=value;
    }
  }
});
