#!/bin/bash
# Nightly encrypted backup: database dump + uploaded files in one age-encrypted
# archive, copied off the server with rclone, then old copies pruned
# (14 daily + 1 per week for 8 weeks; see retention.mjs).
# Run from the repository root:  bash infra/production/backup/backup.sh
# Needs in the env file: BACKUP_AGE_RECIPIENT (public key; the private key stays
# offline with the owner) and BACKUP_REMOTE (rclone remote path, e.g. b2:bucket/mu).
set -euo pipefail
cd "$(dirname "$0")/../../.."
ENV_FILE=${ENV_FILE:-infra/production/.env}
export COMPOSE_FILE=${COMPOSE_FILE:-infra/production/compose.yaml}
COMPOSE="docker compose --env-file $ENV_FILE"
setting() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
RECIPIENT=$(setting BACKUP_AGE_RECIPIENT)
REMOTE=$(setting BACKUP_REMOTE)
[[ $RECIPIENT == age1* ]] || { echo "BACKUP_AGE_RECIPIENT must be an age public key (age1...)" >&2; exit 1; }
[[ -n $REMOTE ]] || { echo "BACKUP_REMOTE is required" >&2; exit 1; }

NAME="mu-$(date -u +%F).tar.age"
WORK=$(mktemp -d)
chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT

$COMPOSE exec -T db pg_dump -U mu_admin -d mu -Fc > "$WORK/db.dump"
$COMPOSE exec -T backend tar -C /var/lib/university-project/uploads -cf - . > "$WORK/uploads.tar"
[[ -s $WORK/db.dump ]] || { echo "Database dump is empty" >&2; exit 1; }
tar -C "$WORK" -cf - db.dump uploads.tar | age -r "$RECIPIENT" -o "$WORK/$NAME"
rm -f "$WORK/db.dump" "$WORK/uploads.tar"

rclone copyto "$WORK/$NAME" "$REMOTE/$NAME"
rclone lsf "$REMOTE" \
  | docker run --rm -i --network none -v "$PWD/infra/production/backup:/b:ro" mu-backend:launch /b/retention.mjs \
  | while read -r expired; do rclone deletefile "$REMOTE/$expired"; done

echo "Backup complete: $NAME ($(stat -c %s "$WORK/$NAME") bytes) -> $REMOTE"
