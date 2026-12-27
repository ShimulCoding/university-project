#!/bin/sh
# Runs once, when the database volume is first created (postgres image entrypoint).
# Creates the schema-owning migration role and the application database. The
# runtime role is created later by db-roles.sh, after migrations, with reviewed grants.
#
# The entrypoint runs this file directly when it is executable and sources it
# otherwise (a plain git checkout), so everything happens in a subshell: neither
# the options nor the password leak into the entrypoint's own shell.
(
  set -eu
  password=$(cat /run/secrets/migrator_db_password)
  case "$password" in
    ''|*\'*|*\\*) echo "MIGRATOR_DB_PASSWORD must be set and must not contain quotes or backslashes" >&2; exit 1;;
  esac
  # The password travels on stdin only, never in process arguments.
  {
    printf "\\set migrator_password '%s'\n" "$password"
    cat <<'SQL'
CREATE ROLE mu_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  PASSWORD :'migrator_password';
CREATE DATABASE mu OWNER mu_migrator;
REVOKE CREATE, TEMPORARY ON DATABASE mu FROM PUBLIC;
SQL
  } | psql -X -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres
)
