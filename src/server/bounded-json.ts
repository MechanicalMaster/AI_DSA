import { WorkflowError } from "../workflows/transition";
export async function boundedJson(request:Request,limit=65536){
 if(Number(request.headers.get('content-length'))>limit)throw new WorkflowError(413,'Request is too large.');
 const reader=request.body?.getReader();if(!reader)throw new WorkflowError(400,'JSON body required.');
 const parts:Uint8Array[]=[];let size=0;
 while(true){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>limit){await reader.cancel();throw new WorkflowError(413,'Request is too large.');}parts.push(next.value);}
 const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}
 try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw new WorkflowError(400,'Valid JSON body required.');}
}
