import {randomUUID} from "node:crypto";
import {appendFile,mkdir,readFile,rename,stat} from "node:fs/promises";
import {resolve} from "node:path";
import {z} from "zod";
const code=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_]{1,64}$/.test(v)?v:undefined;
export const uploadDiagnosticSchema=z.object({time:z.iso.datetime(),event:z.literal("document.upload_failed"),requestId:z.uuid(),status:z.number().int(),stage:z.string().max(40),errorType:z.string().max(64),errorCode:z.string().max(64),causeCode:z.string().max(64).optional(),trace:z.array(z.string().max(300)).max(5).optional(),tenantId:z.uuid().optional()}).strict();
export type UploadDiagnostic=z.infer<typeof uploadDiagnosticSchema>;
export function uploadRequestId(value:string|null){return z.uuid().safeParse(value).success?value!:randomUUID();}
export function uploadFailure(error:unknown) {
 const e=error as {name?:unknown;code?:unknown;meta?:{code?:unknown;driverAdapterError?:{cause?:{originalCode?:unknown}}};cause?:{code?:unknown};message?:unknown;stack?:unknown};
 const errorCode=code(e?.code)||code(e?.meta?.code)||"UNEXPECTED";
 const causeCode=code(e?.cause?.code)||code(e?.meta?.driverAdapterError?.cause?.originalCode);
 const messages:Record<string,string>={EACCES:"The server cannot write to private document storage.",EPERM:"The server cannot write to private document storage.",ENOSPC:"Private document storage is full.",P2028:"The upload database transaction timed out. Refresh and retry.",P1001:"The upload database is unavailable. Retry shortly.",P1002:"The upload database connection timed out. Retry shortly.",ECONNREFUSED:"An upload service is unavailable. Retry shortly.",ETIMEDOUT:"The upload service timed out. Retry shortly."};
 const trace=typeof e?.stack==="string"?e.stack.split("\n").filter(line=>/^\s+at\s+.*:\d+:\d+/.test(line)).slice(0,5).map(line=>line.trim().slice(0,300)):[];
 return {trace,errorType:code(e?.name)||"Error",errorCode,causeCode,message:messages[errorCode]||"The server could not save the document. Contact the administrator with the request reference."};
}
const logPath=()=>resolve(/* turbopackIgnore: true */ process.env.DIAGNOSTIC_LOG_DIR||resolve(process.env.STORAGE_ROOT||".private","diagnostics"),"uploads.jsonl");
export async function recordUploadFailure(input:UploadDiagnostic) {
 const entry=uploadDiagnosticSchema.parse(input),line=JSON.stringify(entry)+"\n";
 console.error(line.trim()); // Never write raw exceptions, headers, cookies, filenames, content or credentials.
 try {
  const path=logPath();await mkdir(resolve(path,".."),{recursive:true,mode:0o700});
  if((await stat(path).catch(()=>null))?.size!>1024*1024)await rename(path,path+".1").catch(()=>{});
  await appendFile(path,line,{mode:0o600});
 }catch{/* stderr remains the fallback if the diagnostic file cannot be written. */}
}
export async function readUploadDiagnostics(tenantId:string):Promise<UploadDiagnostic[]> {
 try {const path=logPath();const info=await stat(path);if(info.size>2*1024*1024)return [];const text=await readFile(/* turbopackIgnore: true */ path,"utf8");return text.split("\n").flatMap(line=>{try{const r=uploadDiagnosticSchema.safeParse(JSON.parse(line));return r.success&&r.data.tenantId===tenantId?[r.data]:[];}catch{return [];}}).slice(-50).reverse();}catch{return [];}
}
