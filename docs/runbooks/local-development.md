# Local development runbook

This runbook covers the normal development loop from the repository root.
Component READMEs provide deeper feature and configuration details.

## Prerequisites

- Python 3.12+ for the platform backend (3.10–3.14 is supported by the legacy
  app).
- Node 22 and npm for `admin/` and `mobile/`.
- Docker is optional. It is needed for the SQL Server E2E check and for the
  portable PostgreSQL test server only if a local PostgreSQL install is not
  available.
- Tkinter for the legacy desktop app (`sudo apt install python3-tk` on
  Debian/Ubuntu).

## Bootstrap

```bash
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate

make install-backend             # editable backend + dev dependencies

cd admin && npm install && cd ..
cd mobile && npm install && cd ..

cd legacy
pip install -r requirements-dev.txt
cd ..

pre-commit install
```

The root `Makefile` prefers `.venv/bin/python`, so commands work even when the
shell has not activated the virtualenv. `legacy/requirements-dev.txt` uses
`-e .[dev]`; run it from `legacy/` so pip installs that package, not the repo
root.

## Run the API and workers

```bash
make dev-api
```

This applies Alembic migrations, starts the notification and expiry workers in
the background, and runs Uvicorn on `127.0.0.1:8000`. Interactive docs are at
`http://127.0.0.1:8000/docs`.

Seed a demo shop if the database is empty:

```bash
cd backend
../.venv/bin/python -m app.cli.seed_demo \
  --slug bolt-shop \
  --name "Bolt Shop" \
  --email owner@example.com \
  --password secret-password
```

The development/test OTP response includes `debug_code`, so account signup,
password reset, and email change can be completed without SMTP. Production
never returns it. OTP email is drained by the notification worker; if you start
Uvicorn manually, start that worker too from `backend/`:

```bash
../.venv/bin/python -m app.workers.notifications
```

Stock CSV imports match the global card catalog by set code and collector
number. Load Scryfall bulk data before importing shop stock:

```bash
cd backend
../.venv/bin/python -m app.cli.import_scryfall
```

## Run the clients

From the repository root:

```bash
make dev-admin     # Vite dev server on http://127.0.0.1:5173
make dev-mobile    # Expo start; press i/a or scan the QR code
make run-owner     # legacy owner app
make run-customer  # legacy customer app
make run           # original combined legacy collection app
```

The admin Vite server proxies `/v1` to the API on port 8000, so no CORS setup
is needed. The mobile app derives the API host from the Expo dev-server address
and assumes port 8000. Override it with `EXPO_PUBLIC_API_BASE_URL` in
`mobile/.env.local` when the API is elsewhere. Use `--host 0.0.0.0` when running
the API manually for a physical phone.

## Regenerate the API contract

```bash
make contracts        # OpenAPI snapshot + TypeScript types
make contracts-check  # regenerate, then fail on generated-file drift
```

Do not edit `contracts/openapi.json` or `contracts/schema.d.ts` by hand. See
[`contracts/README.md`](../../contracts/README.md).

## Checks

| Goal | Command |
| --- | --- |
| All repository hooks | `pre-commit run --all-files` |
| Legacy desktop lint, types, tests | `make check` |
| Legacy desktop coverage | `make cov` |
| Backend SQLite suite | `make test-backend` |
| Backend PostgreSQL suite | `make test-backend-postgres` |
| Backend dependency audit | `make audit-backend` |
| Admin lint, types, coverage, build, Playwright | `make test-admin` |
| Mobile lint, types, coverage, web export | `make test-mobile` |
| API contract drift | `make contracts-check` |
| Markdown links | `make docs-check` |
| SQL Server schema/E2E | `make test-sqlserver` |
| Full local matrix | `make test-all` |

`make audit-backend` creates a temporary virtualenv so unrelated packages in the
developer environment cannot affect the result. `make test-backend-postgres`
starts the disposable local PostgreSQL server, applies both test URLs, runs the
suite, and stops the server if it started it.
Without those URLs, SQLite reports 14 PostgreSQL-only skips. With them, the
suite reports 498 passed.

## Troubleshooting

- **OTP code not visible in development:** confirm the API environment is
  `development`/`test` and that the notification worker is running.
- **Admin sign-in fails against an empty database:** run the demo seed command
  above; it creates the shop, owner, catalog cards, and stock rows.
- **Mobile cannot reach the API:** check the LAN address and set
  `EXPO_PUBLIC_API_BASE_URL`; a phone cannot reach a server bound only to
  `127.0.0.1`.
- **Legacy import fails from the repo root:** run the command from `legacy/`.
  `legacy/requirements-dev.txt` contains `-e .[dev]` and depends on that
  working directory.
- **SQL Server E2E skipped:** Docker or Compose is unavailable. The script
  skips locally by default; CI sets `CARDTRACKER_REQUIRE_SQLSERVER=1`.
