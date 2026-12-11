#!/bin/sh
# Counts "too many requests" (429) replies in the backend's JSON request log.
#   sh infra/production/count-429.sh [since]     (default since: 1h, e.g. 30m, 24h)
# Prints the 429 count, the total requests and the share. If more than 1% of
# requests during real registration are 429, tell the owner; never loosen limits.
set -eu
cd "$(dirname "$0")/../.."
export COMPOSE_FILE=${COMPOSE_FILE:-infra/production/compose.yaml}
LOG=$(docker compose --env-file "${ENV_FILE:-infra/production/.env}" logs --no-log-prefix --since "${1:-1h}" backend 2>/dev/null)
LIMITED=$(printf '%s\n' "$LOG" | grep -c '"status":429' || true)
TOTAL=$(printf '%s\n' "$LOG" | grep -c '"status":[0-9]' || true)
SHARE=$(awk -v l="$LIMITED" -v t="$TOTAL" 'BEGIN { printf "%.2f", t ? 100 * l / t : 0 }')
echo "429 replies: $LIMITED of $TOTAL requests (${SHARE}%) since ${1:-1h}"
