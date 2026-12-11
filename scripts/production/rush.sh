#!/bin/bash
# Runs the registration-rush k6 test from a container on the stack's private
# network and records CPU/memory every 5 s. FAKE DATA ONLY: run before launch,
# then reset the database (see docs/production/rush-test-report.md).
#   EVENT_ID=<open event id> SITE=<domain> STUDENTS=2000 bash scripts/production/rush.sh
# Optional: COMPOSE_PROJECT_NAME (default mu-launch); K6_BIN_DIR (a verified
# Linux k6 directory, used instead of pulling the grafana/k6 image).
# Exits non-zero when k6 fails or any threshold is missed.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${EVENT_ID:?EVENT_ID is required}" "${SITE:?SITE is required}"
STUDENTS=${STUDENTS:-2000}
PROJECT=${COMPOSE_PROJECT_NAME:-mu-launch}
OUT=${RUSH_OUT:-$(mktemp -d /tmp/mu-rush.XXXXXX)}
mkdir -p "$OUT" && chmod 777 "$OUT"

if [[ -n ${K6_BIN_DIR:-} ]]; then
  runner=(-v "$K6_BIN_DIR:/k6:ro" --entrypoint /k6/k6 mu-backend:launch)
else
  runner=(--entrypoint k6 grafana/k6:2.3.0)
fi

( while :; do date -u +%T; docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}'; sleep 5; done >> "$OUT/stats.txt" ) &
STATS=$!
trap 'kill $STATS 2>/dev/null || true' EXIT

status=0
docker run --rm --network "${PROJECT}_private" \
  -v "$PWD/scripts/production/k6:/scripts:ro" -v "$OUT:/out" "${runner[@]}" \
  run --quiet --summary-export /out/summary.json \
  -e EVENT_ID="$EVENT_ID" -e SITE="$SITE" -e STUDENTS="$STUDENTS" -e RUN_ID="$(date +%s | tail -c 7)" \
  /scripts/registration-rush.js 2>&1 | tee "$OUT/k6.txt" || status=$?
echo "k6 exit $status (non-zero means k6 failed or a threshold was missed). Results: $OUT"
exit "$status"
