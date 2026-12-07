import type { AuthBody } from "./auth-email";

const escape = (value: string) => value.replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Source-owned transactional template. No remote assets, tracking or model copy. */
export function authEmailTemplate(body: AuthBody, baseUrl: string) {
  const origin = new URL(baseUrl).origin;
  const resume = new URL("/borrower", origin).href;
  const invitation = body.kind === "INVITATION";
  const link = invitation
    ? new URL("/invitations/" + encodeURIComponent(body.token), origin).href
    : null;
  const subject = invitation
    ? "Welcome to CreditOS | Your secure application invitation (demo)"
    : "CreditOS | Your email verification code (demo)";
  const title = invitation ? "Your application starts here." : "Verify your email address.";
  const intro = invitation
    ? "Welcome to CreditOS. You have been invited to complete your business finance application in our secure borrower workspace."
    : "Use the verification code below to continue your CreditOS application. Enter it only on the secure verification page you opened.";
  const text = invitation
    ? `Hello,\n\n${intro}\n\nStart or verify your application:\n${link}\n\nWhat happens next\n1. Verify your email with a one-time code.\n2. Confirm your business details and funding requirement.\n3. Upload your financial statements, bank statement and GST summary for review.\n\nAlready verified? Continue in the same browser: ${resume}\nSubmitted answers and completed uploads are saved. If your session expires, reopen this invitation and request a new code to resume the same application. Unsubmitted edits may need to be entered again.\n\nYour invitation link expires in 72 hours. If it expires, contact your CreditOS representative for a replacement. Do not forward this email or share the link.\n\nSecurity reminder: we will never ask for your passwords, banking credentials or OTPs by phone. If you did not expect this invitation, ignore it and contact the representative who sent it.\n\nCreditOS by Predixion AI\nSYNTHETIC DEMO — use fictional information only. This invitation is not a loan approval; analyst and independent lender review are required.`
    : `Hello,\n\n${intro}\n\nYour verification code: ${body.code}\n\nThis code expires in 10 minutes, can be used once, and works only for the verification request that generated it. Requesting another code replaces the previous code.\n\nAfter verification, continue at ${resume}\n\nDo not share this code. We will never ask for it by phone. If you did not request it, ignore this email.\n\nCreditOS by Predixion AI\nSYNTHETIC DEMO — use fictional information only.`;

  const content = invitation
    ? `<p style="margin:24px 0"><a href="${escape(link!)}" style="display:inline-block;background:#154586;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:10px;font-weight:600">Open your application &rarr;</a></p>
      <h2 style="font-size:17px;margin:28px 0 12px;color:#10284d">What happens next</h2>
      <ol style="padding-left:22px;margin:0;color:#405572;line-height:1.9"><li>Verify your email with a one-time code.</li><li>Confirm your business details and funding requirement.</li><li>Upload your financial statements, bank statement and GST summary for review.</li></ol>
      <div style="margin:24px 0;padding:18px;background:#f2f6fc;border:1px solid #dce5f2;border-radius:12px"><strong style="color:#10284d">Pick up where you left off</strong><p style="margin:8px 0 0">Submitted answers and completed uploads are saved. Already verified? <a href="${escape(resume)}" style="color:#154586">Continue your application</a> in the same browser. If your session expires, reopen this invitation and request a new code. Unsubmitted edits may need to be entered again.</p></div>
      <p style="margin:20px 0">Your private invitation expires in <strong>72 hours</strong>. Contact your CreditOS representative for a replacement if it expires. Do not forward this email or share the link.</p>
      <p style="font-size:12px;color:#52647e;margin:22px 0 6px">If the button does not work, copy this address into your browser:</p><p style="font-size:12px;word-break:break-all;margin:0"><a href="${escape(link!)}" style="color:#154586">${escape(link!)}</a></p>`
    : `<div style="margin:26px 0;padding:24px 12px;background:#f2f6fc;border:1px solid #d0dff6;border-radius:12px;text-align:center"><span style="font-family:monospace;font-size:34px;letter-spacing:8px;font-weight:bold;color:#10284d">${escape(body.code)}</span></div>
      <p style="margin:16px 0">This code expires in <strong>10 minutes</strong> and can be used once. It works only for the verification request that generated it. Requesting a new code replaces the previous one.</p>
      <p style="margin:16px 0">After verification, <a href="${escape(resume)}" style="color:#154586">continue your application</a> in the same browser.</p>`;

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(subject)}</title></head>
    <body style="margin:0;padding:0;background:#f3f6fb;font-family:Arial,Helvetica,sans-serif;color:#405572;font-size:15px;line-height:1.7">
    <div style="display:none;max-height:0;overflow:hidden;font-size:1px">${escape(invitation ? "Your secure invitation, next steps and how to resume your application." : "Your single-use CreditOS verification code expires in 10 minutes.")}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f6fb"><tr><td align="center" style="padding:32px 16px">
    <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #dce3ed;border-top:4px solid #154586;border-radius:16px">
    <tr><td style="padding:28px 32px 20px;border-bottom:1px solid #e6ecf4"><span style="font-size:25px;font-weight:bold;letter-spacing:-1px;color:#10284d">CreditOS</span><br><span style="font-family:monospace;font-size:11px;letter-spacing:2px;color:#52647e">BY PREDIXION AI</span></td></tr>
    <tr><td style="padding:28px 32px"><p style="margin:0 0 14px;font-size:11px;font-family:monospace;letter-spacing:1.5px;color:#52647e">${invitation ? "YOUR BORROWER WORKSPACE" : "SECURE EMAIL VERIFICATION"}</p><h1 style="font-size:27px;line-height:1.25;letter-spacing:-.6px;color:#10284d;margin:0 0 20px">${title}</h1><p style="margin:0 0 12px">Hello,</p><p style="margin:0">${intro}</p>${content}
    <p style="margin:28px 0 0;padding-top:20px;border-top:1px solid #e6ecf4;font-size:12px;color:#52647e"><strong>Keep your access private.</strong> We will never ask for passwords, banking credentials or verification codes by phone. ${invitation ? "If you did not expect this invitation, ignore it and contact the representative who sent it." : "If you did not request this code, ignore this email."}</p></td></tr>
    <tr><td style="padding:18px 32px;background:#f8faff;border-top:1px solid #e6ecf4;font-size:12px;color:#52647e"><strong>Synthetic demo</strong> &middot; Use fictional information only.${invitation ? "<br>This invitation is not a loan approval. Analyst and independent lender review are required." : ""}</td></tr></table>
    <p style="font-size:12px;color:#52647e;margin:18px 0 0">CreditOS &middot; Predixion AI</p></td></tr></table></body></html>`;
  return { subject, text, html };
}
