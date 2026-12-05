import { readFile } from "node:fs/promises";
import { pdfPages } from "../../src/adapters/pdf-pages";
import { Extraction } from "../../src/domain/extraction/schema";

export async function fixtureOutput(file:string):Promise<Extraction> {
  const pages=await pdfPages(await readFile(file));
  const fields:Extraction["fields"]=[];
  if(file.endsWith("financials.pdf")) {
    for(const [page,text] of pages.slice(0,2).entries()) {
      for(const line of text.split("\n")) {
        const match=/^([A-Za-z ]+) (\d+) (\d+)$/.exec(line.trim());
        if(!match) continue;
        const key=match[1].toLowerCase().replaceAll(" ","_") as Extraction["fields"][number]["key"];
        for(const [index,period] of ["FY25","FY26"].entries())
          fields.push({key,period,value:match[index+2],unit:"INR_LAKH",page:page+1,quote:line,confidence:0.99});
      }
    }
    for(const [label,key] of [
      ["Existing CC sanctioned limit","cc_limit"],["CC outstanding","cc_outstanding"],
      ["CC undrawn headroom (available)","cc_headroom"],["Requested inventory facility","requested_amount"],
    ] as const) {
      const line=pages[2].split("\n").find(line=>line.startsWith(label+" "))!;
      fields.push({key,period:"CURRENT",value:line.slice(label.length).trim(),unit:"INR_LAKH",page:3,quote:line,confidence:0.99});
    }
    for(const [label,key,unit] of [
      ["Business vintage (years)","vintage_years","YEARS"],["Business category","category","TEXT"],
      ["Entity constitution","constitution","TEXT"],
    ] as const) {
      const line=pages[2].split("\n").find(line=>line.startsWith(label+" "))!;
      fields.push({key,period:"CURRENT",value:line.slice(label.length).trim(),unit,page:3,quote:line,confidence:0.99});
    }
  } else if(file.endsWith("reconciliation.pdf")) {
    const quote=pages[0].replace(/\s+/g," ").trim();
    const adjustment=/difference \(deferred revenue\)\s+(\d+)/.exec(quote)![1];
    const residual=/Residual\s+(\d+)/.exec(quote)![1];
    fields.push({key:"reconciliation_adjustment",period:"FY26",value:adjustment,unit:"INR_LAKH",page:1,quote,confidence:0.99});
    fields.push({key:"reconciliation_residual",period:"FY26",value:residual,unit:"INR_LAKH",page:1,quote,confidence:0.99});
  } else if(file.endsWith("bank-statement.pdf")) {
    for(const line of pages[0].split("\n")) {
      const match=/^(\d{4}-\d{2}) (\d+) (\d+) (\d+) (\d+)$/.exec(line.trim());
      if(match) for(const [i,key] of (["bank_opening","bank_credits","bank_debits","bank_closing"] as const).entries())
        fields.push({key,period:match[1],value:match[i+2],unit:"INR_LAKH",page:1,quote:line,confidence:0.99});
    }
  } else {
    for(const line of pages[0].split("\n")) {
      const match=/^(\d{4}-\d{2}|Total) (\d+)$/.exec(line.trim());
      if(match) fields.push({key:match[1]==="Total"?"gst_total":"gst_supplies",period:match[1]==="Total"?"FY26":match[1],value:match[2],unit:"INR_LAKH",page:1,quote:line,confidence:0.99});
    }
  }
  return {docType:file.endsWith("reconciliation.pdf")?"RECONCILIATION":file.endsWith("financials.pdf")?"FINANCIALS":file.endsWith("bank-statement.pdf")?"BANK":"GST",
    entity:"Shree Electricals",period:"FY26",currency:"INR",fields,issues:[]};
}
