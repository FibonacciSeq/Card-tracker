# Project Audit Completion

**Status:** Complete

All identified remaining work has been implemented and validated.

## Completed areas

### Mobile guest browsing

- Public storefront, shop, card, reservation, and request routes are outside the authentication guard.
- Account-only routes remain protected.
- Guest smoke tests replace the sign-in-only storefront test.

### Restock-alert management

- Repeated subscriptions do not disclose management tokens.
- New alerts use cryptographically random tokens stored only as SHA-256 hashes.
- Tokens expire after 180 days.
- Email-only public unsubscribe has been removed.
- Subscription and unsubscribe operations are rate-limited.
- Created and deleted restock alerts are recorded in the audit trail.
- Legacy HMAC links remain available only through backward-compatible validation.

### SQL Server transport

- Certificate validation is the default.
- Production rejects certificate bypass.
- Invalid environment boolean values are rejected.
- `pymssql` is rejected in favor of secure `pyodbc` ODBC connections.

### Migration-aware workers

- Compose runs migrations before API and worker startup.
- Workers verify that `alembic_version` exists.
- Workers verify that the recorded database revision matches the application Alembic head.
- Workers fail fast on missing, stale, or mismatched migrations.

### PostgreSQL isolation

- PostgreSQL isolation tests fail in GitHub Actions when required URLs are missing.
- The local PostgreSQL suite passed with tenant, RLS, migration, and locking coverage.
- The suite reached 100% coverage with 507 passing tests.

## Final validation

- Full `make test-all` matrix: **passed**
- Legacy lint, format, mypy, and tests: **363 passed**
- Legacy coverage: **363 passed, 100%**
- Mobile smoke tests: **2 passed**
- PostgreSQL backend suite: **507 passed**, **100% coverage**
- Backend SQLite suite: **493 passed**, 14 PostgreSQL-environment skips covered by PostgreSQL suite
- Admin unit tests: **31 passed**, 100% coverage
- Admin E2E: **9 passed**
- Mobile unit tests: **74 passed**, 100% coverage
- Mobile web export: **passed**
- SQL Server E2E: **21 checks passed**
- Legacy SQL Server settings/database tests: **passed**
- Backend dependency audit: **no known vulnerabilities**
- Legacy dependency audit: **no known vulnerabilities**
- Contracts generation/diff: **passed**
- Mobile lint and typecheck: **passed**
- Admin lint and typecheck: **passed**
- Docker Compose configuration: **valid**
- Markdown links: **107 validated**
