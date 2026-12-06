import { createHmac,randomBytes,randomInt,timingSafeEqual,createCipheriv,createDecipheriv } from "node:crypto";
import { replayConfig } from "../../server/config";
export const opaqueToken=()=>randomBytes(32).toString("base64url");
export const otpCode=()=>String(randomInt(0,1000000)).padStart(6,"0");
export function authHash(purpose:string,value:string) {
 return createHmac("sha256",replayConfig().OTP_SECRET).update(purpose+"\0"+value).digest("hex");
}
export function equalHash(a:string,b:string) {
 const left=Buffer.from(a,"hex"),right=Buffer.from(b,"hex");return left.length===right.length&&timingSafeEqual(left,right);
}
function key(){return createHmac("sha256",replayConfig().SESSION_SECRET).update("creditos-auth-mail-v1").digest();}
export function sealMail(id:string,value:unknown) {
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key(),iv);cipher.setAAD(Buffer.from(id));
 const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
 return [iv,cipher.getAuthTag(),encrypted].map(b=>b.toString("base64url")).join(".");
}
export function openMail(id:string,value:string):unknown {
 const [iv,tag,data]=value.split(".").map(s=>Buffer.from(s,"base64url"));
 const decipher=createDecipheriv("aes-256-gcm",key(),iv);decipher.setAAD(Buffer.from(id));decipher.setAuthTag(tag);
 return JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString("utf8"));
}
export const validToken=(s:string)=>/^[A-Za-z0-9_-]{43}$/.test(s);
