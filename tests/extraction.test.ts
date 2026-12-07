import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { pdfPages } from "../src/adapters/pdf-pages";
import { extractionAdapter } from "../src/adapters/extraction";
import { validateExtraction, normalizedValue } from "../src/domain/extraction/schema";

const output = {
  docType:"FINANCIALS",entity:"Shree Electricals",period:"FY26",currency:"INR",
  fields:[{key:"revenue",period:"FY26",value:"620",unit:"INR_LAKH",page:1,quote:"By Sales 540 620",confidence:0.98}],
  issues:[],
};
test("actual PDF pages support validated quotes and exact decimal unit normalization", async () => {
  const pages=await pdfPages(await readFile("fixtures/shree-electricals/financials.pdf"));
  assert.equal(pages.length,5);
  const result=validateExtraction(output,pages,"Shree Electricals");
  assert.equal(normalizedValue(result.fields.find(f=>f.period==="FY26")!),"62000000.00");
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

test("two-year GST persists only annual totals, three suppliers per year and matched Entity Profile evidence",async()=>{
  const { fixtureOutput }=await import("./helpers/pdf-output");
  const file="fixtures/shree-electricals/gst-summary.pdf";
  const pages=await pdfPages(await readFile(file));
  const raw=await fixtureOutput(file);
  const validate=(value:unknown=raw,identity:string|undefined="27ZZZPS0001D1Z5")=>validateExtraction(value,pages,"Shree Electricals",identity);
  assert.equal(pages.length,18);
  assert.equal(validate().fields.length,24);
  assert.equal(raw.fields.find(f=>f.key==="gst_supplier_1_name"&&f.period==="FY25")?.value,"Demo Copper Works");
  assert.equal(raw.fields.find(f=>f.key==="gst_supplier_1_name"&&f.period==="FY26")?.value,"Demo Switchgear Supply");
  assert.throws(()=>validateExtraction(raw,pages,"Shree Electricals"),/Entity Profile/);
  assert.throws(()=>validate(raw,"27AAAAA9999A1Z5"),/Confirmed GSTIN mismatch/);
  assert.doesNotThrow(()=>validateExtraction(raw,pages,"Different borrower","27ZZZPS0001D1Z5"));
  assert.doesNotThrow(()=>validateExtraction(raw,pages,"Shree Electricals Private Limited","27ZZZCS0002D1Z5",true));
  assert.throws(()=>validate({...raw,fields:raw.fields.filter(f=>f.period!=="FY25")}),/Two consecutive/);
  assert.throws(()=>validate({...raw,fields:[...raw.fields,{key:"gst_supplies",period:"2025-04",value:"50",unit:"INR_LAKH",page:12,quote:"2025-04 50",confidence:1}]}));
  const replace=(key:string,change:object)=>({...raw,fields:raw.fields.map(f=>f.key===key&&f.period==="FY26"?{...f,...change}:f)});
  assert.throws(()=>validate(replace("gst_total",{unit:"INR"})),/scale/);
  assert.throws(()=>validate(replace("gst_supplier_1_purchases",{value:"999"})),/Unsupported/);
  // Real, evidenced supplier rows must still form a descending, distinct top-three ranking.
  const swap={...raw,fields:raw.fields.map(f=>({...f,key:f.key.startsWith("gst_supplier_1_")?f.key.replace("_1_","_2_"):f.key.startsWith("gst_supplier_2_")?f.key.replace("_2_","_1_"):f.key}))};
  assert.throws(()=>validate(swap),/GST.*(rank|row)/);
  const headerOnly={...raw,fields:raw.fields.map(f=>f.key==="gst_entity_gstin"?{...f,page:1,quote:"GSTIN 27ZZZPS0001D1Z5"}:f)};
  assert.throws(()=>validate(headerOnly),/Entity Profile/);
});

test("GST cell citations expand to a verified single ranked row and reject cross-supplier evidence",async()=>{
  const { fixtureOutput }=await import("./helpers/pdf-output");
  const file="fixtures/shree-electricals/gst-summary.pdf",pages=await pdfPages(await readFile(file));
  const raw=await fixtureOutput(file);
  const cells={...raw,fields:raw.fields.map(f=>f.key.startsWith("gst_supplier_")?{...f,quote:f.value!}:f)};
  const validated=validateExtraction(cells,pages,"Shree Electricals","27ZZZPS0001D1Z5");
  const row=validated.fields.find(f=>f.key==="gst_supplier_1_name"&&f.period==="FY25")!.quote;
  assert.match(row,/^1 Demo Copper Works\n27AAAAA0001A1Z5\n120$/);
  const wrong={...cells,fields:cells.fields.map(f=>f.key==="gst_supplier_1_gstin"&&f.period==="FY25"?{...f,value:"27AAAAA0002A1Z5",quote:"27AAAAA0002A1Z5"}:f)};
  assert.throws(()=>validateExtraction(wrong,pages,"Shree Electricals","27ZZZPS0001D1Z5"),/supplier row/);
});
