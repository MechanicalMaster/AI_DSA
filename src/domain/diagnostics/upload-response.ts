const reference=(value:unknown)=>typeof value==="string"&&/^[a-f0-9-]{36}$/i.test(value)?value:undefined;
export async function uploadResponse(response:Response,clientReference:string) {
 let body:unknown;try{body=await response.json();}catch{return{ok:false,message:`Upload returned an unreadable server response (HTTP ${response.status}). Reference: ${clientReference}.`};}
 const result=body as {data?:{id?:string;duplicate?:boolean};error?:{code?:string;message?:string;details?:{diagnosticCode?:string}};requestId?:string}|null;
 const requestId=reference(result?.requestId)||clientReference;
 if(response.ok&&typeof result?.data?.id==="string")return{ok:true,message:result.data.duplicate?"This exact PDF is already on the case; no new copy was added. Choose a different corrected PDF, or retry extraction after correcting the business profile.":"Uploaded to private quarantine. Scanning is pending."};
 const message=typeof result?.error?.message==="string"?result.error.message:"The upload server returned an unexpected response.";
 const code=typeof result?.error?.code==="string"&&/^[A-Z_]{1,64}$/.test(result.error.code)?result.error.code:"UPLOAD_RESPONSE";
 const diagnostic=result?.error?.details?.diagnosticCode;
 const detail=typeof diagnostic==="string"&&/^[A-Z0-9_]{1,64}$/.test(diagnostic)?" / "+diagnostic:"";
 return{ok:false,message:`${message} (HTTP ${response.status}; ${code}${detail}). Reference: ${requestId}.`};
}
