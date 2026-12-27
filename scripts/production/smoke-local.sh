#!/bin/sh
# Local smoke test of the single-server stack with throwaway secrets and data.
# Run as a Docker-capable user from the repository root (WSL on the dev machine):
#   sh scripts/production/smoke-local.sh
# Prints PASS/FAIL per check and exits non-zero if any check fails. Removes its
# database, uploads and certificate volumes afterwards (keeps the ClamAV
# signature cache volume so reruns do not re-download signatures).
set -u
cd "$(dirname "$0")/../.."
docker info >/dev/null 2>&1 || systemctl start containerd.service docker.service

SITE=mu-launch.test
export COMPOSE_PROJECT_NAME=mu-smoke
WORK=$(mktemp -d /tmp/mu-smoke.XXXXXX)
chmod 700 "$WORK"
export ENV_FILE="$WORK/env"
export SMOKE_CA_FILE="$WORK/caddy-root.crt"
: > "$SMOKE_CA_FILE"; chmod 644 "$SMOKE_CA_FILE"
# Every helper script (db-roles, first admin, backup, restore) uses the same files.
export COMPOSE_FILE="infra/production/compose.yaml:scripts/production/compose.smoke.yaml"
COMPOSE="docker compose --env-file $ENV_FILE"
CURL="curl -sk --max-time 30 --resolve $SITE:443:127.0.0.1"
FAILURES=0

exec 3>&1  # results go to fd 3 so a check's own output redirection never hides them
pass() { echo "PASS $1" >&3; }
fail() { # name; on GitHub also as an annotation, because job logs are hidden from signed-out visitors
  echo "FAIL $1" >&3; FAILURES=$((FAILURES + 1))
  if [ "${GITHUB_ACTIONS:-}" = true ]; then echo "::error title=Full stack::$1" >&3; fi
  { $COMPOSE ps -a --format '     {{.Service}}: {{.Status}}'; $COMPOSE logs --no-color --tail 8; } >&3 2>&1  # throwaway data only
}
check() {
  name=$1; shift; began=$(date +%s)
  if "$@"; then pass "$name"; else fail "$name (after $(($(date +%s) - began)) s)"; fi
}
secret() { openssl rand -hex 32; }  # same recipe as docs/production/server-setup.md
wait_healthy() { # service timeout_seconds
  i=0
  while [ "$i" -lt "$2" ]; do
    [ "$($COMPOSE ps --format '{{.Health}}' "$1" 2>/dev/null)" = healthy ] && return 0
    sleep 5; i=$((i + 5))
  done
  return 1
}
upload_count() { $COMPOSE exec -T backend sh -c 'find /var/lib/university-project/uploads -type f | wc -l' | tr -d ' \r'; }

cat > "$ENV_FILE" <<EOF
SITE_ADDRESS=$SITE
ADMIN_DB_PASSWORD=$(secret)
MIGRATOR_DB_PASSWORD=$(secret)
RUNTIME_DB_PASSWORD=$(secret)
JWT_ACCESS_SECRET=$(secret)
JWT_REFRESH_SECRET=$(secret)
MFA_ENCRYPTION_KEY=$(openssl rand -base64 32)
SMTP_HOST=smtp.mu-launch.test
SMTP_PORT=587
SMTP_USER=smoke
SMTP_PASS=$(secret)
SMTP_FROM="MU CSE Transparency <noreply@mu-launch.test>"
ALERT_URL=https://alerts.mu-launch.test/ping
EOF
chmod 600 "$ENV_FILE"

echo "== building images"
docker build -q -f infra/production/frontend.Dockerfile --build-arg NEXT_PUBLIC_API_BASE_URL=https://$SITE/api -t mu-frontend:launch . >/dev/null & FRONTEND_BUILD=$!
docker build -q -f infra/production/backend.Dockerfile --target runtime -t mu-backend:launch . >/dev/null || exit 1
docker build -q -f infra/production/backend.Dockerfile --target migrator -t mu-migrator:launch . >/dev/null || exit 1
wait "$FRONTEND_BUILD" || exit 1

echo "== database, migrations and runtime role"
$COMPOSE up -d db >/dev/null 2>&1
check "database becomes healthy" wait_healthy db 120
check "migrations apply" $COMPOSE --profile ops run -T --rm migrate >/dev/null 2>&1
check "runtime role created with reviewed grants" sh infra/production/db-roles.sh
RUNTIME_PW=$(sed -n 's/^RUNTIME_DB_PASSWORD=//p' "$ENV_FILE")
DDL=$(printf 'CREATE TABLE smoke_probe();\n' | $COMPOSE exec -T -e PGPASSWORD="$RUNTIME_PW" db psql -X -h 127.0.0.1 -U mu_runtime -d mu 2>&1)
ddl_denied() { echo "$DDL" | grep -q "permission denied"; }
check "runtime role cannot create tables" ddl_denied

echo "== full stack (first ClamAV start downloads signatures; can take minutes)"
$COMPOSE up -d >/dev/null 2>&1
check "clamav becomes healthy" wait_healthy clamav 900
# Harmless test signature: flags only the smoke-test marker string.
$COMPOSE exec -T clamav sh -c 'cat > /var/lib/clamav/mu-launch-test.ndb && chown clamav:clamav /var/lib/clamav/mu-launch-test.ndb' \
  < scripts/production/fixtures/mu-launch-test.ndb
# Real (non-cache) memory while signatures are reloaded, as after every daily update.
clam_reload_fits() {
  cid=$($COMPOSE ps -q clamav); peak=0
  $COMPOSE exec -T clamav clamdscan --reload >/dev/null 2>&1 || return 1
  i=0
  while [ "$i" -lt 60 ]; do
    now=$(docker exec "$cid" sed -n 's/^anon //p' /sys/fs/cgroup/memory.stat 2>/dev/null)
    [ -n "$now" ] && [ "$now" -gt "$peak" ] && peak=$now
    [ "$i" -gt 10 ] && $COMPOSE logs clamav 2>/dev/null | grep -q "Database correctly reloaded" && docker exec "$cid" clamdcheck.sh >/dev/null 2>&1 && break
    sleep 1; i=$((i + 1))
  done
  kills=$(docker exec "$cid" sed -n 's/^oom_kill //p' /sys/fs/cgroup/memory.events | tr -d '\r')
  echo "     clamav real memory peak $((peak / 1048576)) MiB (limit 1536); processes killed for memory: $kills" >&3
  [ "$i" -lt 60 ] && [ "$peak" -gt 0 ] && [ "$peak" -lt $((1300 * 1048576)) ] && [ "$kills" = 0 ]
}
check "ClamAV reloads signatures well inside its memory limit" clam_reload_fits
# The backend waits for clamav and Caddy for the backend, so the first start can leave some of
# them out. Try again a few times, and say why if a service still does not start.
all_started() {
  n=1
  while [ "$n" -le 3 ]; do
    if $COMPOSE up -d >"$WORK/up.log" 2>&1 && [ -n "$($COMPOSE ps -q --status running caddy)" ]; then return 0; fi
    reason=$(tail -1 "$WORK/up.log" | tr -d '\r')
    echo "     start $n was not complete: $reason" >&3
    if [ "${GITHUB_ACTIONS:-}" = true ]; then echo "::warning title=Full stack::start $n was not complete: $reason" >&3; fi
    sleep 10; n=$((n + 1))
  done
  return 1
}
check "every service starts" all_started
check "backend becomes healthy" wait_healthy backend 180
# Give the frontend Caddy's local root certificate (created on Caddy's first start), then restart it.
certificate_exported() {
  i=0
  while [ "$i" -lt 60 ]; do
    $COMPOSE exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > "$SMOKE_CA_FILE" 2>/dev/null
    grep -q "BEGIN CERTIFICATE" "$SMOKE_CA_FILE" && return 0
    sleep 2; i=$((i + 2))
  done
  return 1
}
check "caddy local certificate exported" certificate_exported
$COMPOSE restart frontend >/dev/null 2>&1
check "frontend becomes healthy" wait_healthy frontend 120

check "health through Caddy over HTTPS" sh -c "$CURL -o /dev/null -w '%{http_code}' https://$SITE/health | grep -qx 200"
check "home page through Caddy" sh -c "$CURL https://$SITE/ | grep -qi '<html'"
EVENTS=$($CURL https://$SITE/events)
printf "%s" "$EVENTS" > "$WORK/events.html"
events_ok() { echo "$EVENTS" | grep -qi "<html" && ! echo "$EVENTS" | grep -q "Cannot reach the backend"; }
check "server-rendered events page reaches the API" events_ok
hsts_once() { [ "$($CURL -D - -o /dev/null "https://$SITE$1" | tr -d '\r' | grep -ic '^strict-transport-security: max-age=31536000$')" = 1 ] \
  && [ "$($CURL -D - -o /dev/null "https://$SITE$1" | grep -ic '^strict-transport-security:')" = 1 ]; }
check "pages send HSTS exactly once" hsts_once /
check "the API sends HSTS exactly once" hsts_once /health
db_env_clean() { ! docker inspect --format '{{json .Config.Env}}' "$($COMPOSE ps -q db)" | grep -qE "$(sed -n 's/^\(ADMIN\|MIGRATOR\)_DB_PASSWORD=//p' "$ENV_FILE" | paste -sd'|')"; }
check "database passwords are not in the db container's environment" db_env_clean

echo "== first System Admin (before any other account exists)"
ADMIN_EMAIL="first-admin@example.test"
ADMIN_PW="Admin-$(secret | cut -c1-24)"
first_admin() { # password on stdin only, never in arguments or environment
  printf '%s\n' "$1" | $COMPOSE run --rm -T -e FIRST_ADMIN_FULL_NAME="Launch Admin" -e FIRST_ADMIN_EMAIL="$ADMIN_EMAIL" \
    backend /app/backend/dist/operator/create-first-admin-cli.js 2>&1
}
psql_admin() { $COMPOSE exec -T db psql -X -tA -U mu_admin -d mu -c "$1" | tr -d '\r'; }
OUT1=$(first_admin "$ADMIN_PW"); RC1=$?
ENROLL_CODE=$(echo "$OUT1" | sed -n 's/^Setup code: //p' | tr -d '\r')
check "first admin command succeeds" [ "$RC1" = 0 ]
code_shown() { echo "$ENROLL_CODE" | grep -Eqx "[a-f0-9]{64}"; }
check "one-time enrollment code is shown once" code_shown
no_password_shown() { ! echo "$OUT1" | grep -qF "$ADMIN_PW"; }
check "command output never shows the password" no_password_shown
OUT2=$(first_admin "$ADMIN_PW"); RC2=$?
second_refused() { [ "$RC2" != 0 ] && echo "$OUT2" | grep -qi "already"; }
check "second run refuses (accounts already exist)" second_refused
one_admin() {
  [ "$(psql_admin 'SELECT count(*) FROM "User"')" = 1 ] &&
  [ "$(psql_admin "SELECT count(*) FROM \"UserRole\" ur JOIN \"Role\" r ON r.id = ur.\"roleId\" WHERE r.code = 'SYSTEM_ADMIN' AND ur.\"revokedAt\" IS NULL")" = 1 ]
}
check "exactly one account exists and it is an active System Admin" one_admin
audited() {
  [ "$(psql_admin "SELECT count(*) FROM \"AuditLog\" WHERE action IN ('operator.first_admin_created', 'auth.mfa.enrollment_grant')")" = 2 ]
}
check "admin creation and code issue are both audited" audited
ADMIN_JAR="$WORK/admin-cookies"
LOGIN=$($CURL -c "$ADMIN_JAR" -H "Origin: https://$SITE" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PW\"}" https://$SITE/api/auth/internal-login)
enroll_required() { echo "$LOGIN" | grep -q '"mfaRequired":true' && echo "$LOGIN" | grep -q '"mode":"ENROLL"'; }
check "admin sign-in asks for MFA enrollment" enroll_required
ENROLL=$($CURL -b "$ADMIN_JAR" -c "$ADMIN_JAR" -H "Origin: https://$SITE" -H 'Content-Type: application/json' \
  -o /dev/null -w '%{http_code}' -d "{\"enrollmentCode\":\"$ENROLL_CODE\"}" https://$SITE/api/auth/mfa/start-enrollment)
check "the one-time code starts MFA enrollment" [ "$ENROLL" = 200 ]

echo "== the only System Admin lost the password and the phone"
api_post() { # path json extra curl arguments
  path=$1; body=$2; shift 2
  $CURL -H "Origin: https://$SITE" -H 'Content-Type: application/json' -d "$body" "$@" "https://$SITE/api$path"
}
REFUSED=$(printf 'nobody@example.test\n' | sh infra/production/restore-admin-access.sh 2>&1); REFUSED_RC=$?
nobody_restored() { [ "$REFUSED_RC" != 0 ] && echo "$REFUSED" | grep -q "Access not restored" && ! echo "$REFUSED" | grep -q "token="; }
check "the rescue command refuses an unknown address" nobody_restored
RESTORED=$(printf '%s\n' "$ADMIN_EMAIL" | sh infra/production/restore-admin-access.sh 2>&1)
RESET_TOKEN=$(echo "$RESTORED" | sed -n "s|.*https://$SITE/reset-password#token=\([a-f0-9]*\).*|\1|p" | tr -d '\r')
RESTORE_CODE=$(echo "$RESTORED" | sed -n 's/.*type this setup code: \([a-f0-9]*\).*/\1/p' | tr -d '\r')
both_shown() { echo "$RESET_TOKEN" | grep -Eqx "[a-f0-9]{64}" && echo "$RESTORE_CODE" | grep -Eqx "[a-f0-9]{64}"; }
check "the rescue command shows a password link and a setup code" both_shown
NEW_ADMIN_PW="Admin-$(secret | cut -c1-24)"
RESET_JSON="{\"token\":\"$RESET_TOKEN\",\"newPassword\":\"$NEW_ADMIN_PW\"}"
check "the link sets a new password" [ "$(api_post /auth/reset-password "$RESET_JSON" -o /dev/null -w '%{http_code}')" = 200 ]
old_password_refused() { [ "$(api_post /auth/internal-login "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PW\"}" -o /dev/null -w '%{http_code}')" = 401 ]; }
check "the old password no longer works" old_password_refused
back_in() {
  api_post /auth/internal-login "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$NEW_ADMIN_PW\"}" -c "$ADMIN_JAR" | grep -q '"mode":"ENROLL"' &&
  [ "$(api_post /auth/mfa/start-enrollment "{\"enrollmentCode\":\"$ENROLL_CODE\"}" -b "$ADMIN_JAR" -o /dev/null -w '%{http_code}')" = 401 ] &&
  [ "$(api_post /auth/mfa/start-enrollment "{\"enrollmentCode\":\"$RESTORE_CODE\"}" -b "$ADMIN_JAR" -o /dev/null -w '%{http_code}')" = 200 ]
}
check "the new password and the new setup code work, the old code does not" back_in

echo "== simultaneous sign-ups"
concurrent_signups() {
  docker run --rm --network "${COMPOSE_PROJECT_NAME}_private" -e SITE="$SITE" -e COUNT=20 \
    -v "$PWD/scripts/production:/s:ro" mu-backend:launch /s/concurrent-signups.mjs
}
check "20 simultaneous student sign-ups all succeed" concurrent_signups

echo "== simultaneous event registrations"
# Throwaway test events in the throwaway smoke database (local test fixture only).
make_event() { # id capacity-or-NULL
  psql_admin "INSERT INTO \"Event\" (id, title, slug, status, \"registrationOpensAt\", \"registrationClosesAt\", capacity, \"updatedAt\") VALUES ('$1', 'Smoke $1', '$1', 'PUBLISHED', now() - interval '1 hour', now() + interval '1 day', $2, now())" >/dev/null
}
CAP_EVENT=csmokecap$(date +%s)00; OPEN_EVENT=csmokeopen$(date +%s)00
make_event "$CAP_EVENT" 10; make_event "$OPEN_EVENT" NULL
concurrent_registrations() {
  docker run --rm --network "${COMPOSE_PROJECT_NAME}_private" -e SITE="$SITE" -e CAPACITY_EVENT="$CAP_EVENT" -e OPEN_EVENT="$OPEN_EVENT" \
    -v "$PWD/scripts/production:/s:ro" mu-backend:launch /s/concurrent-registrations.mjs
}
check "30 simultaneous registrations: capacity exact, no limit all accepted" concurrent_registrations
capacity_exact() { [ "$(psql_admin "SELECT count(*) FROM \"Registration\" WHERE \"eventId\" = '$CAP_EVENT'")" = 10 ]; }
check "capacity-10 event holds exactly 10 registrations" capacity_exact

echo "== student uploads and virus scanning"
JAR="$WORK/cookies"
EMAIL="smoke-$(date +%s)@example.test"
PASSWORD="Smoke-$(secret | cut -c1-20)"
REGISTER=$($CURL -c "$JAR" -H "Origin: https://$SITE" -H 'Content-Type: application/json' -o /dev/null -w '%{http_code}' \
  -d "{\"fullName\":\"Smoke Student\",\"studentId\":\"SMOKE-001\",\"batch\":\"60\",\"department\":\"CSE\",\"section\":\"A\",\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" \
  https://$SITE/api/auth/register)
check "student can register" sh -c "echo $REGISTER | grep -Eq '^20[01]$'"

printf '%%PDF-1.4\n%% smoke clean file\n1 0 obj << >> endobj\ntrailer << >>\n%%%%EOF\n' > "$WORK/clean.pdf"
printf '%%PDF-1.4\n%% MU-LAUNCH-SCAN-TEST-7f3a91\n1 0 obj << >> endobj\ntrailer << >>\n%%%%EOF\n' > "$WORK/flagged.pdf"
complaint() { # file -> HTTP status
  $CURL -b "$JAR" -H "Origin: https://$SITE" -o "$WORK/last-response" -w '%{http_code}' \
    -F 'subject=Smoke upload check' -F 'description=Automated smoke test of evidence scanning.' \
    -F "evidence=@$1;type=application/pdf" https://$SITE/api/complaints
}

BEFORE=$(upload_count)
STATUS=$(complaint "$WORK/flagged.pdf")
check "flagged upload is rejected by the scanner (422)" sh -c "[ '$STATUS' = 422 ] && [ '$(upload_count)' = '$BEFORE' ]"

$COMPOSE stop clamav >/dev/null 2>&1
STATUS=$(complaint "$WORK/clean.pdf")
check "upload while scanner is down fails closed (503, nothing stored)" sh -c "[ '$STATUS' = 503 ] && [ '$(upload_count)' = '$BEFORE' ]"
$COMPOSE start clamav >/dev/null 2>&1
wait_healthy clamav 300 >/dev/null

# Right after the scanner restarts it may still be loading or reloading signatures
# (in-place reload pauses scanning). A student gets 503 and retries; so does this check.
clean_upload_stored() {
  tries=""
  for _ in 1 2 3 4 5 6 7; do
    STATUS=$(complaint "$WORK/clean.pdf"); tries="$tries $STATUS"
    [ "$STATUS" = 503 ] || break
    sleep 10
  done
  echo "     clean upload replies:$tries" >&3
  [ "$STATUS" = 201 ] && [ "$(upload_count)" -gt "$BEFORE" ]
}
check "clean upload is accepted and stored (201, retrying busy 503 within 60 s)" clean_upload_stored

echo "== forged client address"
# Password recovery allows 30 attempts per address per 15 minutes. If Caddy passed a forged
# X-Forwarded-For through, every attempt below would look like a new address and
# never be limited. Runs after the uploads because it spends this address's budget.
forged_limited() {
  n=1
  while [ "$n" -le 31 ]; do
    code=$($CURL -H "Origin: https://$SITE" -H "X-Forwarded-For: 203.0.113.$n" -H "Content-Type: application/json" \
      -o /dev/null -w "%{http_code}" -d "{}" https://$SITE/api/auth/forgot-password)
    [ "$code" = 429 ] && return 0
    n=$((n + 1))
  done
  return 1
}
check "forged X-Forwarded-For does not bypass the per-address limit (429)" forged_limited
limited_visible() { sh infra/production/count-429.sh 1h | grep -Eq "^429 replies: [1-9]"; }
check "429 replies are counted from the backend log" limited_visible

echo "== recovery"
$COMPOSE restart >/dev/null 2>&1
recovered() {
  i=0
  while [ "$i" -lt 120 ]; do
    [ "$($CURL -o /dev/null -w '%{http_code}' https://$SITE/health)" = 200 ] && return 0
    sleep 5; i=$((i + 5))
  done
  return 1
}
check "restart of all services recovers within 120 s (not a host reboot; see alerts.md)" recovered

echo "== backup and restore drill"
age-keygen -o "$WORK/backup.key" 2>/dev/null
mkdir -p "$WORK/offsite"
printf 'BACKUP_AGE_RECIPIENT=%s\nBACKUP_REMOTE=%s\n' "$(age-keygen -y "$WORK/backup.key")" "$WORK/offsite" >> "$ENV_FILE"
upload_hashes() { $COMPOSE exec -T backend sh -c 'cd /var/lib/university-project/uploads && find . -type f -exec sha256sum {} + | sort' | tr -d '\r'; }
HASHES_BEFORE=$(upload_hashes)
ACCOUNTS_BEFORE=$(psql_admin 'SELECT count(*) FROM "User"')
check "backup completes" sh -c "bash infra/production/backup/backup.sh >/dev/null"
ARCHIVE=$(ls "$WORK"/offsite/mu-*.tar.age 2>/dev/null | head -1)
encrypted() { [ -n "$ARCHIVE" ] && head -c 22 "$ARCHIVE" | grep -q '^age-encryption.org/v1' && ! grep -aq 'PGDMP' "$ARCHIVE"; }
check "backup is encrypted at rest" encrypted
$COMPOSE down >/dev/null 2>&1
docker volume rm "${COMPOSE_PROJECT_NAME}_pgdata" "${COMPOSE_PROJECT_NAME}_uploads" >/dev/null 2>&1
check "restore into a fresh stack completes" sh -c "bash infra/production/backup/restore.sh '$ARCHIVE' '$WORK/backup.key' >/dev/null 2>&1"
wait_healthy backend 300 >/dev/null; wait_healthy frontend 120 >/dev/null
restored_accounts() { [ -n "$ACCOUNTS_BEFORE" ] && [ "$(psql_admin 'SELECT count(*) FROM "User"')" = "$ACCOUNTS_BEFORE" ]; }
check "restored database has every account" restored_accounts
STUDENT_LOGIN=$($CURL -H "Origin: https://$SITE" -H 'Content-Type: application/json' -o /dev/null -w '%{http_code}' \
  -d "{\"studentId\":\"SMOKE-001\",\"password\":\"$PASSWORD\"}" https://$SITE/api/auth/login)
check "restored student can sign in" [ "$STUDENT_LOGIN" = 200 ]
same_uploads() { [ -n "$HASHES_BEFORE" ] && [ "$(upload_hashes)" = "$HASHES_BEFORE" ]; }
check "restored uploaded files are byte-identical" same_uploads

echo "== updating the running site"
check "settings check accepts this environment" sh -c "sh infra/production/check-env.sh >/dev/null"
# What a migration that adds a table leaves behind: mu_runtime has no rights on it.
psql_admin 'REVOKE ALL ON "Complaint" FROM mu_runtime' >/dev/null
OFFSITE_BEFORE=$(ls "$WORK/offsite" | wc -l)
check "update.sh completes" sh -c "bash infra/production/update.sh >'$WORK/update.log' 2>&1"
[ "$FAILURES" -eq 0 ] || tail -5 "$WORK/update.log"
after_update() {
  [ "$(psql_admin 'SELECT count(*) FROM "User"')" = "$ACCOUNTS_BEFORE" ] && [ "$(upload_hashes)" = "$HASHES_BEFORE" ] &&
  [ "$(ls "$WORK/offsite" | wc -l)" -ge "$OFFSITE_BEFORE" ] &&
  [ "$($CURL -o /dev/null -w '%{http_code}' https://$SITE/health)" = 200 ]
}
check "accounts and files survive the update and the site is up" after_update
complaints_work() {
  rm -f "$JAR"
  $CURL -c "$JAR" -H "Origin: https://$SITE" -H 'Content-Type: application/json' -o /dev/null -d "{\"studentId\":\"SMOKE-001\",\"password\":\"$PASSWORD\"}" https://$SITE/api/auth/login
  [ "$($CURL -b "$JAR" -o /dev/null -w '%{http_code}' https://$SITE/api/complaints/mine)" = 200 ]
}
check "the update repaired the permissions the app needs" complaints_work

echo "== memory use (MiB)"
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' $($COMPOSE ps -q) 2>/dev/null

if [ "${SMOKE_KEEP:-0}" = 1 ]; then
  echo "== kept running for inspection (SMOKE_KEEP=1); env file: $ENV_FILE"
  [ "$FAILURES" -eq 0 ] && echo "SMOKE PASS" || echo "SMOKE FAIL ($FAILURES)"
  exit 0
fi

echo "== teardown"
$COMPOSE exec -T clamav rm -f /var/lib/clamav/mu-launch-test.ndb >/dev/null 2>&1
$COMPOSE down >/dev/null 2>&1
docker volume rm "${COMPOSE_PROJECT_NAME}_pgdata" "${COMPOSE_PROJECT_NAME}_uploads" \
  "${COMPOSE_PROJECT_NAME}_caddy-data" "${COMPOSE_PROJECT_NAME}_caddy-config" >/dev/null 2>&1
rm -rf "$WORK"

if [ "$FAILURES" -eq 0 ]; then echo "SMOKE PASS"; else echo "SMOKE FAIL ($FAILURES)"; exit 1; fi
