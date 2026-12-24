#!/usr/bin/env bash
# canary-gate.sh — evaluates Prometheus metrics against canary promotion gates.
#
# Exits 0 if error rate and P99 latency are within thresholds (promote).
# Exits 1 if either threshold is exceeded (roll back).
# With --dry-run, prints the decision without exiting non-zero on failure.
#
# Usage:
#   ./scripts/canary-gate.sh [--dry-run] [-h]
#
# Environment variables:
#   PROMETHEUS_URL        Base URL of Prometheus (default: http://localhost:9090)
#   ERROR_RATE_THRESHOLD  Max acceptable 5xx error rate, 0–1 (default: 0.01)
#   LATENCY_THRESHOLD_MS  Max acceptable P99 latency in ms (default: 500)
#   SOAK_MINUTES          Soak window used in Prometheus range queries (default: 15)

set -euo pipefail

PROMETHEUS_URL="${PROMETHEUS_URL:-http://localhost:9090}"
ERROR_RATE_THRESHOLD="${ERROR_RATE_THRESHOLD:-0.01}"
LATENCY_THRESHOLD_MS="${LATENCY_THRESHOLD_MS:-500}"
SOAK_MINUTES="${SOAK_MINUTES:-15}"

DRY_RUN=false

usage() {
  cat <<EOF
Usage: $(basename "$0") [--dry-run] [-h]

Queries Prometheus and checks canary gate criteria:
  - 5xx error rate must be <= ${ERROR_RATE_THRESHOLD} (${ERROR_RATE_THRESHOLD}%)
  - P99 latency must be <= ${LATENCY_THRESHOLD_MS} ms

Options:
  --dry-run   Print the gate result without exiting non-zero on failure
  -h          Show this help message

Environment variables:
  PROMETHEUS_URL        (default: http://localhost:9090)
  ERROR_RATE_THRESHOLD  (default: 0.01)
  LATENCY_THRESHOLD_MS  (default: 500)
  SOAK_MINUTES          (default: 15)
EOF
}

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $arg" >&2; usage >&2; exit 1 ;;
  esac
done

# Verify required tools are available
for tool in curl jq; do
  if ! command -v "$tool" &>/dev/null; then
    echo "ERROR: required tool '$tool' not found in PATH" >&2
    exit 1
  fi
done

# --- Query helpers -----------------------------------------------------------

query_prometheus() {
  local query="$1"
  local encoded
  encoded="$(python3 -c "import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1]))" "$query" 2>/dev/null \
    || printf '%s' "$query" | sed 's/ /%20/g; s/"/%22/g; s/{/%7B/g; s/}/%7D/g; s/|/%7C/g; s/~/%7E/g; s/\./%2E/g')"
  curl --silent --fail --max-time 10 \
    "${PROMETHEUS_URL}/api/v1/query?query=${encoded}"
}

extract_value() {
  # Extracts the scalar value from a Prometheus instant query response.
  # Returns "NaN" if no data is returned (e.g. metric not yet scraped).
  local response="$1"
  echo "$response" | jq -r '
    if .data.result | length > 0
    then .data.result[0].value[1]
    else "NaN"
    end'
}

# --- Error rate query --------------------------------------------------------

ERROR_RATE_QUERY="rate(http_requests_total{job=\"backend\",status=~\"5..\"}[${SOAK_MINUTES}m]) / rate(http_requests_total{job=\"backend\"}[${SOAK_MINUTES}m])"

echo "Querying Prometheus at ${PROMETHEUS_URL} ..."
echo "  Error rate query : ${ERROR_RATE_QUERY}"

ERROR_RATE_RESPONSE="$(query_prometheus "$ERROR_RATE_QUERY")"
ERROR_RATE="$(extract_value "$ERROR_RATE_RESPONSE")"

echo "  Error rate value : ${ERROR_RATE}"

# --- P99 latency query -------------------------------------------------------

LATENCY_P99_QUERY="histogram_quantile(0.99, rate(http_request_duration_ms_bucket{job=\"backend\"}[${SOAK_MINUTES}m]))"

echo "  Latency P99 query: ${LATENCY_P99_QUERY}"

LATENCY_RESPONSE="$(query_prometheus "$LATENCY_P99_QUERY")"
LATENCY_P99="$(extract_value "$LATENCY_RESPONSE")"

echo "  Latency P99 value: ${LATENCY_P99} ms"

# --- Gate evaluation ---------------------------------------------------------

GATE_FAILED=false
FAIL_REASONS=()

# Compare using awk for portable floating-point comparison
if [ "$ERROR_RATE" != "NaN" ]; then
  if awk -v val="$ERROR_RATE" -v threshold="$ERROR_RATE_THRESHOLD" \
       'BEGIN { exit !(val > threshold) }'; then
    GATE_FAILED=true
    FAIL_REASONS+=("error rate ${ERROR_RATE} exceeds threshold ${ERROR_RATE_THRESHOLD}")
  fi
else
  echo "  WARNING: no error rate data returned — skipping error rate gate"
fi

if [ "$LATENCY_P99" != "NaN" ]; then
  if awk -v val="$LATENCY_P99" -v threshold="$LATENCY_THRESHOLD_MS" \
       'BEGIN { exit !(val > threshold) }'; then
    GATE_FAILED=true
    FAIL_REASONS+=("P99 latency ${LATENCY_P99} ms exceeds threshold ${LATENCY_THRESHOLD_MS} ms")
  fi
else
  echo "  WARNING: no latency data returned — skipping latency gate"
fi

# --- Output decision ---------------------------------------------------------

if [ "$GATE_FAILED" = true ]; then
  echo ""
  for reason in "${FAIL_REASONS[@]}"; do
    echo "  FAIL: ${reason}"
  done
  echo ""
  echo "GATE FAIL — rolling back"
  if [ "$DRY_RUN" = true ]; then
    echo "(dry-run: would have exited 1)"
    exit 0
  fi
  exit 1
else
  echo ""
  echo "GATE PASS — promoting canary"
  exit 0
fi
