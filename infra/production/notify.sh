#!/bin/sh
# Sends one alert message to ALERT_URL (from the env file) as a POST body.
# Exits 1 when ALERT_URL is missing or the alert could not be delivered.
#   sh infra/production/notify.sh "message"
set -u
cd "$(dirname "$0")/../.."
ENV_FILE=${ENV_FILE:-infra/production/.env}
ALERT_URL=$(sed -n 's/^ALERT_URL=//p' "$ENV_FILE" 2>/dev/null | tail -1)
[ -n "$ALERT_URL" ] || { echo "ALERT_URL is not set in $ENV_FILE; alert not sent: $1" >&2; exit 1; }
curl -fsS -m 10 --retry 2 --data-raw "$1" "$ALERT_URL" >/dev/null || { echo "Alert delivery failed: $1" >&2; exit 1; }
