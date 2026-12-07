import test from "node:test";
import assert from "node:assert/strict";
import { authEmailTemplate } from "../src/adapters/auth-email-template";

test("invitation has matching private links, next steps and resume instructions in HTML and plain text", () => {
  const token = "T".repeat(43);
  const mail = authEmailTemplate({ kind: "INVITATION", token }, "https://creditos.example.test/unused?source=ignored");
  for (const content of [mail.text, mail.html]) {
    assert(!/predixion/i.test(content));
    assert(content.includes("https://creditos.example.test/invitations/" + token));
    assert(content.includes("https://creditos.example.test/borrower"));
    assert(content.includes("72 hours"));
    assert(content.includes("financial statements"));
    assert(content.includes("Submitted answers and completed uploads are saved"));
    assert(content.includes("not a loan approval"));
    assert(!content.includes("source=ignored"));
  }
  assert(!/<(?:script|img|iframe)\b/i.test(mail.html));
  assert.match(mail.subject, /demo/);
});

test("OTP email keeps the same code and expiry in both formats without including invitation credentials", () => {
  const mail = authEmailTemplate({ kind: "OTP", code: "042917" }, "https://creditos.example.test");
  for (const content of [mail.text, mail.html]) {
    assert(!/predixion/i.test(content));
    assert(content.includes("042917"));
    assert(content.includes("10 minutes"));
    assert(content.includes("replaces the previous"));
    assert(!content.includes("/invitations/"));
  }
});

test("email renderer escapes dynamic text and URL credentials cannot introduce markup", () => {
  const code = authEmailTemplate({ kind: "OTP", code: '<img src=x onerror="alert(1)">' }, "https://creditos.example.test");
  assert(!code.html.includes('<img src=x'));
  assert(code.html.includes("&lt;img"));
  const invite = authEmailTemplate({ kind: "INVITATION", token: '"><script>alert(1)</script>' }, "https://creditos.example.test");
  assert(!invite.html.includes("<script>"));
  assert(invite.html.includes("%3Cscript%3E"));
});
