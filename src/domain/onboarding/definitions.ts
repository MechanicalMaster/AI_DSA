export const fields=["constitution","vintage_years","category","funding_purpose","requested_amount","cc_limit","cc_outstanding","gstin"] as const;
export type Field=typeof fields[number];
export const definitions:Record<Field,{label:string;question:string;component:"text"|"choice"|"amount";unit:string;options?:string[]}>= {
 gstin:{label:"Business GSTIN",question:"What is your business GSTIN? Enter it from your registration record, independently of the uploaded GST report.",component:"text",unit:"TEXT"},
 constitution:{label:"Business constitution",question:"What is your business constitution?",component:"choice",unit:"TEXT",options:["Proprietorship","Partnership","Private limited company","Registered partnership","Limited liability partnership","Other"]},
 vintage_years:{label:"Years active",question:"How many complete years has the business been active?",component:"text",unit:"YEARS"},
 category:{label:"Business category",question:"What does your business sell or do?",component:"text",unit:"TEXT"},
 funding_purpose:{label:"Funding purpose",question:"What will the funding be used for?",component:"choice",unit:"TEXT",options:["Inventory","Working capital","Equipment","Other"]},
 requested_amount:{label:"Requested amount (INR)",question:"How much funding are you requesting in INR?",component:"amount",unit:"INR"},
 cc_limit:{label:"Existing sanctioned CC limit (INR)",question:"What is your sanctioned cash-credit limit in INR? Enter zero if none.",component:"amount",unit:"INR"},
 cc_outstanding:{label:"Existing CC utilization (INR)",question:"How much of that cash-credit limit is currently outstanding in INR? Enter zero if none.",component:"amount",unit:"INR"},
};

export const categorySuggestions=["Electrical goods dealer","Electronics","Retail","Wholesale trading","Manufacturing","Services","Other"];
