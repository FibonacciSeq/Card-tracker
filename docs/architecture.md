# Architecture

This document describes the system boundaries, repository layout, and runtime
topology of the Card Tracker platform. It complements the current
[`STATUS.md`](../STATUS.md), the forward-looking
[`ROADMAP.md`](ROADMAP.md), and the decision records in [`adr/`](adr/README.md).

## Goals and boundaries

- One multi-tenant cloud API serves many shops.
- The admin app is a static single-page application with no second backend.
- The mobile app is a native Expo client with a web build for previews and
  deep-link fallbacks.
- The API is the source of truth for platform behaviour and the API contract.
- The original Tkinter/SQL Server desktop app remains available under
  `legacy/` for the single-shop workflow. It is frozen, has its own database,
  and is not part of the platform deployment.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `backend/` | FastAPI service, Alembic migrations, workers, Scryfall importer, demo seed, backend tests, and app-local Docker/Compose files |
| `admin/` | Vite + React 19 + TypeScript owner/staff dashboard |
| `mobile/` | Expo + React Native + TypeScript customer app |
| `contracts/` | Committed OpenAPI snapshot and generated TypeScript types shared by the clients |
| `docs/` | Product decisions, account design, architecture, roadmap, ADRs, and runbooks |
| `legacy/` | Frozen Tkinter desktop app, its SQL Server schema, packaging, tests, and legacy tooling |
| `.github/` | CI workflows, composite actions, Dependabot, and issue/PR templates |

The root `Makefile` keeps the existing legacy target names as delegating
aliases and adds platform/contract commands. The repository is intentionally
not split into `apps/` and `packages/` yet; see
[ADR 0001](adr/0001-conservative-repository-layout.md).

## Runtime topology

```text
                    +---------------------------+
                    |  Admin web (static SPA)   |
                    +-------------+-------------+
                                  |
                                  | HTTPS, staff JWT
                                  v
+-------------------+   +---------+---------+   +----------------------+
| Mobile customer   |-->| FastAPI backend   |-->| PostgreSQL           |
| app (Expo)        |   | API + workers     |   | tenant RLS, outbox   |
+-------------------+   +---------+---------+   +----------------------+
                                  |
                                  | notifications / push / OTP
                                  v
                    +---------------------------+
                    | SMTP and push providers   |
                    +---------------------------+

+---------------------------+        +------------------------------+
| Legacy Tkinter app        |        | Legacy SQL Server schema     |
| (local SQLite mirror)     |        | (optional multi-user shop)   |
+---------------------------+        +------------------------------+
```

The platform and legacy stacks do not share application databases or
credentials. The legacy app can use its local SQLite database without any
server setup, or point at its own SQL Server deployment.

## Backend

`backend/app/main.py` creates the FastAPI application and mounts the API
routers:

- `app/api/public.py` — storefronts, stock search, reservations, restock
  alerts, special orders, and public customer flows.
- `app/api/staff/` — staff routes split by area: authentication, notifications,
  team/audit, catalog search, stock, reservations, card requests, dashboard,
  and settings.
- `app/api/account.py` — customer signup, password login/reset, `/v1/me`,
  sessions, profile, wishlist, favorite shops, notifications, and push tokens.

Supporting modules:

- `app/models.py` and `app/schemas.py` — SQLAlchemy models and Pydantic
  request/response schemas.
- `app/services/` — domain logic such as reservations, stock archiving and CSV
  import, pricing, search, accounts, notifications, push, wishlist, and
  reliability.
- `app/workers/` — expiry, notification outbox, and nightly Scryfall pricing
  workers.
- `alembic/` — schema migrations, including tenant RLS policies.
- `app/cli/` — Scryfall catalog import and demo-shop seed commands.

PostgreSQL is the production database. SQLite keeps local tests and the
default development setup fast; the PostgreSQL-only suite exercises RLS, row
locking, and last-copy races.

## Tenancy and security boundaries

- Every tenant-owned row carries `tenant_id`.
- PostgreSQL RLS is enabled and forced. The transaction-local `app.tenant_id`
  setting is set for public shop requests, staff requests, workers, and the
  demo seed, and is re-applied after commits.
- Compose runs migrations as the schema owner. The API and workers run as a
  separate non-owner, non-superuser role.
- Staff actions use a staff JWT and shop membership/role checks. Customer
  actions use a customer access token and the global customer account model.
- Guest flows use signed/derived tokens and idempotency keys rather than
  storing raw guest secrets.
- Account OTP codes are derived with HMAC, never stored or logged in plaintext.
- Customer-scoped tables such as `push_tokens`, `customer_audit_events`,
  `wishlist_items`, and customer-readable `notifications` have their own RLS
  policies.

See [ADR 0003](adr/0003-tenant-rls-isolation.md) for the isolation decision.

## API contract and clients

The contract flow is deterministic:

```text
backend/scripts/dump_openapi.py
        |
        v
contracts/openapi.json
        |
        v
openapi-typescript -> contracts/schema.d.ts
        |
        +--> admin/src/api/types.ts
        +--> mobile/src/api/types.ts
```

The generated OpenAPI file and TypeScript types are committed. CI regenerates
both and fails if either changes. This prevents the admin and mobile clients
from drifting from the backend schema; see
[ADR 0002](adr/0002-contracts-source-of-truth.md) and
[`contracts/README.md`](../contracts/README.md).

## Admin

`admin/` is a Vite + React 19 + TypeScript SPA using TanStack Query. It has no
server-side rendering and no second backend. Static hosting must serve the
security headers in `admin/public/_headers`; Vite only applies them in
development and preview. Playwright covers sign-in, stock, reservations,
notifications, card thumbnails, and archive flows.

## Mobile

`mobile/` is an Expo SDK 58 + React Native + TypeScript app using Expo Router
and TanStack Query. The customer app requires a password sign-in before shop,
cart, hold, or account screens open. Signed-in top-level sections use a
persistent bottom tab bar for Home, Favorites, Wishlist, Restock alerts, Special
orders, and Account; detail, checkout, scanner, request-detail, and
notification-log screens stay on the root stack above the tabs. Session
persistence, refresh-token rotation, guest-row claiming, offline read caching,
push registration, deep links, notification preferences, the delivery log, and
wishlists are implemented. Writes still require a live API request.

## Notifications

Transactional notifications use an outbox with retry/backoff and per-tenant RLS
iteration. The notification worker drains:

- Account-security OTP email for signup verification, password reset, and email
  change.
- Push delivery for signed-in customers who opt in. The request or job that
  queues a push also sends it, right after its response or commit, so the worker
  only picks up retries, pushes held for quiet hours, and anything missed.

Business-event updates are in-app rows in the customer feed, plus push when
allowed. Owners and staff get a per-user inbox in the admin app. Business
events do not send email. The `none` notification backend leaves queued mail
untouched instead of dropping it.

## CI and quality gates

CI runs six workflows: `legacy.yml`, `backend.yml`, `admin.yml`, `mobile.yml`,
`contracts.yml`, and `docs.yml`.

- Legacy runs Ruff, formatting, mypy, Bandit, pytest with the 100% coverage
  gate, and a disposable SQL Server E2E job.
- Backend runs SQLite and PostgreSQL coverage, a `pip-audit` dependency check,
  the migration round trip, and assertions that every protected table has RLS
  enabled, RLS forced, and at least one policy.
- Admin runs unit coverage, build, and Playwright.
- Mobile runs unit coverage, lint, typecheck, and the production web export.
- Contracts regenerates the OpenAPI snapshot and TypeScript types and fails if
  either generated file changes.
- Docs checks that relative Markdown links resolve.

The root `Makefile` exposes the same component checks for local use; see
[`STATUS.md`](../STATUS.md) and the
[local development runbook](runbooks/local-development.md).

## Deployment shape

- Backend `Dockerfile` and Compose files stay app-local in `backend/`.
- The admin app builds to static assets; the host must serve CSP and security
  headers.
- The mobile app uses EAS or the Expo toolchain for native builds and has a
  production web export for previews/links.
- Contracts CI is separate from runtime deployment.
- A shared `infra/` directory is deliberately deferred until deployment work
  needs a common home; see
  [ADR 0001](adr/0001-conservative-repository-layout.md).

## Legacy boundary

`legacy/` contains the original Tkinter desktop shop and its SQL Server
schema. It has its own `pyproject.toml`, tests, requirements, tox
configuration, Docker Compose test file, and README. Root Make targets delegate
into `legacy/` for compatibility. Changes to it are limited to critical fixes;
new features belong in `backend/`, `admin/`, or `mobile/`.

See [`legacy/README.md`](../legacy/README.md) for its setup and operation.
