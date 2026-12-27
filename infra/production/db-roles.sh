#!/bin/sh
# Creates or refreshes the restricted runtime role with the reviewed grant
# template (docs/security-runtime-grants.sql), then sets its password.
# Run from the repository root on the server after EVERY migration:
#   sh infra/production/db-roles.sh
# (update.sh does this for you.) Reads RUNTIME_DB_PASSWORD from
# infra/production/.env (or $ENV_FILE). Never prints it.
#
# Refresh: grants name tables and columns one by one, so tables added by a later
# migration are unusable until this runs again. The old role is dropped and the
# unchanged template recreates it in ONE transaction. If the template refuses
# (for example a table missing from its manifest), everything rolls back and the
# role that was working keeps working.
set -eu
cd "$(dirname "$0")/../.."
ENV_FILE=${ENV_FILE:-infra/production/.env}
export COMPOSE_FILE=${COMPOSE_FILE:-infra/production/compose.yaml}
COMPOSE="docker compose --env-file $ENV_FILE"
PSQL="$COMPOSE exec -T db psql -X -q -v ON_ERROR_STOP=1 -U mu_admin -d mu"

RUNTIME_DB_PASSWORD=$(sed -n 's/^RUNTIME_DB_PASSWORD=//p' "$ENV_FILE")
[ -n "$RUNTIME_DB_PASSWORD" ] || { echo "RUNTIME_DB_PASSWORD missing in $ENV_FILE" >&2; exit 1; }
case "$RUNTIME_DB_PASSWORD" in
  *\'*|*\\*) echo "RUNTIME_DB_PASSWORD must not contain quotes or backslashes" >&2; exit 1;;
esac

EXISTS=$($PSQL -tAc "SELECT count(*) FROM pg_roles WHERE rolname = 'mu_runtime'" | tr -d '\r')
{
  # The template's own BEGIN only warns inside this open transaction; its COMMIT
  # then commits the drop and the new grants together.
  [ "$EXISTS" = 0 ] || printf 'BEGIN;\nDROP OWNED BY mu_runtime;\nDROP ROLE mu_runtime;\n'
  cat docs/security-runtime-grants.sql
} | $PSQL -v database_name=mu -v runtime_role=mu_runtime -v migration_role=mu_migrator \
      -v operator_role=mu_admin -v reviewed_policy=2026-10-12-column-grants-v1 >/dev/null

# The statement travels on stdin only, so the password never appears in process arguments.
printf "ALTER ROLE mu_runtime PASSWORD '%s';\n" "$RUNTIME_DB_PASSWORD" | $PSQL >/dev/null

if [ "$EXISTS" = 0 ]; then
  echo "mu_runtime created with reviewed grants."
else
  # Connections opened by the replaced role have no rights any more; close them so
  # the backend reconnects as the new role.
  $PSQL -tAc "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = 'mu' AND usesysid NOT IN (SELECT oid FROM pg_roles)" >/dev/null
  echo "mu_runtime refreshed with reviewed grants."
fi
