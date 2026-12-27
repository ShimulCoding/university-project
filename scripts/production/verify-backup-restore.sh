#!/bin/bash
# Fast proof of backup.sh and restore.sh failure behaviour on a throwaway stack
# (database and backend only; about two minutes). The full drill with sign-in is
# in smoke-local.sh.
#   bash scripts/production/verify-backup-restore.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
docker info >/dev/null 2>&1 || systemctl start containerd.service docker.service

export COMPOSE_PROJECT_NAME=mu-backup-test
export COMPOSE_FILE=infra/production/compose.yaml
export RESTORE_ONLY=1   # restore the data without starting Caddy, ClamAV and the site
export RCLONE_CONFIG=/dev/null
WORK=$(mktemp -d /tmp/mu-backup-test.XXXXXX); chmod 700 "$WORK"
export ENV_FILE="$WORK/env"
COMPOSE="docker compose --env-file $ENV_FILE"
UPLOADS=/var/lib/university-project/uploads
cleanup() { $COMPOSE down -v >/dev/null 2>&1; rm -rf "$WORK"; }
trap cleanup EXIT
FAILURES=0
check() { local name=$1; shift; if "$@"; then echo "PASS $name"; else echo "FAIL $name"; FAILURES=$((FAILURES + 1)); fi; }

for key in ADMIN_DB_PASSWORD MIGRATOR_DB_PASSWORD RUNTIME_DB_PASSWORD JWT_ACCESS_SECRET JWT_REFRESH_SECRET; do
  echo "$key=$(openssl rand -hex 32)"
done > "$ENV_FILE"
age-keygen -o "$WORK/key" 2>/dev/null
mkdir "$WORK/offsite"
{ echo "MFA_ENCRYPTION_KEY=$(openssl rand -base64 32)"; echo "SITE_ADDRESS=mu-backup.test"
  echo "BACKUP_AGE_RECIPIENT=$(age-keygen -y "$WORK/key")"; echo "BACKUP_REMOTE=$WORK/offsite"; } >> "$ENV_FILE"
chmod 600 "$ENV_FILE"

for target in runtime:mu-backend migrator:mu-migrator; do
  docker image inspect "${target#*:}:launch" >/dev/null 2>&1 \
    || docker build -q -f infra/production/backend.Dockerfile --target "${target%%:*}" -t "${target#*:}:launch" . >/dev/null
done
db_healthy() { for _ in $(seq 1 60); do [ "$($COMPOSE ps --format '{{.Health}}' db 2>/dev/null)" = healthy ] && return 0; sleep 1; done; return 1; }
admin() { $COMPOSE exec -T db psql -X -q -tA -v ON_ERROR_STOP=1 -U mu_admin -d mu -c "$1" 2>&1 | tr -d '\r'; }
in_uploads() { $COMPOSE run --rm --no-deps -T --entrypoint sh backend -c "$1" </dev/null 2>/dev/null | tr -d '\r'; }
fresh_volumes() { $COMPOSE down -v >/dev/null 2>&1; }

$COMPOSE up -d db >/dev/null 2>&1; db_healthy || { echo "FAIL database start"; exit 1; }
$COMPOSE --profile ops run --rm -T migrate >/dev/null 2>&1 || { echo "FAIL migrations"; exit 1; }
sh infra/production/db-roles.sh >/dev/null 2>&1 || { echo "FAIL runtime role"; exit 1; }
$COMPOSE up -d --no-deps backend >/dev/null 2>&1
admin "INSERT INTO \"Event\" (id, title, slug, \"updatedAt\") VALUES ('marker', 'Backup marker', 'backup-marker', now())" >/dev/null
$COMPOSE exec -T backend sh -c "mkdir -p $UPLOADS/payment-proofs && head -c 3000000 /dev/urandom > '$UPLOADS/payment-proofs/proof one.pdf'" </dev/null
HASH=$($COMPOSE exec -T backend sh -c "cd $UPLOADS && find . -type f -exec sha256sum {} +" </dev/null | tr -d '\r')

check "backup succeeds" bash -c 'bash infra/production/backup/backup.sh >/dev/null'
GOOD=$(ls "$WORK"/offsite/mu-*.tar.age 2>/dev/null | head -1)
only_good() { [ -n "$GOOD" ] && [ "$(ls "$WORK/offsite")" = "$(basename "$GOOD")" ]; }
check "exactly one finished archive is off-site" only_good
cp "$GOOD" "$WORK/good.tar.age"

# A backup that breaks halfway must not look like a finished one.
$COMPOSE stop backend >/dev/null 2>&1
broken_backup() { ! bash infra/production/backup/backup.sh >/dev/null 2>&1 && only_good && cmp -s "$GOOD" "$WORK/good.tar.age"; }
check "a failing backup reports failure and leaves the last good archive alone" broken_backup

# An archive whose dump is damaged: nothing may be left behind, and a retry must work.
mkdir "$WORK/bad"; age -d -i "$WORK/key" "$WORK/good.tar.age" | tar -C "$WORK/bad" --ignore-zeros -xf -
# Overwrite table data after the readable header, so the restore breaks midway.
dd if=/dev/zero of="$WORK/bad/db.dump" bs=1 count=600 conv=notrunc status=none seek=$(($(stat -c %s "$WORK/bad/db.dump") * 9 / 10))
tar -C "$WORK/bad" -cf - . | age -r "$(age-keygen -y "$WORK/key")" -o "$WORK/bad.tar.age"
fresh_volumes
damaged_refused() { ! bash infra/production/backup/restore.sh "$WORK/bad.tar.age" "$WORK/key" >/dev/null 2>&1; }
check "a damaged archive makes the restore fail" damaged_refused
nothing_left() { [ "$(admin "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" = 0 ] && [ "$(in_uploads "find $UPLOADS -type f | wc -l" | tr -d ' ')" = 0 ]; }
check "a failed restore leaves no tables and no files" nothing_left
check "restoring the good archive afterwards works without a reset" bash -c "bash infra/production/backup/restore.sh '$WORK/good.tar.age' '$WORK/key' >/dev/null 2>&1"
data_back() { [ "$(admin "SELECT title FROM \"Event\" WHERE id = 'marker'")" = "Backup marker" ] && [ "$(in_uploads "cd $UPLOADS && find . -type f -exec sha256sum {} +")" = "$HASH" ]; }
check "database row and uploaded file are back, byte for byte" data_back
again_refused() { ! bash infra/production/backup/restore.sh "$WORK/good.tar.age" "$WORK/key" >/dev/null 2>&1; }
check "restoring over existing data is refused" again_refused

# Fresh database but leftover uploads: refuse instead of mixing two sites' files.
$COMPOSE down >/dev/null 2>&1; docker volume rm "${COMPOSE_PROJECT_NAME}_pgdata" >/dev/null 2>&1
check "restoring over leftover uploads is refused" again_refused
kept_files() { [ "$(in_uploads "cd $UPLOADS && find . -type f -exec sha256sum {} +")" = "$HASH" ]; }
check "the refusal does not touch the leftover files" kept_files

if [ "$FAILURES" -eq 0 ]; then echo "BACKUP PASS"; else echo "BACKUP FAIL ($FAILURES)"; exit 1; fi
