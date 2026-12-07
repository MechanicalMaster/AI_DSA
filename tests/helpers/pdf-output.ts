import { readFile } from "node:fs/promises";
import { pdfPages } from "../../src/adapters/pdf-pages";
import { Extraction } from "../../src/domain/extraction/schema";

export async function fixtureOutput(file:string):Promise<Extraction> {
  const pages=await pdfPages(await readFile(file));
  const fields:Extraction["fields"]=[];
  let bankStatement:Extraction["bankStatement"]=null;
  if(file.endsWith("financials.pdf")) {
    const aliases=[
      ["By Sales","revenue"],["To Opening stock","opening_inventory"],["To Net purchases","purchases"],
      ["To Gross profit","gross_profit"],["Net fixed assets","fixed_assets"],["Proprietor capital","equity"],
      ["Long-term borrowings","long_term_debt"],["Inventory","inventory"],["Trade payables","trade_payables"],
      ["Trade receivables","receivables"],["Cash credit outstanding","cc_outstanding"],["Cash and bank balances","cash"],
      ["Other current liabilities","other_current_liabilities"],["Other current assets","other_current_assets"],
      ["Total liabilities and equity","total_liabilities_equity"],["Total assets","total_assets"],
      ["To Operating expenses","opex"],["To Finance cost - interest","interest"],["To Depreciation","depreciation"],
      ["To Income tax provision","tax"],["To Net profit after tax","pat"],["Total direct charges","direct_costs"],
    ] as const;
    for(const [label,key] of aliases) {
      const index=pages.findIndex(text=>text.split("\n").some(line=>line.includes(label+" ")&&new RegExp(label+" (-?\\d+(?:\\.\\d+)?) (-?\\d+(?:\\.\\d+)?)").test(line)));
      if(index<0)throw new Error("Fixture row missing: "+label);
      const quote=pages[index].split("\n").find(line=>new RegExp(label+" (-?\\d+(?:\\.\\d+)?) (-?\\d+(?:\\.\\d+)?)").test(line))!;
      const match=new RegExp(label+" (-?\\d+(?:\\.\\d+)?) (-?\\d+(?:\\.\\d+)?)").exec(quote)!;
      for(const [i,period]of ["FY25","FY26"].entries())fields.push({key,period,value:match[i+1],unit:"INR_LAKH",page:index+1,quote,confidence:0.99});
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
  } else if(/bank-(statement|demo-two-months)\.pdf$/.test(file)) {
    const date=(s:string)=>"20"+s.slice(6,8)+"-"+s.slice(3,5)+"-"+s.slice(0,2);
    const periodQuote=pages[0].split("\n").find(l=>l.startsWith("Statement From:"))!;
    const coverage=/From: (\d{2}\/\d{2}\/\d{4}) To: (\d{2}\/\d{2}\/\d{4})/.exec(periodQuote)!;
    const iso=(s:string)=>s.slice(6)+"-"+s.slice(3,5)+"-"+s.slice(0,2);
    const amount=(s:string)=>s==="-"?"0.00":s.replaceAll(",","");
    const transactions:NonNullable<Extraction["bankStatement"]>["transactions"]=[];
    for(const [index,text] of pages.entries())for(const quote of text.split("\n")) {
      const m=/^(\d{2}\/\d{2}\/\d{2}) (.+) (DEMO\d+) (\d{2}\/\d{2}\/\d{2}) (-|[\d,]+\.\d{2}) (-|[\d,]+\.\d{2}) (-?[\d,]+\.\d{2})$/.exec(quote);
      if(m)transactions.push({sequence:transactions.length+1,date:date(m[1]),description:m[2],reference:m[3],valueDate:date(m[4]),debit:amount(m[5]),credit:amount(m[6]),balance:amount(m[7]),page:index+1,quote,confidence:0.99});
    }
    bankStatement={account:/Account No\.: (\S+)/.exec(pages[0])![1],startDate:iso(coverage[1]),endDate:iso(coverage[2]),periodPage:1,periodQuote,
      openingBalance:amount(/Opening balance: ([\d,]+\.\d{2})/.exec(periodQuote)![1]),openingPage:1,openingQuote:periodQuote,transactions};
  } else {
    for(const [index,text] of pages.entries()) {
      const page=index+1,period=/Annual Sales and Purchases \| (FY\d{2})/.exec(text)?.[1];
      if(period) for(const [label,key] of [["Total sales","gst_total"],["Total purchases","gst_purchases"]] as const) {
        const quote=text.split("\n").find(line=>line.startsWith(label+" "))!;
        fields.push({key,period,value:quote.slice(label.length).trim(),unit:"INR_LAKH",page,quote,confidence:0.99});
      }
      if(text.includes("Entity Profile") && text.includes("Profile field")) {
        for(const [label,key] of [["Trade Name","gst_entity_name"],["GSTIN","gst_entity_gstin"]] as const) {
          const quote=text.split("\n").find(line=>line.startsWith(label+" ") && !line.includes("|"))!;
          fields.push({key,period:"CURRENT",value:quote.slice(label.length).trim(),unit:"TEXT",page,quote,confidence:0.99});
        }
      }
      const supplierYear=/Supplier-wise Purchases \| (FY\d{2})/.exec(text)?.[1];
      if(supplierYear) {
        const rows=[...text.matchAll(/^([1-6]) (Demo[^\n]+)\n(\d{2}[A-Z0-9]{13})\n(\d+)$/gm)]
          .map(m=>({name:m[2],gstin:m[3],value:m[4],quote:m[0]}))
          .sort((a,b)=>Number(b.value)-Number(a.value)||a.gstin.localeCompare(b.gstin));
        for(const [i,row] of rows.slice(0,3).entries()) for(const [suffix,value,unit] of [["name",row.name,"TEXT"],["gstin",row.gstin,"TEXT"],["purchases",row.value,"INR_LAKH"]] as const)
          fields.push({key:`gst_supplier_${i+1}_${suffix}` as Extraction["fields"][number]["key"],period:supplierYear,value,unit,page,quote:row.quote,confidence:0.99});
      }
    }
  }
  return {docType:file.endsWith("reconciliation.pdf")?"RECONCILIATION":file.endsWith("financials.pdf")?"FINANCIALS":/bank-(statement|demo-two-months)\.pdf$/.test(file)?"BANK":"GST",
    entity:"Shree Electricals",period:"FY26",currency:"INR",fields,bankStatement,issues:[]};
}
