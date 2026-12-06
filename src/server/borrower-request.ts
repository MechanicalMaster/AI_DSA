import { replayConfig } from "./config";
import { WorkflowError } from "../workflows/transition";
import { authHash } from "../domain/borrower/crypto";
export function sameOrigin(request:Request) {
 if(request.headers.get("origin")!==new URL(replayConfig().APP_BASE_URL).origin)throw new WorkflowError(403,"Same-origin action required.");
}
export function borrowerClientKey(request:Request) {
 // Only trust forwarded client addresses behind an explicitly configured proxy that strips incoming headers.
 const ip=process.env.TRUST_PROXY==="1"?request.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0,100)??"unknown":"direct";
 return authHash("client",ip);
}
export function borrowerCookie() {
 return {httpOnly:true,secure:replayConfig().MODE==="live"||new URL(replayConfig().APP_BASE_URL).protocol==="https:",sameSite:"lax" as const,path:"/",maxAge:24*60*60};
}
export const privateHeaders={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
