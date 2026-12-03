# 0003 — Enforce tenant isolation with PostgreSQL row-level security

- Status: Accepted
- Recorded: 2026-12-02

## Context

One API serves multiple shops. A missing query filter must not allow one shop
to read or modify another shop's stock, reservations, staff, settings, or
customer data. Application-level `WHERE tenant_id = ...` clauses are necessary
but are easy to omit in a new endpoint or worker.

## Decision

- Every tenant-owned row carries `tenant_id`.
- PostgreSQL row-level security is enabled and forced on tenant tables.
- Tenant context is a transaction-local `app.tenant_id` setting. It is set for
  public shop requests, staff requests, workers, and the demo seed, and is
  re-applied after commits.
- Compose runs migrations as the schema owner and runs the API and workers as a
  separate non-owner, non-superuser role.
- Workers iterate per tenant so the same RLS context applies in background
  jobs.
- Customer-scoped tables such as `push_tokens`, `customer_audit_events`,
  `wishlist_items`, and customer-readable `notifications` have their own
  policies.

## Consequences

- SQLite remains fast for local tests, but it cannot prove RLS or row-locking
  behaviour; the PostgreSQL-only suite is the isolation gate.
- New tenant-owned tables need an RLS policy and migration coverage.
- Compose and production must use the non-owner application role; running the
  API as the schema owner would bypass the intended boundary.
- Tenant isolation remains defence in depth: application filters still exist,
  and RLS catches missing or incorrect filters.

See [`docs/architecture.md`](../architecture.md#tenancy-and-security-boundaries)
and the backend migration/tests.
