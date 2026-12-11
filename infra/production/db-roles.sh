#!/bin/sh
# Creates the restricted runtime role after migrations, using the reviewed grant
# template (docs/security-runtime-grants.sql), then sets its password.
# Run once from the repository root on the server, after the first migration:
#   sh infra/production/db-roles.sh
# Reads RUNTIME_DB_PASSWORD from infra/production/.env (or $ENV_FILE). Never prints it.
set -eu
cd "$(dirname "$0")/../.."
ENV_FILE=${ENV_FILE:-infra/production/.env}
export COMPOSE_FILE=${COMPOSE_FILE:-infra/production/compose.yaml}
COMPOSE="docker compose --env-file $ENV_FILE"

RUNTIME_DB_PASSWORD=$(sed -n 's/^RUNTIME_DB_PASSWORD=//p' "$ENV_FILE")
[ -n "$RUNTIME_DB_PASSWORD" ] || { echo "RUNTIME_DB_PASSWORD missing in $ENV_FILE" >&2; exit 1; }
case "$RUNTIME_DB_PASSWORD" in
  *\'*|*\\*) echo "RUNTIME_DB_PASSWORD must not contain quotes or backslashes" >&2; exit 1;;
esac

if $COMPOSE exec -T db psql -X -U mu_admin -d mu -tAc "SELECT 1 FROM pg_roles WHERE rolname='mu_runtime'" | grep -q 1; then
  echo "mu_runtime already exists; grants were applied earlier. Nothing to do."
  exit 0
fi

$COMPOSE exec -T db psql -X -q -v ON_ERROR_STOP=1 -U mu_admin -d mu \
  -v database_name=mu -v runtime_role=mu_runtime -v migration_role=mu_migrator \
  -v operator_role=mu_admin -v reviewed_policy=2026-10-12-column-grants-v1 \
  < docs/security-runtime-grants.sql >/dev/null

# The statement travels on stdin only, so the password never appears in process arguments.
printf "ALTER ROLE mu_runtime PASSWORD '%s';\n" "$RUNTIME_DB_PASSWORD" \
  | $COMPOSE exec -T db psql -X -q -v ON_ERROR_STOP=1 -U mu_admin -d mu >/dev/null
echo "mu_runtime created with reviewed grants."
