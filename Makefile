.PHONY: help install dev install-backend run run-customer run-owner dev-api dev-admin dev-mobile test cov coverage \
	lint typecheck security format check test-backend coverage-backend \
	test-backend-postgres test-admin coverage-admin test-mobile coverage-mobile \
	test-sqlserver test-matrix test-all contracts contracts-check docs-check audit-backend clean refresh-db

# Prefer the project virtualenv so Make targets do not depend on the caller's
# shell having activated it. An explicit `make PYTHON=...` still wins.
PYTHON ?= $(if $(wildcard .venv/bin/python),$(CURDIR)/.venv/bin/python,python3)
RUFF ?= $(PYTHON) -m ruff
MYPY ?= $(PYTHON) -m mypy
BANDIT ?= $(PYTHON) -m bandit
TOX ?= $(PYTHON) -m tox

help:  ## Prikazi dostupne komande
	@grep -hE '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk -F':.*?## ' '{printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'

install:  ## Instaliraj legacy runtime zavisnosti
	cd legacy && $(PYTHON) -m pip install -r requirements.txt

dev:  ## Instaliraj legacy dev zavisnosti + pre-commit hookove
	cd legacy && $(PYTHON) -m pip install -r requirements-dev.txt
	$(PYTHON) -m pre_commit install

install-backend:  ## Instaliraj backend u editable rezimu (kao CI)
	$(PYTHON) -m pip install -e "backend[dev]"

run:  ## Pokreni staru kombinovanu aplikaciju (kolekcija)
	cd legacy && $(PYTHON) main.py

run-customer:  ## Pokreni kupacku aplikaciju
	cd legacy && $(PYTHON) customer_app.py

run-owner:  ## Pokreni vlasnicku aplikaciju
	cd legacy && $(PYTHON) owner_app.py

dev-api:  ## Pokreni API sa workerima (migracije + notifications + expiry)
	./scripts/dev_api.sh

dev-admin:  ## Pokreni Vite admin dev server
	cd admin && npm run dev

dev-mobile:  ## Pokreni Expo dev server
	cd mobile && npm start

test:  ## Pokreni legacy testove
	cd legacy && $(PYTHON) -m pytest

cov:  ## Legacy testovi + izvestaj o pokrivenosti (100% gate)
	cd legacy && $(PYTHON) -m pytest --cov --cov-report=term-missing

coverage: cov  ## Alias za cov

test-backend:  ## Pokreni backend testove (SQLite)
	cd backend && $(PYTHON) -m pytest

coverage-backend:  ## Backend testovi + coverage (SQLite)
	cd backend && $(PYTHON) -m pytest --cov=app --cov-branch --cov-report=term-missing

audit-backend:  ## Backend provera zavisnosti u cistom okruzenju (pip-audit)
	@tmp=$$(mktemp -d); \
	trap 'rm -rf "$$tmp"' EXIT; \
	$(PYTHON) -m virtualenv -q "$$tmp/venv"; \
	"$$tmp/venv/bin/python" -m pip install -q -e "backend[dev]"; \
	VIRTUAL_ENV= PIPAPI_PYTHON_LOCATION="$$tmp/venv/bin/python" \
		"$$tmp/venv/bin/python" -m pip_audit --skip-editable

test-backend-postgres:  ## Backend testovi + coverage nad lokalnim PostgreSQL
	./scripts/test_backend_postgres.sh

test-admin:  ## Admin lint, typecheck, unit coverage, build i Playwright E2E
	cd admin && npm audit --audit-level=high && npm run lint && npm run typecheck && npm run test:coverage && npm run build && npm run test:e2e

coverage-admin:  ## Admin logic coverage (100% gate)
	cd admin && npm run test:coverage

test-mobile:  ## Mobile lint, typecheck, unit coverage i web export
	cd mobile && npm audit --audit-level=high && npm run lint && npm run typecheck && npm run test:coverage && npm run export:web

coverage-mobile:  ## Mobile logic coverage (100% gate)
	cd mobile && npm run test:coverage

test-sqlserver:  ## SQL Server E2E (preskace se ako Docker nije dostupan)
	./legacy/scripts/test_sqlserver.sh

test-matrix:  ## Pokreni legacy testove na svim dostupnim Python verzijama
	cd legacy && $(TOX)

test-all: check coverage security audit-backend docs-check contracts-check test-backend test-backend-postgres test-admin test-mobile test-sqlserver  ## Sve provere

lint:  ## Provera formata i lint pravila (bez izmena)
	cd legacy && $(RUFF) check .
	cd legacy && $(RUFF) format --check .

typecheck:  ## Provera tipova
	cd legacy && $(MYPY) .

security:  ## Bandit + provera zavisnosti
	cd legacy && $(BANDIT) -q -c pyproject.toml -r .
	PYTHON="$(PYTHON)" ./legacy/scripts/audit_requirements.sh

format:  ## Formatiraj i sredi importe
	cd legacy && $(RUFF) check --fix .
	cd legacy && $(RUFF) format .

check: lint typecheck test  ## Sve provere koje vrti i CI

contracts:  ## Regenerisi OpenAPI snapshot i TypeScript tipove
	cd backend && $(PYTHON) scripts/dump_openapi.py > ../contracts/openapi.json
	cd admin && npm run api:types

contracts-check: contracts  ## Proveri da committed contract nije zastareo
	git diff --exit-code -- contracts/openapi.json contracts/schema.d.ts

docs-check:  ## Proveri da lokalni Markdown linkovi postoje
	$(PYTHON) scripts/check_markdown_links.py

clean:  ## Obrisi privremene fajlove
	find . -type d -name __pycache__ -prune -exec rm -rf {} +
	rm -rf .pytest_cache .ruff_cache .mypy_cache .coverage htmlcov build dist *.egg-info
	rm -rf legacy/.pytest_cache legacy/.ruff_cache legacy/.mypy_cache legacy/.coverage legacy/htmlcov legacy/build legacy/dist legacy/*.egg-info

refresh-db:  ## Ponovo preuzmi Scryfall bazu
	cd legacy && $(PYTHON) downloader.py
