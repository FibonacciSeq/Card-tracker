# Legacy SQL Server operation

This runbook covers the frozen desktop app's SQL Server schema. It is separate
from the platform's PostgreSQL deployment. Run the commands from `legacy/`
unless noted.

## Disposable E2E check

From the repository root:

```bash
make test-sqlserver
```

This delegates to `legacy/scripts/test_sqlserver.sh`. Without Docker/Compose it
prints a skip message and exits successfully; CI sets
`CARDTRACKER_REQUIRE_SQLSERVER=1` so the skip becomes a failure there. The
script starts the Compose service, applies all numbered scripts, runs
`database/tests/01_end_to_end.sql`, and tears the container down via a trap.

Manual equivalent:

```bash
cd legacy
docker compose -f docker-compose.test.yml up -d --wait

export MSSQL_HOST=localhost
export MSSQL_USER=sa
export MSSQL_PASSWORD='CardTracker!Test123'
export MSSQL_DB=CardTracker
export MSSQL_CONTAINER=cardtracker-sqlserver-test

for sql in database/0*.sql database/1[0-2]_*.sql; do
  ./database/run.sh "$sql"
done
./database/run.sh database/tests/01_end_to_end.sql

docker compose -f docker-compose.test.yml down -v
```

The numbered scripts are idempotent and safe to re-run. `12_agent_job.sql`
needs its `@PythonExe` and `@ProjectDir` paths edited for the host before the
Agent job is created.

## Health queries

```sql
SELECT * FROM inv.vw_StockOnHand WHERE QuantityAvailable > 0;
SELECT * FROM sales.vw_OpenDemand ORDER BY PlacedUtc;
SELECT * FROM purchasing.vw_RestockSuggestion
WHERE QuantityToOrder > 0
ORDER BY QuantityToOrder DESC;

SELECT * FROM etl.vw_RecentLoads;
SELECT le.SourceRowNo, le.ErrorMessage, le.RawData
FROM etl.LoadError le
WHERE le.LoadRunId = (SELECT MAX(LoadRunId) FROM etl.LoadRun);
```

## Operating rules

- Never set `inv.Stock.Quantity` directly. Use `inv.usp_AdjustStock` so every
  change writes a movement row in the same transaction.
- Allocated/reserved stock cannot be reduced below the allocated quantity. Do
  not bypass that check.
- `sales.usp_AllocateStock` reserves oldest open orders first and consumes the
  worst acceptable condition before better copies.
- Credentials come from `CARDTRACKER_MSSQL_*` environment variables, never
  command-line arguments. Use Windows authentication where possible; do not
  trust a self-signed certificate in production.
- Keep `.env` out of git. The repository provides `.env.example` only.

## Scheduled imports

The Agent job refreshes Scryfall catalog data and imports spreadsheets from the
drop folder daily at 04:00.

- Accepted spreadsheet formats: `.xlsx`, `.xlsm`, `.csv`, `.tsv`.
- Processed files move to `archive/`; unreadable files move to `failed/`.
- `--mode DELTA` (default) adds quantities as a purchase. `--mode ABSOLUTE`
  replaces the stock level for a stocktake.
- Unresolved rows land in `etl.LoadError` with their source row number and raw
  data.

Check `etl.vw_RecentLoads` after each scheduled run.

## Search caveat

SQL Server Full-Text Search is optional and is absent from the standard Docker
image. Without it, free-text catalog search falls back to `LIKE '%term%'`,
which is much slower than the legacy SQLite FTS5 index. Run
`13_fulltext_optional.sql` on instances that have the feature. The recommended
split is SQL Server for stock/orders/restocking and the local SQLite index for
card search.

See [`legacy/database/README.md`](../../legacy/database/README.md) for the full
schema reference and [`legacy/README.md`](../../legacy/README.md) for desktop
app setup.
