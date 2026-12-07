export const documentNames:Record<string,string>={FINANCIALS:"Financial statements",BANK:"Bank statements",GST:"GST report",UNKNOWN:"Uploaded document"};
export function documentProgress(d:{status:string;extraction_status:string;issue?:string|null}) {
 if(d.status==="QUARANTINED")return {label:"Security checks in progress",detail:"Received securely. You can continue answering questions.",tone:"processing"};
 if(d.status==="MANUAL_REVIEW"&&/Inspection unavailable|Scan attempts exhausted|scan unavailable/i.test(d.issue??""))return {label:"Processing delayed",detail:"Your document was received. Our team is resolving a processing issue; no action is needed from you.",tone:"delayed"};
 if(d.status==="REJECTED"||d.status==="MANUAL_REVIEW")return {label:"Document needs attention",detail:"Our team needs to check this file. Request assistance before uploading a replacement.",tone:"attention"};
 if(d.extraction_status==="PARSED")return {label:"Processed · analyst review next",detail:"Information extracted. This is separate from analyst verification.",tone:"complete"};
 if(d.extraction_status==="MANUAL_REVIEW"||d.extraction_status==="FAILED")return {label:"Extraction needs review",detail:"Our team needs to check the document details. You can request assistance below.",tone:"attention"};
 return {label:"Reading document",detail:"Security checks passed. Extracting business information.",tone:"processing"};
}
export function reviewReadiness(confirmedCount:number,documents:{type:string;status:string;extraction_status:string}[]) {
 const processed=["FINANCIALS","BANK","GST"].filter(t=>documents.some(d=>d.type===t&&d.status==="READY"&&d.extraction_status==="PARSED")).length;
 return {processed,ready:confirmedCount===8&&processed===3&&documents.every(d=>d.status==="READY"&&d.extraction_status==="PARSED")};
}
export function displayAnswer(field:string,value:string) {
 if(["requested_amount","cc_limit","cc_outstanding"].includes(field)) {
  // Formatting only: preserve every decimal digit without floating-point money.
  const [whole,fraction="00"]=value.split(".");
  const last=whole.slice(-3),prefix=whole.slice(0,-3);
  return "₹"+(prefix?prefix.replace(/\B(?=(\d{2})+(?!\d))/g,",")+",":"")+last+"."+fraction.padEnd(2,"0");
 }
 return field==="vintage_years"?value+" years":value;
}
