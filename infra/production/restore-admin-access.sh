#!/bin/sh
# For a System Admin who lost the password or the authenticator, when no other
# System Admin can help. Shows a one-time password link and a one-time setup code.
# Run from the repository root on the server:
#   sh infra/production/restore-admin-access.sh
set -eu
cd "$(dirname "$0")/../.."
export COMPOSE_FILE=${COMPOSE_FILE:-infra/production/compose.yaml}
COMPOSE="docker compose --env-file ${ENV_FILE:-infra/production/.env}"

printf 'Email of the System Admin: '; read -r EMAIL
$COMPOSE run --rm -T -e RESTORE_ADMIN_EMAIL="$EMAIL" \
  backend /app/backend/dist/operator/restore-admin-access-cli.js
