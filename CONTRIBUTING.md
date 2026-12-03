# Contributing

Thanks for helping improve Card Tracker. The repository contains the legacy
Tkinter desktop app and the multi-vendor platform (`backend/`, `admin/`, and
`mobile/`). Changes should preserve offline operation and existing local user
data for the desktop app, and keep the platform API as the single source of
truth for the web and mobile clients.

## Development setup

The legacy desktop app requires Python 3.10–3.14 and Tkinter.

```bash
git clone https://github.com/FibonacciSeq/Card-tracker.git
cd Card-tracker

python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate

cd legacy
pip install -r requirements-dev.txt
cd ..
pre-commit install
```

Make targets automatically use `.venv/bin/python` when the virtualenv exists,
so they work even if the shell has not activated it. Activating the virtualenv
is still recommended for direct `python`, `pytest`, and `tox` commands.

Run the legacy apps from `legacy/`:

```bash
cd legacy
python owner_app.py       # add stock first
python customer_app.py    # browse stock and submit an order
python main.py            # original combined collection app
```

The platform components have separate setup instructions:

- [`backend/README.md`](backend/README.md) — FastAPI API, migrations, demo seed,
  PostgreSQL/Compose, RLS, workers.
- [`admin/README.md`](admin/README.md) — Vite shop admin, Playwright, security
  headers.
- [`mobile/README.md`](mobile/README.md) — Expo customer app, API host
  resolution, guest flow, current scope.
- [`contracts/README.md`](contracts/README.md) — API contract generation and
  drift checks.
- [`docs/runbooks/local-development.md`](docs/runbooks/local-development.md) —
  shared bootstrap, commands, and troubleshooting.

## Legacy desktop app is frozen

The legacy Tkinter app (`legacy/main.py`, `legacy/customer_app.py`,
`legacy/owner_app.py`, `legacy/services/`, `legacy/ui/`, `legacy/models/`, and
`legacy/database/`) is kept as a fallback for the original single-shop
workflow. It receives critical fixes only. Do not refactor or modernize it as
part of platform work; new features belong in `backend/`, `admin/`, or
`mobile/`.

## Quality gates

Before opening a pull request, run the checks for the parts you changed. The
legacy desktop gate is:

```bash
make check          # Ruff (lint + format) + mypy + pytest
make security       # Bandit + pip-audit
```

The platform checks are:

```bash
# From the repository root
cd backend
../.venv/bin/ruff check .
../.venv/bin/ruff format --check .
../.venv/bin/mypy app tests
../.venv/bin/python -m pytest --cov=app --cov-branch --cov-report=term-missing

cd ../admin
npm audit --audit-level=high
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npm run test:e2e

cd ../mobile
npm audit --audit-level=high
npm run lint
npm run typecheck
npm run test:coverage
npm run export:web
npm run doctor
```

`make test-all` runs the full matrix from the repository root, including the
portable PostgreSQL runner and the SQL Server Docker check. CI sets
`CARDTRACKER_REQUIRE_SQLSERVER=1`, so a missing Docker runtime fails the job
instead of silently skipping it. To exercise the Python matrix locally, install
any missing interpreters first (for example,
`uv python install 3.10 3.11 3.12 3.13`) and run `make test-matrix`; tox skips
interpreters that are not installed.

The individual legacy commands are run from `legacy/`:

```bash
cd legacy
ruff check .
ruff format --check .
mypy .
pytest --cov --cov-branch --cov-report=term-missing
bandit -q -c pyproject.toml -r .
./scripts/audit_requirements.sh
```

Coverage is branch-aware with a 100% minimum for the legacy desktop modules and
the backend. Admin and mobile keep their pure logic/API-client coverage at
100%; screen flows are exercised by Playwright. Add tests for behaviour
changes, especially order-state transitions, stock reservations, contact
validation, and database migrations.

## Code guidelines

- Keep the service layer free of Tkinter imports; UI code lives under
  `legacy/ui/`.
- Never call Tk widgets or `widget.after` from a worker thread. Use
  `ui.dispatch.TkDispatcher` (it queues work onto the Tk main thread).
- Keep SQL parameterized. Static SQL fragments assembled from fixed tuples are
  the only exception; Bandit's `B608` heuristic is skipped globally for those
  reviewed cases, so a new dynamic query needs an explicit review.
- Validate and bound user input before writing it to SQLite.
- Prefer small, typed functions and explicit exception handling. Log failures
  with context instead of silently swallowing them.
- Preserve the existing local database format. Add a schema version bump and a
  migration path when changing the shop database.

## Data and generated files

Do not commit:

- `cardtracker_shop.db*` (customer contact data)
- `cardtracker_platform.db*` (platform customer data)
- `my_collection.json`, `my_collection.xlsx`
- `scryfall.db`, `scryfall_default_cards.jsonl`, `temp_scryfall_data.jsonl.gz`
- `image_cache/`
- `node_modules/`, `mobile/.expo/`, `mobile/dist/`

These paths are already in `.gitignore`. If you need sample data, use
`legacy/examples/sample_collection.json` or create synthetic fixtures in the
relevant `tests/` directory.

## Pull requests

- Keep each PR focused and describe the user-visible change.
- Include the commands you ran and note any platform-specific UI testing.
- Update the relevant README, `STATUS.md`, `CHANGELOG.md` (for implemented
  changes), or `docs/` when behaviour, setup, or commands change. API schema
  changes must include regenerated files in `contracts/`.
- Make sure CI is green. The required jobs cover the legacy desktop checks,
  backend dependency audit, backend SQLite/PostgreSQL coverage, admin unit
  coverage/build/Playwright, mobile unit coverage/lint/typecheck/web export,
  Markdown links, API contract drift, and the SQL Server Docker schema/E2E
  check.

For security issues, follow [`SECURITY.md`](SECURITY.md) instead of opening a
public issue.
