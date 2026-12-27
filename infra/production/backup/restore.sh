#!/bin/bash
# Restores one encrypted backup into a FRESH stack (new, empty volumes).
# Run from the repository root:
#   bash infra/production/backup/restore.sh <mu-YYYY-MM-DD.tar.age> <age-identity-file>
# The identity file is the owner's private age key; keep it offline otherwise.
# Refuses if the database already holds tables or the uploads volume holds files.
# If the restore fails, nothing is left behind: fix the cause and run it again.
# RESTORE_ONLY=1 restores the data without starting the site.
set -euo pipefail
BACKUP=$(realpath "$1"); IDENTITY=$(realpath "$2")
cd "$(dirname "$0")/../../.."
ENV_FILE=${ENV_FILE:-infra/production/.env}
export COMPOSE_FILE=${COMPOSE_FILE:-infra/production/compose.yaml}
COMPOSE="docker compose --env-file $ENV_FILE"
UPLOADS=/var/lib/university-project/uploads
in_uploads() { $COMPOSE run --rm --no-deps -T --entrypoint sh backend -c "$1" </dev/null; }

WORK=$(mktemp -d)
chmod 700 "$WORK"
COPYING=0
cleanup() {
  rm -rf "$WORK"
  # Only reached with COPYING=1 after this run found the volume empty, so
  # everything in it came from this unfinished restore.
  if [[ $COPYING == 1 ]]; then
    in_uploads "find $UPLOADS -mindepth 1 -delete" >/dev/null 2>&1 || true
    echo "Restore failed; the database and uploads were left empty. Fix the cause and run it again." >&2
  fi
}
trap cleanup EXIT

age -d -i "$IDENTITY" "$BACKUP" | tar -C "$WORK" --ignore-zeros -xf -
[[ -s $WORK/db.dump && -d $WORK/uploads ]] || { echo "Backup does not contain db.dump and uploads" >&2; exit 1; }

$COMPOSE up -d db
for _ in $(seq 1 60); do
  [[ $($COMPOSE ps --format '{{.Health}}' db) == healthy ]] && break
  sleep 2
done
[[ $($COMPOSE ps --format '{{.Health}}' db) == healthy ]] || { echo "Database did not become healthy" >&2; exit 1; }
TABLES=$($COMPOSE exec -T db psql -X -tA -U mu_admin -d mu -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'" | tr -d '\r')
[[ $TABLES == 0 ]] || { echo "Refusing: the database already has $TABLES tables. Restore needs a fresh database volume." >&2; exit 1; }
FILES=$(in_uploads "find $UPLOADS -type f | wc -l" | tr -d ' \r')
[[ $FILES == 0 ]] || { echo "Refusing: the uploads volume already has $FILES files. Restore needs a fresh uploads volume." >&2; exit 1; }

COPYING=1
tar -C "$WORK/uploads" -cf - . | $COMPOSE run --rm --no-deps -T --entrypoint tar backend -C "$UPLOADS" -xf -
# One transaction: a damaged dump leaves no half-restored tables. Ownership is
# restored (tables stay owned by mu_migrator); grants are re-created by the
# reviewed template, so privileges from the dump are skipped.
$COMPOSE exec -T db pg_restore -U mu_admin -d mu --no-privileges --single-transaction < "$WORK/db.dump"
COPYING=0

sh infra/production/db-roles.sh
[[ ${RESTORE_ONLY:-0} == 1 ]] || $COMPOSE up -d
echo "Restore complete from $(basename "$BACKUP"). Check sign-in, events and an uploaded file."
