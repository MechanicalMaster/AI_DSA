# Coding agent release instructions
- Read existing AGENTS.md, BRD, VS-01, implementation and tests before changes. Implement only release 02, in TASKS order; report discrepancies and map existing contracts before migration.
- Reuse current UI shell, components, authentication, borrower facts, financial calculations, document storage and provider adapters. Never create parallel applications or overwrite user data.
- Each task must include UI, server authorization, failure states and tests where applicable. No raw unstyled HTML, dead controls, fake success or mocked data in live mode. Capture desktop/mobile screenshots and run regressions.
- LLM proposes; server validates and owns actions. No invented facts, loan promises, credit approval, or client-supplied role trust. No sensitive details in logs. Use synthetic data, approved participants and allowlisted test emails only.
- Fixture oracle is for tests only, never runtime inputs. Preserve historical policies, facts, submissions and approvals. No production migration without backup and explicit rollout plan.
