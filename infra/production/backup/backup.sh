#!/bin/bash
# Nightly encrypted backup: database dump + uploaded files in one age-encrypted
# archive, streamed off the server with rclone, then old copies pruned
# (14 daily + 1 per week for 8 weeks; see retention.mjs).
# Run from the repository root:  bash infra/production/backup/backup.sh
# Needs in the env file: BACKUP_AGE_RECIPIENT (public key; the private key stays
# offline with the owner) and BACKUP_REMOTE (rclone remote path, e.g. b2:bucket/mu).
#
# Only the compressed database dump touches the local disk; uploads are streamed.
# The archive is uploaded as *.partial and renamed when complete, so a broken
# backup can never look like a finished one.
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
FINISHED=0
cleanup() {
  rm -rf "$WORK"
  [[ $FINISHED == 1 ]] || rclone deletefile "$REMOTE/$NAME.partial" >/dev/null 2>&1 || true
}
trap cleanup EXIT

$COMPOSE exec -T db pg_dump -U mu_admin -d mu -Fc > "$WORK/db.dump"
[[ -s $WORK/db.dump ]] || { echo "Database dump is empty" >&2; exit 1; }

# Two tar streams back to back (restore reads them with --ignore-zeros). tar exit
# code 1 only means a file changed while it was read, for example an upload
# arriving during the backup; anything above that is a real failure.
archive() {
  tar -C "$WORK" -cf - db.dump \
    && $COMPOSE exec -T backend sh -c 'tar -C /var/lib/university-project/uploads --transform "s,^\.,uploads," -cf - .; code=$?; [ "$code" -le 1 ]'
}
archive | age -r "$RECIPIENT" | rclone rcat "$REMOTE/$NAME.partial"
rclone moveto "$REMOTE/$NAME.partial" "$REMOTE/$NAME"
FINISHED=1

rclone lsf "$REMOTE" \
  | docker run --rm -i --network none -v "$PWD/infra/production/backup:/b:ro" mu-backend:launch /b/retention.mjs \
  | while read -r expired; do rclone deletefile "$REMOTE/$expired"; done

echo "Backup complete: $NAME ($(rclone lsf --format s "$REMOTE/$NAME") bytes) -> $REMOTE"
