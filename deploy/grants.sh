#!/bin/sh
# Lets the API's role use the tables that migrations create. Runs after init-db.sh,
# and again by hand when the database is recreated.
set -eu
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
GRANT CONNECT ON DATABASE cardtracker TO cardtracker_app;
GRANT USAGE ON SCHEMA public TO cardtracker_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cardtracker_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO cardtracker_app;
SQL
