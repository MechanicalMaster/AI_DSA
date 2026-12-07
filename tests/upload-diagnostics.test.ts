import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm}from"node:fs/promises";
import{tmpdir}from"node:os";import{join}from"node:path";import{randomUUID}from"node:crypto";
import{uploadFailure,recordUploadFailure,readUploadDiagnostics,uploadRequestId}from"../src/server/upload-diagnostics";
import{uploadResponse}from"../src/domain/diagnostics/upload-response";
test("upload response distinguishes HTTP gateway, application and network-reference cases",async()=>{
 const id=randomUUID();
 const bad=await uploadResponse(new Response('<html>private gateway payload</html>',{status:502}),id);
 assert.match(bad.message,/HTTP 502/);assert.match(bad.message,new RegExp(id));assert(!bad.message.includes('private gateway payload'));
 const blocked=await uploadResponse(Response.json({error:{code:'UPLOAD_BLOCKED',message:'Sign in required.'},requestId:id},{status:401}),randomUUID());assert.match(blocked.message,/Sign in required/);assert.match(blocked.message,/HTTP 401/);assert.equal(blocked.ok,false);
 const success=await uploadResponse(Response.json({data:{id:randomUUID(),duplicate:false},requestId:id},{status:201}),id);assert.equal(success.ok,true);
 assert.equal((await uploadResponse(Response.json({unexpected:true}),id)).ok,false);
 assert.equal(uploadRequestId(id),id);assert.notEqual(uploadRequestId('untrusted log text'), 'untrusted log text');
});
test("diagnostic records exclude raw secrets/content and are filtered by administrator tenant",async()=>{
 const dir=await mkdtemp(join(tmpdir(),'upload-diagnostics-')),previous=process.env.DIAGNOSTIC_LOG_DIR,output=console.error;
 process.env.DIAGNOSTIC_LOG_DIR=dir;console.error=()=>{};
 try{
  const error=Object.assign(new Error('credential=do-not-log borrower private content'),{code:'EACCES'}),safe=uploadFailure(error),tenantId=randomUUID(),id=randomUUID();
  assert.equal(safe.errorCode,'EACCES');assert(!safe.message.includes('do-not-log'));assert(safe.trace.every(line=>!line.includes('do-not-log')));
  await recordUploadFailure({time:new Date().toISOString(),event:'document.upload_failed',requestId:id,status:500,stage:'PERSIST_DOCUMENT',errorType:safe.errorType,errorCode:safe.errorCode,trace:safe.trace,tenantId});
  const raw=await readFile(join(dir,'uploads.jsonl'),'utf8');assert(!raw.includes('do-not-log'));assert(!raw.includes('borrower private content'));
  assert.equal((await readUploadDiagnostics(tenantId))[0].requestId,id);assert.deepEqual(await readUploadDiagnostics(randomUUID()),[]);
 }finally{console.error=output;if(previous===undefined)delete process.env.DIAGNOSTIC_LOG_DIR;else process.env.DIAGNOSTIC_LOG_DIR=previous;await rm(dir,{recursive:true,force:true});}
});
