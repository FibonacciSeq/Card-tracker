# Architecture decision records

Architecture decision records (ADRs) capture decisions that shape the
repository layout, security boundaries, contracts, and customer-facing policy.
They are short records of the context, decision, and consequences; the
implementation details stay in the relevant README, runbook, or source tree.

| ID | Decision | Status |
| --- | --- | --- |
| [0001](0001-conservative-repository-layout.md) | Keep the platform at the repository root and isolate legacy and contracts | Accepted |
| [0002](0002-contracts-source-of-truth.md) | Commit and drift-check the generated API contract | Accepted |
| [0003](0003-tenant-rls-isolation.md) | Enforce tenant isolation with PostgreSQL row-level security | Accepted |
| [0004](0004-cancellation-policy.md) | Protect confirmed holds with a reason-based cancellation policy | Accepted |
| [0005](0005-password-first-customer-accounts.md) | Use password-first customer accounts with OTP verification | Accepted |

Add a new ADR when a decision changes a boundary that future contributors
would otherwise have to rediscover. Supersede an old record rather than editing
its decision in place.
