#!/bin/sh
# Copies the data from NEON_URL into this server's new, migrated, empty database.
# Nothing is written to a file, and the old database is only read.
set -euo pipefail
pg_dump "$NEON_URL" -Fc --data-only --schema=public --exclude-table=alembic_version |
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --data-only --disable-triggers --single-transaction
echo "The data is moved"
