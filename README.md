# Card-tracker

[![Backend](https://github.com/FibonacciSeq/Card-tracker/actions/workflows/backend.yml/badge.svg)](https://github.com/FibonacciSeq/Card-tracker/actions/workflows/backend.yml)
[![Admin](https://github.com/FibonacciSeq/Card-tracker/actions/workflows/admin.yml/badge.svg)](https://github.com/FibonacciSeq/Card-tracker/actions/workflows/admin.yml)
[![Mobile](https://github.com/FibonacciSeq/Card-tracker/actions/workflows/mobile.yml/badge.svg)](https://github.com/FibonacciSeq/Card-tracker/actions/workflows/mobile.yml)

Multi-vendor platform for Magic: The Gathering card shops:

- `backend/` — FastAPI API for storefronts, stock, reservations, accounts, and
  background workers.
- `admin/` — Vite/React owner dashboard for stock, reservations, requests, and
  settings.
- `mobile/` — Expo customer app with guest browsing plus optional password
  accounts (OTP verification/reset) and cross-device data.
- `contracts/` — committed OpenAPI snapshot and generated TypeScript types
  shared by the admin and mobile apps.

The original Tkinter/SQL Server desktop application is frozen under `legacy/`.
It receives critical fixes only; new features belong in the platform.

## Quick start

Run each block in its own terminal, starting from the repository root:

```bash
# API plus notification/expiry workers (SQLite for local development)
make dev-api

# Vendor web admin (second terminal)
cd admin
npm install
npm run dev

# Customer mobile app (third terminal)
cd mobile
npm install
npm start
```

PostgreSQL/Compose, migrations, the non-owner app role, notification delivery,
and the API surface are documented in [`backend/README.md`](backend/README.md).
The admin screens, security headers, client logging, and Playwright suite are
documented in [`admin/README.md`](admin/README.md). The customer app setup,
API URL, guest flow, and current scope are documented in
[`mobile/README.md`](mobile/README.md).

## Repository layout

```text
backend/       FastAPI platform API, Alembic migrations, workers, tests
admin/         Vendor web admin (Vite/React/TypeScript)
mobile/        Customer app (Expo/React Native)
contracts/     OpenAPI snapshot and generated TypeScript types
legacy/        Frozen Tkinter/SQL Server desktop app
docs/          Architecture, decisions, roadmap, ADRs, and runbooks
scripts/       Platform development scripts
```

## Quality gates

The platform checks are split by component:

```bash
make test-backend          # Backend pytest (SQLite)
make coverage-backend      # Backend pytest with 100% coverage gate (SQLite)
make test-backend-postgres # Backend PostgreSQL, RLS, and locking checks
make audit-backend         # Backend dependency audit (pip-audit)
make test-admin            # Admin lint, types, Vitest, build, Playwright
make test-mobile           # Mobile lint, types, Vitest, web export
make contracts-check       # Regenerate and verify the API contract
make docs-check            # Verify relative Markdown links
make test-all              # Full matrix, including legacy and SQL Server
```

The legacy desktop checks are available through the root `Makefile` and are
documented in [`legacy/README.md`](legacy/README.md).

## Documentation

- [`STATUS.md`](STATUS.md) — current implementation state and validation matrix
- [`CHANGELOG.md`](CHANGELOG.md) — implemented changes and dated validation logs
- [`docs/README.md`](docs/README.md) — documentation index
- [`docs/architecture.md`](docs/architecture.md) — system boundaries and runtime
  topology
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — forward-looking work
- [`docs/adr/`](docs/adr/README.md) — architecture decision records
- [`docs/runbooks/`](docs/runbooks/README.md) — local development, deployment,
  and legacy SQL Server operation
- [`docs/customer-accounts.md`](docs/customer-accounts.md) — customer account
  and identity design
- [`docs/product-decisions.md`](docs/product-decisions.md) — product policy and
  decision record
- [`contracts/README.md`](contracts/README.md) — API contract generation and
  drift checks
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — contribution workflow and quality gates
- [`SECURITY.md`](SECURITY.md) — vulnerability reporting and data handling

## Legacy desktop app

The original single-shop Tkinter apps remain available for the legacy workflow:

```bash
make run-owner      # manage stock and orders
make run-customer   # browse the market and submit an order
make run            # original combined collection app
```

See [`legacy/README.md`](legacy/README.md) for legacy setup, SQL Server schema,
usage, and development notes.

## License

All rights reserved; see [LICENSE](LICENSE). The old desktop app in `legacy/` stays
under the [MIT License](legacy/LICENSE).
