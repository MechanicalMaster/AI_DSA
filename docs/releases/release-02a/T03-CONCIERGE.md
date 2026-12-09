# T03 application concierge

The verified borrower can ask about progress, documents, next steps or human assistance. Answers come from the borrower-safe readiness view and are limited to those topics. The server determines the next requirement. In live mode the model can choose the wording from approved alternatives for that requirement. The model receives only static interface text, and replay uses the default wording. The chat query is transient.

Assistance and callback requests retain an application progress snapshot in the same audit event as the help request. The analyst sees the captured and reviewed counts, confirmed business and funding details, open requirements, next question and prior DIY recording permission. Assigned field staff see current readiness and prior DIY recording status beside the existing appointment briefing. Recording a new visit requires its own permission.

The next engineering task is T04, which adds separate subject-scoped mock bureau consent and retrieval.

## Verification

The browser exercised borrower progress and pending document answers, cross-case denial, refusal to disclose internal credit information, and a human assistance request visible on its staff case. The wording adapter test used a mocked response and verified that the provider request contained only static interface text. The staff briefing and composite borrower prefill were reviewed at mobile and desktop widths.

The final `pnpm release:check` run passed the fixture check, type checking, production build, 75 unit tests and 70 browser tests in isolated replay. The addendum's fixture verifier passed separately. Full Release 02A acceptance and demo rollout are pending.
