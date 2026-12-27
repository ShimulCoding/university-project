#!/bin/bash
# Runs DB-backed backend verification suites against a throwaway PostgreSQL that
# follows the project's isolated fixture rules (mu_scale_* databases, paired
# _runtime and _migration roles, loopback only, reviewed runtime grants). Every
# suite gets its own database, so they run side by side without disturbing each
# other. Everything runs in containers: no .env file, owner database or host
# Node is involved.
#   bash scripts/production/verify-backend-suites.sh [suite ...]
# A suite is a script in backend/scripts, or a node:test file such as
# direct-payments/payments.test.
# Env: SCRIPTS_DIR (other scripts folder), PG_LOG_ON_FAIL=1 (print database errors),
#      SUITE_JOBS (suites at a time, default 3), LOG_DIR (keep full logs there).
set -euo pipefail
cd "$(dirname "$0")/../.."
docker info >/dev/null 2>&1 || systemctl start containerd.service docker.service
[ $# -gt 0 ] || set -- verify-concurrent-signup verify-concurrent-refresh verify-registration-authority verify-student-roster verify-student-tools verify-project-audit verify-event-workspaces \
  direct-payments/{schema,vendors,requests,payments,cash-advances,closing,public}.test

PG=mu-verify-pg
PG_IMAGE=postgres@sha256:5264710be20f409750ac6dc4e5706dcef929c87e241605463f0f9aefa932a8d9
STAMP=$(date +%s)
WORK=$(mktemp -d /tmp/mu-suites.XXXXXX)
LOGS=${LOG_DIR:-$WORK}; mkdir -p "$LOGS"
# This run's own image names: Docker drops an image as soon as another build takes over its name.
MIGRATOR="mu-migrator:suites-$STAMP-$$" BUILDER="mu-backend-builder:suites-$STAMP-$$"
cleanup() { docker rm -f -v "$PG" >/dev/null 2>&1 || true; docker rmi "$MIGRATOR" "$BUILDER" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
docker rm -f -v "$PG" >/dev/null 2>&1 || true

docker run -d --name "$PG" -e POSTGRES_USER=mu_verify_admin -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" "$PG_IMAGE" \
  -c max_connections=200 >/dev/null
docker build -q -f infra/production/backend.Dockerfile --target migrator -t "$MIGRATOR" . >/dev/null
docker build -q -f infra/production/backend.Dockerfile --target builder -t "$BUILDER" . >/dev/null
# The image restarts PostgreSQL once after initialising; wait for the final server.
for _ in $(seq 1 60); do docker logs "$PG" 2>&1 | grep -q "init process complete" && docker exec "$PG" pg_isready -q -U mu_verify_admin -d postgres && break; sleep 1; done
admin() { docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U mu_verify_admin "$@"; }

run_suite() { # index suite
  local db="mu_scale_s$1_$STAMP" mig rt test=""
  [[ $2 != *.test ]] || test="--test"
  mig=$(openssl rand -hex 24); rt=$(openssl rand -hex 24)
  printf "CREATE ROLE %s_migration LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '%s';\nCREATE DATABASE %s OWNER %s_migration;\nREVOKE CREATE, TEMPORARY ON DATABASE %s FROM PUBLIC;\n" \
    "$db" "$mig" "$db" "$db" "$db" | admin -d postgres
  docker run --rm --network "container:$PG" -e DATABASE_URL="postgresql://${db}_migration:${mig}@127.0.0.1:5432/${db}" "$MIGRATOR" >/dev/null
  admin -d "$db" -v database_name="$db" -v runtime_role="${db}_runtime" -v migration_role="${db}_migration" \
    -v operator_role=mu_verify_admin -v reviewed_policy=2026-10-12-column-grants-v1 < docs/security-runtime-grants.sql >/dev/null
  printf "ALTER ROLE %s_runtime PASSWORD '%s';\n" "$db" "$rt" | admin -d "$db" >/dev/null
  # The live server creates the role catalog at startup; this suite expects it.
  # The others start from an empty catalog on purpose (first sign-ups on a new site).
  if [ "$2" = verify-event-workspaces ] || [[ $2 == *.test ]]; then
    printf 'INSERT INTO "Role" (id, code, name, "isSystem", "updatedAt") SELECT %s || code, code::"RoleCode", code, true, now() FROM unnest(enum_range(NULL::"RoleCode")::text[]) AS code;\n' "'catalog-'" | admin -d "$db"
  fi
  docker run --rm --network "container:$PG" -w /app/backend \
    -v "${SCRIPTS_DIR:-$PWD/backend/scripts}:/app/backend/scripts:ro" --tmpfs /tmp/uploads \
    -e NODE_ENV=test -e PORT=4000 -e FRONTEND_URL=http://localhost:3000 -e UPLOADS_ROOT=/tmp/uploads \
    -e DATABASE_URL="postgresql://${db}_runtime:${rt}@127.0.0.1:5432/${db}" \
    -e VERIFY_FIXTURE_DATABASE_URL="postgresql://${db}_migration:${mig}@127.0.0.1:5432/${db}" \
    -e VERIFY_ISOLATED_RUNTIME=true \
    -e JWT_ACCESS_SECRET="$(openssl rand -hex 32)" -e JWT_REFRESH_SECRET="$(openssl rand -hex 32)" \
    -e MFA_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
    --entrypoint /usr/local/bin/node "$BUILDER" /app/node_modules/tsx/dist/cli.mjs $test "scripts/$2.ts"
}

index=0
for suite in "$@"; do
  while [ "$(jobs -rp | wc -l)" -ge "${SUITE_JOBS:-3}" ]; do wait -n || true; done
  index=$((index + 1)) name=${suite//\//-}
  ( if run_suite "$index" "$suite" > "$LOGS/$name.log" 2>&1; then echo ok; else echo failed; fi > "$WORK/$name.result" ) &
done
wait

status=0
for suite in "$@"; do
  name=${suite//\//-} log="$LOGS/${suite//\//-}.log"
  if [ "$(cat "$WORK/$name.result")" = ok ]; then
    echo "PASS $suite: $(grep -E "passed|^[^a-z]*pass [0-9]+$" "$log" | tail -1)"
  else
    status=1; echo "FAIL $suite"
    if [ "${GITHUB_ACTIONS:-}" = true ]; then echo "::error title=Backend suites::$suite"; fi
    grep -vE '^\{"event":"http.request"|^\s*$' "$log" | tail -${FAIL_LINES:-15}
  fi
done
if [ "$status" -ne 0 ] && [ "${PG_LOG_ON_FAIL:-0}" = 1 ]; then docker logs "$PG" 2>&1 | grep -E "ERROR|DETAIL|STATEMENT" | cut -c1-260 | head -40; fi
[ "$status" -eq 0 ] && echo "SUITES PASS" || echo "SUITES FAIL"
exit "$status"
