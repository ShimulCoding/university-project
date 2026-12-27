#!/bin/sh
# Creates the first System Admin on the empty production database and shows its
# one-time MFA enrollment code. Run once, from the repository root on the server:
#   sh infra/production/create-first-admin.sh
# The password is typed without echo and passed on stdin only (never in
# arguments, environment or shell history).
set -eu
cd "$(dirname "$0")/../.."
export COMPOSE_FILE=${COMPOSE_FILE:-infra/production/compose.yaml}
COMPOSE="docker compose --env-file ${ENV_FILE:-infra/production/.env}"

printf 'Full name: '; read -r NAME
printf 'Email: '; read -r EMAIL
stty -echo; trap 'stty echo' EXIT INT TERM
# IFS= keeps leading and trailing spaces: the password is used exactly as typed.
printf 'Password (16-72 characters): '; IFS= read -r PASSWORD; echo
printf 'Repeat password: '; IFS= read -r PASSWORD2; echo
stty echo
[ "$PASSWORD" = "$PASSWORD2" ] || { echo "Passwords do not match." >&2; exit 1; }

printf '%s\n' "$PASSWORD" | $COMPOSE run --rm -T \
  -e FIRST_ADMIN_FULL_NAME="$NAME" -e FIRST_ADMIN_EMAIL="$EMAIL" \
  backend /app/backend/dist/operator/create-first-admin-cli.js
