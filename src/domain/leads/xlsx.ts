import { fromBuffer,Entry } from "yauzl";
import { XMLParser,XMLValidator } from "fast-xml-parser";
import { posix } from "node:path";
import { z } from "zod";
import { headers } from "./columns";
export { headers } from "./columns";
export type LeadRow={lead_ref:string;business_name:string;business_normalized:string;contact_name:string|null;phone:string|null;email:string|null;city:string|null;category:string|null};
export type PreviewRow={row:number;data:LeadRow|null;raw:(string|null|{type:string;value:string})[];errors:string[];duplicate:boolean;reason:string|null};
export async function unzipWorkbook(bytes:Buffer) {
 if(bytes.length>2*1024*1024||bytes.subarray(0,2).toString()!=="PK")throw new Error("Upload an XLSX workbook of at most 2 MB.");
 return new Promise<Record<string,Buffer>>((resolve,reject)=>{
  fromBuffer(bytes,{lazyEntries:true,validateEntrySizes:true},(error,zip)=>{
   if(error||!zip){reject(new Error("Invalid XLSX ZIP container."));return;}
   let total=0,count=0,done=false;const files:Record<string,Buffer>={};
   const fail=(error:Error)=>{if(!done){done=true;zip.close();reject(error);}};
   zip.on("error",fail);zip.on("end",()=>{if(!done){done=true;resolve(files);}});
   zip.on("entry",(entry:Entry)=>{
    if(++count>100||entry.uncompressedSize>4*1024*1024||entry.fileName.includes("..")||entry.fileName.startsWith("/")||/vba|embeddings|externalLinks/i.test(entry.fileName)){fail(new Error("Unsupported or oversized workbook parts."));return;}
    if(entry.fileName.endsWith("/")){zip.readEntry();return;}
    if(files[entry.fileName]){fail(new Error("Duplicate workbook part."));return;}
    zip.openReadStream(entry,(error,stream)=>{
     if(error||!stream){fail(new Error("Invalid workbook entry."));return;}
     const chunks:Buffer[]=[];let size=0;
     stream.on("error",fail);stream.on("data",(chunk:Buffer)=>{size+=chunk.length;total+=chunk.length;if(size>4*1024*1024||total>16*1024*1024){stream.destroy();fail(new Error("Expanded workbook exceeds limits."));return;}chunks.push(chunk);});
     stream.on("end",()=>{if(done)return;const value=Buffer.concat(chunks);if(/\.(xml|rels)$/.test(entry.fileName)&&/<!DOCTYPE|<!ENTITY|TargetMode\s*=\s*["']External/i.test(value.toString("utf8"))){fail(new Error("External or entity-bearing workbook parts are unsupported."));return;}
      files[entry.fileName]=value;zip.readEntry();});
    });
   });zip.readEntry();
  });
 });
}
type Xml=Record<string,unknown>;
const array=(v:unknown):Xml[]=>v===undefined?[]:(Array.isArray(v)?v:[v]) as Xml[];
const text=(v:unknown):string=>typeof v==="string"?v:typeof v==="object"&&v!==null?text((v as Xml)["#text"]):"";
function xml(bytes:Buffer|undefined):Xml {
 if(!bytes)throw new Error("Missing workbook XML part.");const source=bytes.toString("utf8");if(XMLValidator.validate(source)!==true)throw new Error("Invalid workbook XML.");
 return new XMLParser({ignoreAttributes:false,removeNSPrefix:true,parseTagValue:false,parseAttributeValue:false,trimValues:false}).parse(source) as Xml;
}
export function normalizeLead(raw:(string|null)[],row:number):PreviewRow {
 const errors:string[]=[];const values=raw.map(v=>(v??"").normalize("NFKC").trim().replace(/\s+/g," "));
 const [ref,name,contact,phoneInput,emailInput,city,category]=values;
 if(!ref||ref.length>80)errors.push("lead_ref is required, up to 80 characters.");
 if(!name||name.length>160)errors.push("business_name is required, up to 160 characters.");
 if(contact.length>120||city.length>120||category.length>160)errors.push("Contact, city or category exceeds its length limit.");
 const phone=phoneInput?phoneInput.replace(/[ ().-]/g,""):null;
 if(phone&&!/^\+[1-9]\d{7,14}$/.test(phone))errors.push("Phone must be unambiguous E.164 text beginning with +, or blank.");
 const email=emailInput?emailInput.toLowerCase():null;if(email&&!z.email().max(254).safeParse(email).success)errors.push("Email is malformed.");
 if(values.some(v=>v.startsWith("=")))errors.push("Formula-like text is unsupported; supply literal contact data.");
 return {row,raw,data:errors.length?null:{lead_ref:ref,business_name:name,business_normalized:name.toLocaleLowerCase("en-IN"),contact_name:contact||null,phone,email,city:city||null,category:category||null},errors,duplicate:false,reason:null};
}
export async function readLeadWorkbook(bytes:Buffer):Promise<PreviewRow[]> {
 const files=await unzipWorkbook(bytes);
 if(!files["[Content_Types].xml"]||!files["_rels/.rels"])throw new Error("Missing XLSX package metadata.");
 const workbook=xml(files["xl/workbook.xml"]).workbook as Xml;
 if(!workbook)throw new Error("Invalid XLSX workbook.");
 const sheets=array((workbook.sheets as Xml)?.sheet);if(sheets.length!==1||sheets[0]["@_state"]==="hidden"||sheets[0]["@_state"]==="veryHidden")throw new Error("Exactly one visible lead worksheet is required.");
 const relationships=array((xml(files["xl/_rels/workbook.xml.rels"]).Relationships as Xml)?.Relationship);
 const target=relationships.find(r=>r["@_Id"]===sheets[0]["@_id"])?.["@_Target"];
 if(typeof target!=="string")throw new Error("Worksheet relationship missing.");
 const path=posix.normalize(target.startsWith("/")?target.slice(1):"xl/"+target);if(!path.startsWith("xl/worksheets/"))throw new Error("Invalid worksheet relationship.");
 const shared=files["xl/sharedStrings.xml"]?array((xml(files["xl/sharedStrings.xml"]).sst as Xml)?.si).map(s=>s.t!==undefined?text(s.t):array(s.r).map(r=>text(r.t)).join("")):[];
 const sheet=xml(files[path]).worksheet as Xml;if(!sheet)throw new Error("Missing worksheet.");const rows=array((sheet.sheetData as Xml)?.row);if(rows.length>1001)throw new Error("At most 1000 lead rows are supported.");
 const decoded=rows.map(row=>{
  const rowNumber=Number(row["@_r"]);if(!Number.isInteger(rowNumber)||rowNumber<1||rowNumber>1001)throw new Error("Invalid or excessive row index.");
  const cells:PreviewRow["raw"]=Array(7).fill(null),errors:string[]=[];const seen=new Set<number>();
  for(const cell of array(row.c)) {
   const address=/^([A-Z]+)(\d+)$/.exec(String(cell["@_r"]));if(!address||Number(address[2])!==rowNumber)throw new Error("Invalid cell address.");
   let column=0;for(const c of address[1])column=column*26+c.charCodeAt(0)-64;
   if(column<1||column>7||seen.has(column)){errors.push("Unexpected or duplicate column.");continue;}seen.add(column);
   if(cell.f!==undefined){cells[column-1]={type:"formula",value:text(cell.f)};errors.push("Formula cells are unsupported.");continue;}
   const type=cell["@_t"],value=cell.v;
   if(value===undefined&&cell.is===undefined)continue;
   if(type==="s") {const index=Number(text(value));if(!Number.isInteger(index)||index<0||index>=shared.length){errors.push("Invalid shared string.");continue;}cells[column-1]=shared[index];}
   else if(type==="str")cells[column-1]=text(value);
   else if(type==="inlineStr"){const inline=cell.is as Xml;cells[column-1]=inline.t!==undefined?text(inline.t):array(inline.r).map(r=>text(r.t)).join("");}
   else {cells[column-1]={type:String(type??"number"),value:text(value)};errors.push("All seven lead columns require literal text or blank cells; numbers/dates/booleans are not converted.");}
   if(JSON.stringify(cells[column-1]).length>1100)errors.push("Cell exceeds the text length limit.");
  }
  return {row:rowNumber,cells,errors};
 });
 const first=decoded.find(r=>r.row===1);if(!first||first.errors.length||JSON.stringify(first.cells)!==JSON.stringify(headers))throw new Error("Header row must be exactly: "+headers.join(", "));
 if(new Set(decoded.map(r=>r.row)).size!==decoded.length)throw new Error("Duplicate worksheet row.");
 const output=decoded.filter(r=>r.row!==1&&(r.errors.length||r.cells.some(v=>v!==null&&v!==""))).map(r=>{const result=normalizeLead(r.cells.map(v=>typeof v==="string"?v:null),r.row);result.raw=r.cells;result.errors.push(...r.errors);if(result.errors.length)result.data=null;return result;});
 if(!output.length)throw new Error("Workbook contains no lead rows.");return output;
}
