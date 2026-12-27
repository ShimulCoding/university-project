#!/bin/bash
# Starts one throwaway PostgreSQL on 127.0.0.1 with the current migrations and the
# reviewed runtime grants, prints its connection details as one JSON line, then
# waits. Closing its standard input (or killing it) removes everything.
# Used by scripts/verify-browser.mjs; follows the isolated fixture rules
# (mu_scale_* database, paired _runtime and _migration roles, loopback only).
set -euo pipefail
cd "$(dirname "$0")/../.."
docker info >/dev/null 2>&1 || systemctl start containerd.service docker.service >&2

PORT=${FIXTURE_DB_PORT:-15499}
PG=mu-fixture-pg
DB="mu_scale_web$(date +%s)"
MIG=$(openssl rand -hex 24); RT=$(openssl rand -hex 24)
# This run's own image name: Docker drops an image as soon as another build takes over its name.
MIGRATOR="mu-migrator:fixture-$(date +%s)-$$"
cleanup() { docker rm -f -v "$PG" >/dev/null 2>&1 || true; docker rmi "$MIGRATOR" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

docker run -d --name "$PG" -p "127.0.0.1:$PORT:5432" -e POSTGRES_USER=mu_verify_admin -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" \
  postgres@sha256:5264710be20f409750ac6dc4e5706dcef929c87e241605463f0f9aefa932a8d9 >/dev/null
docker build -q -f infra/production/backend.Dockerfile --target migrator -t "$MIGRATOR" . >/dev/null
for _ in $(seq 1 60); do docker logs "$PG" 2>&1 | grep -q "init process complete" && docker exec "$PG" pg_isready -q -U mu_verify_admin -d postgres && break; sleep 1; done
admin() { docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U mu_verify_admin "$@"; }

printf "CREATE ROLE %s_migration LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '%s';\nCREATE DATABASE %s OWNER %s_migration;\nREVOKE CREATE, TEMPORARY ON DATABASE %s FROM PUBLIC;\n" \
  "$DB" "$MIG" "$DB" "$DB" "$DB" | admin -d postgres
docker run --rm --network "container:$PG" -e DATABASE_URL="postgresql://${DB}_migration:${MIG}@127.0.0.1:5432/${DB}" "$MIGRATOR" >/dev/null
admin -d "$DB" -v database_name="$DB" -v runtime_role="${DB}_runtime" -v migration_role="${DB}_migration" \
  -v operator_role=mu_verify_admin -v reviewed_policy=2026-10-12-column-grants-v1 < docs/security-runtime-grants.sql >/dev/null
printf "ALTER ROLE %s_runtime PASSWORD '%s';\n" "$DB" "$RT" | admin -d "$DB" >/dev/null

printf '{"runtime":"postgresql://%s_runtime:%s@127.0.0.1:%s/%s","migration":"postgresql://%s_migration:%s@127.0.0.1:%s/%s"}\n' \
  "$DB" "$RT" "$PORT" "$DB" "$DB" "$MIG" "$PORT" "$DB"
cat >/dev/null   # hold the database until the caller closes our input
