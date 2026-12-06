import { randomUUID } from "node:crypto";
import { database } from "../../src/server/db";
import { createCase } from "../../src/domain/applications/cases";
import { issueInvitation,requestOtp,verifyOtp } from "../../src/domain/borrower/service";
import { jobConnection } from "../../src/workflows/document-jobs";
import { openMail } from "../../src/domain/borrower/crypto";
import { authBodySchema } from "../../src/adapters/auth-email";
import { claimAuthMailJob,processAuthMailJob } from "../../src/domain/borrower/jobs";
export async function borrowerCase() {
 const db=database(),admin=await db.user.findUniqueOrThrow({where:{authSubject:"demo-admin"}}),id=await createCase(admin.id,{name:"Shree Electricals",requestId:randomUUID()}),queue=await jobConnection();
 try {
  const invite=await issueInvitation(admin.id,id,{email:"borrower@example.test",emailConfirmed:true,inviteConsent:true,consentNote:"Synthetic participant has consented to this test invitation and verified this mailbox.",expectedVersion:1,requestId:randomUUID()});
  const mail=(await queue.query("SELECT * FROM auth_mail WHERE invitation_id=$1",[invite.invitationId])).rows[0],body=authBodySchema.parse(openMail(mail.id,mail.encrypted_body));if(body.kind!=="INVITATION")throw new Error("Invitation expected");
  const challenge=await requestOtp(body.token,{requestId:randomUUID()},randomUUID()),otp=(await queue.query("SELECT * FROM auth_mail WHERE challenge_id=$1",[challenge.challengeId])).rows[0],code=authBodySchema.parse(openMail(otp.id,otp.encrypted_body));if(code.kind!=="OTP")throw new Error("OTP expected");
  const verified=await verifyOtp(body.token,{challengeId:challenge.challengeId,code:code.code,onboardingConsent:true},randomUUID());
  for(let job=await claimAuthMailJob(queue);job;job=await claimAuthMailJob(queue))await processAuthMailJob(job);
  return {id,admin,token:verified.token,invitationId:invite.invitationId};
 }finally{await queue.end();}
}
