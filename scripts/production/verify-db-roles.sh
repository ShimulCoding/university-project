#!/bin/bash
# Proves infra/production/db-roles.sh on a throwaway database (about a minute):
# first run creates the restricted runtime role, later runs refresh its grants
# after a migration, and a refused refresh leaves the working role untouched.
#   bash scripts/production/verify-db-roles.sh
# Needs the mu-migrator:launch image (built here when missing).
set -uo pipefail
cd "$(dirname "$0")/../.."
docker info >/dev/null 2>&1 || systemctl start containerd.service docker.service

export COMPOSE_PROJECT_NAME=mu-roles-test
export COMPOSE_FILE=infra/production/compose.yaml
WORK=$(mktemp -d /tmp/mu-roles.XXXXXX); chmod 700 "$WORK"
export ENV_FILE="$WORK/env"
COMPOSE="docker compose --env-file $ENV_FILE"
cleanup() { $COMPOSE down -v >/dev/null 2>&1; rm -rf "$WORK"; }
trap cleanup EXIT
FAILURES=0
check() { local name=$1; shift; if "$@"; then echo "PASS $name"; else echo "FAIL $name"; FAILURES=$((FAILURES + 1)); fi; }

for key in ADMIN_DB_PASSWORD MIGRATOR_DB_PASSWORD RUNTIME_DB_PASSWORD JWT_ACCESS_SECRET JWT_REFRESH_SECRET; do
  echo "$key=$(openssl rand -hex 32)"
done > "$ENV_FILE"
{ echo "MFA_ENCRYPTION_KEY=$(openssl rand -base64 32)"; echo "SITE_ADDRESS=mu-roles.test"; } >> "$ENV_FILE"
chmod 600 "$ENV_FILE"
RUNTIME_PW=$(sed -n 's/^RUNTIME_DB_PASSWORD=//p' "$ENV_FILE")

docker image inspect mu-migrator:launch >/dev/null 2>&1 \
  || docker build -q -f infra/production/backend.Dockerfile --target migrator -t mu-migrator:launch . >/dev/null
$COMPOSE up -d db >/dev/null 2>&1
for _ in $(seq 1 60); do [ "$($COMPOSE ps --format '{{.Health}}' db 2>/dev/null)" = healthy ] && break; sleep 1; done
$COMPOSE --profile ops run --rm -T migrate >/dev/null 2>&1 || { echo "FAIL migrations"; exit 1; }

admin() { $COMPOSE exec -T db psql -X -q -tA -v ON_ERROR_STOP=1 -U mu_admin -d mu -c "$1" 2>&1 | tr -d '\r'; }
# Password login over TCP, exactly like the backend.
runtime() { $COMPOSE exec -T -e PGPASSWORD="$RUNTIME_PW" db psql -X -q -tA -v ON_ERROR_STOP=1 -h 127.0.0.1 -U mu_runtime -d mu -c "$1" 2>&1 | tr -d '\r'; }
can_read() { [ "$(runtime "SELECT count(*) FROM \"$1\"")" = 0 ]; }
denied() { local out; out=$(runtime "$1"); [[ $out == *"permission denied"* ]]; }

check "first run creates the runtime role" sh infra/production/db-roles.sh
check "runtime can read application tables" can_read Complaint
check "runtime cannot change the audit log" denied 'UPDATE "AuditLog" SET "summary" = '"'x'"
check "runtime cannot create tables" denied 'CREATE TABLE probe()'

# A table added by a later migration has no grants for mu_runtime. Reproduce that state.
admin 'REVOKE ALL ON "Complaint" FROM mu_runtime' >/dev/null
check "a table without grants is unusable before the refresh" denied 'SELECT count(*) FROM "Complaint"'
# A backend connection that is still open while the role is refreshed.
( runtime 'SELECT pg_sleep(45)' >/dev/null 2>&1 ) & SLEEPER=$!
sleep 2
check "second run refreshes the grants" sh infra/production/db-roles.sh
check "the new table is usable after the refresh" can_read Complaint
check "the audit log is still protected after the refresh" denied 'UPDATE "AuditLog" SET "summary" = '"'x'"
check "tables still cannot be created after the refresh" denied 'CREATE TABLE probe()'
no_orphans() { [ "$(admin "SELECT count(*) FROM pg_stat_activity WHERE datname = 'mu' AND usesysid NOT IN (SELECT oid FROM pg_roles)")" = 0 ]; }
check "connections of the replaced role are closed" no_orphans
wait "$SLEEPER" 2>/dev/null

# A table nobody reviewed: the refresh must refuse and keep the working role.
$COMPOSE exec -T db psql -X -q -U mu_admin -d mu -c 'SET ROLE mu_migrator; CREATE TABLE "Unreviewed" (id text PRIMARY KEY)' >/dev/null 2>&1
refused() { ! sh infra/production/db-roles.sh >/dev/null 2>&1; }
check "an unreviewed table makes the refresh refuse" refused
check "the previous role keeps working after a refusal" can_read Event

if [ "$FAILURES" -eq 0 ]; then echo "DB ROLES PASS"; else echo "DB ROLES FAIL ($FAILURES)"; exit 1; fi
