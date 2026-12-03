# 0001 — Conservative repository layout

- Status: Accepted
- Recorded: 2026-12-02

## Context

The repository contains a frozen Tkinter desktop app, a FastAPI backend, a
React admin app, an Expo mobile app, and a shared API contract. The code was
originally organized with the desktop app at the repository root and the
platform clients and contract spread across root-level directories.

A full `apps/` + `packages/` monorepo restructure with npm workspaces would
touch every toolchain, every CI path, and every local command. That is a large
change for a codebase that is still moving toward a pilot, and it would make it
harder to compare current behaviour with the previous release.

## Decision

Use a conservative layout:

- Keep `backend/`, `admin/`, and `mobile/` at the repository root.
- Move the legacy desktop app, its packaging, tests, schema, and scripts into
  `legacy/`.
- Move the committed OpenAPI snapshot and generated TypeScript types into
  `contracts/`.
- Do not introduce `apps/`/`packages/` or npm workspaces in this pass.
- Keep the existing root `Makefile` targets working by delegating legacy
  targets into `legacy/`.
- Defer a shared `infra/` directory until deployment work needs a common home.

## Consequences

- Most platform code keeps its existing paths, so CI and local commands change
  only where the legacy app or contract is involved.
- The legacy app is visibly separate and can be frozen without implying that
  its tooling applies to the platform.
- The repository does not yet have a single workspace toolchain; contributors
  run component commands from the repository root or the component directory.
- A later monorepo migration remains possible, but it is a separate decision
  with its own risk and validation cost.

See [`docs/architecture.md`](../architecture.md) for the resulting layout.
