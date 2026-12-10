#!/bin/sh
# Runs once, when the database volume is first created (postgres image entrypoint).
# Creates the schema-owning migration role and the application database. The
# runtime role is created later by db-roles.sh, after migrations, with reviewed grants.
set -eu
: "${MIGRATOR_DB_PASSWORD:?MIGRATOR_DB_PASSWORD is required}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v migrator_password="$MIGRATOR_DB_PASSWORD" <<'SQL'
CREATE ROLE mu_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  PASSWORD :'migrator_password';
CREATE DATABASE mu OWNER mu_migrator;
REVOKE CREATE, TEMPORARY ON DATABASE mu FROM PUBLIC;
SQL
