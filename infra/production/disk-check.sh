#!/bin/sh
# Disk-space alert. Exits 1 and notifies ALERT_URL (from the env file) when the
# root filesystem is at or above DISK_ALERT_PERCENT (default 80). Run from cron:
#   */15 * * * * root sh /opt/mu/infra/production/disk-check.sh
set -u
cd "$(dirname "$0")/../.."
ENV_FILE=${ENV_FILE:-infra/production/.env}
THRESHOLD=${DISK_ALERT_PERCENT:-80}
ALERT_URL=$(sed -n 's/^ALERT_URL=//p' "$ENV_FILE" 2>/dev/null | tail -1)
USED=$(df -P / | awk 'NR == 2 { sub("%", "", $5); print $5 }')
if [ "$USED" -ge "$THRESHOLD" ]; then
  echo "Disk ${USED}% used (alert at ${THRESHOLD}%)"
  [ -n "$ALERT_URL" ] && curl -fsS -m 10 --retry 2 --data-raw "Server disk ${USED}% used" "$ALERT_URL" >/dev/null
  exit 1
fi
echo "Disk ${USED}% used (ok, alert at ${THRESHOLD}%)"
