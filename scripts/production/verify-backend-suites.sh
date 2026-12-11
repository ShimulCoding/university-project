#!/bin/bash
# Runs DB-backed backend verification suites (default: verify-project-audit and
# verify-event-workspaces) against a throwaway PostgreSQL that follows the
# project's isolated fixture rules (mu_scale_* database, paired _runtime and
# _migration roles, loopback only, reviewed runtime grants). Everything runs in
# containers: no .env file, owner database or host Node is involved.
#   bash scripts/production/verify-backend-suites.sh [suite ...]
set -euo pipefail
cd "$(dirname "$0")/../.."
docker info >/dev/null 2>&1 || systemctl start containerd.service docker.service
SUITES=("${@:-verify-concurrent-signup verify-project-audit verify-event-workspaces}")
read -r -a SUITES <<< "${SUITES[*]}"

DB="mu_scale_launch$(date +%s)"
PG=mu-verify-pg
PG_IMAGE=postgres@sha256:5264710be20f409750ac6dc4e5706dcef929c87e241605463f0f9aefa932a8d9
OP_PW=$(openssl rand -hex 24); MIG_PW=$(openssl rand -hex 24); RT_PW=$(openssl rand -hex 24)
cleanup() { docker rm -f "$PG" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

echo "== throwaway database $DB"
docker run -d --name "$PG" -e POSTGRES_USER=mu_verify_admin -e POSTGRES_PASSWORD="$OP_PW" "$PG_IMAGE" >/dev/null
for _ in $(seq 1 60); do docker exec "$PG" pg_isready -U mu_verify_admin -d postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 2
printf "CREATE ROLE %s_migration LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '%s';\nCREATE DATABASE %s OWNER %s_migration;\nREVOKE CREATE, TEMPORARY ON DATABASE %s FROM PUBLIC;\n" \
  "$DB" "$MIG_PW" "$DB" "$DB" "$DB" | docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U mu_verify_admin -d postgres

echo "== images"
docker build -q -f infra/production/backend.Dockerfile --target migrator -t mu-migrator:launch . >/dev/null
docker build -q -f infra/production/backend.Dockerfile --target builder -t mu-backend-builder:verify . >/dev/null

echo "== migrations and reviewed runtime grants"
docker run --rm --network "container:$PG" -e DATABASE_URL="postgresql://${DB}_migration:${MIG_PW}@127.0.0.1:5432/${DB}" mu-migrator:launch >/dev/null
docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U mu_verify_admin -d "$DB" \
  -v database_name="$DB" -v runtime_role="${DB}_runtime" -v migration_role="${DB}_migration" \
  -v operator_role=mu_verify_admin -v reviewed_policy=2026-10-12-column-grants-v1 < docs/security-runtime-grants.sql >/dev/null
printf "ALTER ROLE %s_runtime PASSWORD '%s';\n" "$DB" "$RT_PW" | docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U mu_verify_admin -d "$DB" >/dev/null

status=0
for suite in "${SUITES[@]}"; do
  echo "== $suite"
  docker run --rm --network "container:$PG" -w /app/backend \
    -v "${SCRIPTS_DIR:-$PWD/backend/scripts}:/app/backend/scripts:ro" --tmpfs /tmp/uploads \
    -e NODE_ENV=test -e PORT=4000 -e FRONTEND_URL=http://localhost:3000 -e UPLOADS_ROOT=/tmp/uploads \
    -e DATABASE_URL="postgresql://${DB}_runtime:${RT_PW}@127.0.0.1:5432/${DB}" \
    -e VERIFY_FIXTURE_DATABASE_URL="postgresql://${DB}_migration:${MIG_PW}@127.0.0.1:5432/${DB}" \
    -e VERIFY_ISOLATED_RUNTIME=true \
    -e JWT_ACCESS_SECRET="$(openssl rand -hex 32)" -e JWT_REFRESH_SECRET="$(openssl rand -hex 32)" \
    -e MFA_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
    --entrypoint /usr/local/bin/node mu-backend-builder:verify /app/node_modules/tsx/dist/cli.mjs "scripts/$suite.ts" \
    || { status=$?; echo "FAIL $suite (exit $status)"; [ "${PG_LOG_ON_FAIL:-0}" = 1 ] && docker logs "$PG" 2>&1 | grep -E "ERROR|DETAIL|STATEMENT" | cut -c1-260 | head -40; }
done
[ "$status" -eq 0 ] && echo "SUITES PASS" || echo "SUITES FAIL"
exit "$status"
