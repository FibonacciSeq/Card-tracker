# 0002 — Commit and drift-check the generated API contract

- Status: Accepted
- Recorded: 2026-12-02

## Context

The admin and mobile clients need request and response types that match the
FastAPI backend. Hand-maintained copies drift when endpoints, fields, or
validation rules change. The backend already exposes an OpenAPI schema, and
both clients can generate TypeScript from a snapshot.

## Decision

- The backend OpenAPI document is the source of truth.
- `backend/scripts/dump_openapi.py` writes the committed snapshot to
  `contracts/openapi.json`.
- `openapi-typescript` generates `contracts/schema.d.ts` from that snapshot.
- Both generated files are committed. Contributors do not edit them by hand.
- CI regenerates both files and fails if either changes.
- Admin and mobile import the shared generated types from `contracts/`.

Use `make contracts` to regenerate and `make contracts-check` to verify that
the committed generated files are current.

## Consequences

- API changes that affect the schema must include a regenerated contract in the
  same change.
- Client type errors surface during typecheck instead of at runtime where the
  generated types are used.
- The drift check is intentionally limited to the two generated files so a
  documentation edit in `contracts/` does not fail the gate.
- The workflow adds a small generation step to CI, but avoids a second source
  of truth.

See [`contracts/README.md`](../../contracts/README.md).
