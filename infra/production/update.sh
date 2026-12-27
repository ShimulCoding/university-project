#!/bin/bash
# Updates the running site to the code that is checked out now:
#   cd /opt/mu && git pull && bash infra/production/update.sh
# Builds first (the site stays up), takes a backup, then stops the app briefly to
# migrate the database and refresh its permissions. If the migration or the
# permissions fail, the previous version is started again.
set -euo pipefail
cd "$(dirname "$0")/../.."
export ENV_FILE=${ENV_FILE:-infra/production/.env}
export COMPOSE_FILE=${COMPOSE_FILE:-infra/production/compose.yaml}
COMPOSE="docker compose --env-file $ENV_FILE"
SITE=$(sed -n 's/^SITE_ADDRESS=//p' "$ENV_FILE" | tail -1)

sh infra/production/check-env.sh
IMAGES="mu-backend:launch mu-migrator:launch mu-frontend:launch"
OLD_IMAGES=$(docker image inspect --format '{{.Id}}' $IMAGES 2>/dev/null | sort -u || true)
echo "== building (the site stays up)"
docker build -q -f infra/production/backend.Dockerfile --target runtime -t mu-backend:launch . >/dev/null
docker build -q -f infra/production/backend.Dockerfile --target migrator -t mu-migrator:launch . >/dev/null
docker build -q -f infra/production/frontend.Dockerfile --build-arg "NEXT_PUBLIC_API_BASE_URL=https://$SITE/api" -t mu-frontend:launch . >/dev/null

echo "== backup before the update"
bash infra/production/backup/backup.sh

echo "== migrating (the site is briefly unavailable)"
# Stopped containers keep the image they were created from, so starting them
# again brings back the previous version.
trap 'echo "Update failed before the new version started; starting the previous version again." >&2; $COMPOSE start backend frontend' ERR
$COMPOSE stop frontend backend
$COMPOSE --profile ops run --rm -T migrate
sh infra/production/db-roles.sh
trap - ERR

echo "== starting the new version"
$COMPOSE up -d
for service in backend frontend; do
  for _ in $(seq 1 60); do
    [[ $($COMPOSE ps --format '{{.Health}}' "$service") == healthy ]] && break
    sleep 5
  done
  [[ $($COMPOSE ps --format '{{.Health}}' "$service") == healthy ]] || {
    echo "$service is not healthy. Look at: docker compose --env-file $ENV_FILE logs --tail 50 $service" >&2; exit 1; }
done
# Remove only the images this update replaced; other images are left alone.
for old in $OLD_IMAGES; do
  docker image inspect --format '{{.Id}}' $IMAGES | grep -qx "$old" || docker image rm "$old" >/dev/null 2>&1 || true
done
echo "Update complete: https://$SITE"
