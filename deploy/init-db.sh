#!/bin/sh
# Runs once, when the database server is created. The API uses a role that does not
# own the tables, so PostgreSQL keeps each shop's rows apart.
set -eu
psql -v ON_ERROR_STOP=1 -v app_password="$DB_APP_PASSWORD" -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
CREATE ROLE cardtracker_app LOGIN PASSWORD :'app_password';
SQL
