#!/bin/bash
# Restores one encrypted backup into a FRESH stack (new, empty database volume).
# Run from the repository root:
#   bash infra/production/backup/restore.sh <mu-YYYY-MM-DD.tar.age> <age-identity-file>
# The identity file is the owner's private age key; keep it offline otherwise.
# Refuses if the database already holds application tables.
set -euo pipefail
BACKUP=$(realpath "$1"); IDENTITY=$(realpath "$2")
cd "$(dirname "$0")/../../.."
ENV_FILE=${ENV_FILE:-infra/production/.env}
export COMPOSE_FILE=${COMPOSE_FILE:-infra/production/compose.yaml}
COMPOSE="docker compose --env-file $ENV_FILE"
WORK=$(mktemp -d)
chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT

age -d -i "$IDENTITY" "$BACKUP" | tar -C "$WORK" -xf -
[[ -s $WORK/db.dump && -f $WORK/uploads.tar ]] || { echo "Backup does not contain db.dump and uploads.tar" >&2; exit 1; }

$COMPOSE up -d db
for _ in $(seq 1 60); do
  [[ $($COMPOSE ps --format '{{.Health}}' db) == healthy ]] && break
  sleep 2
done
[[ $($COMPOSE ps --format '{{.Health}}' db) == healthy ]] || { echo "Database did not become healthy" >&2; exit 1; }
TABLES=$($COMPOSE exec -T db psql -X -tA -U mu_admin -d mu -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'" | tr -d '\r')
[[ $TABLES == 0 ]] || { echo "Refusing: the database already has $TABLES tables. Restore needs a fresh database volume." >&2; exit 1; }

# Ownership is restored (tables stay owned by mu_migrator); grants are re-created
# by the reviewed template, so privileges from the dump are skipped.
$COMPOSE exec -T db pg_restore -U mu_admin -d mu --no-privileges --exit-on-error < "$WORK/db.dump"
sh infra/production/db-roles.sh
$COMPOSE run --rm --no-deps -T --entrypoint tar backend -C /var/lib/university-project/uploads -xf - < "$WORK/uploads.tar"
$COMPOSE up -d
echo "Restore complete from $(basename "$BACKUP"). Check sign-in, events and an uploaded file."
