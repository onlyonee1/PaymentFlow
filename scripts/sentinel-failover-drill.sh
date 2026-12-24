#!/usr/bin/env bash
# sentinel-failover-drill.sh
#
# Triggers a forced Redis Sentinel failover against the local compose stack and
# asserts that the primary changes within 15 seconds.
#
# Prerequisites: the sentinel stack must already be running:
#   docker compose -f docker-compose.yml -f docker-compose.sentinel.yml up -d \
#     redis redis-replica-1 redis-replica-2 sentinel1 sentinel2 sentinel3
#
# Exit codes:
#   0  PASS — failover completed and new primary confirmed
#   1  FAIL — stack not up, failover timed out, or quorum lost

set -euo pipefail

SENTINEL_HOST="${SENTINEL_HOST:-localhost}"
SENTINEL_PORT="${SENTINEL_PORT:-26379}"
MASTER_NAME="${MASTER_NAME:-mymaster}"
POLL_INTERVAL=2
TIMEOUT=15

sentinel_cli() {
  redis-cli -h "$SENTINEL_HOST" -p "$SENTINEL_PORT" "$@"
}

# ── 1. Verify the compose stack is up ───────────────────────────────────────
echo "==> Checking sentinel stack availability..."
for svc in sentinel1 sentinel2 sentinel3; do
  container_id=$(docker compose -f docker-compose.yml -f docker-compose.sentinel.yml ps -q "$svc" 2>/dev/null || true)
  if [[ -z "$container_id" ]]; then
    echo "FAIL: service '$svc' is not running. Start the stack first."
    exit 1
  fi
done
echo "    All sentinel services are up."

# ── 2. Record the current primary ───────────────────────────────────────────
echo "==> Querying current primary..."
old_primary=$(sentinel_cli SENTINEL get-master-addr-by-name "$MASTER_NAME" | tr '\n' ':' | sed 's/:$//')
if [[ -z "$old_primary" ]]; then
  echo "FAIL: Could not retrieve current primary from sentinel at ${SENTINEL_HOST}:${SENTINEL_PORT}."
  exit 1
fi
old_host=$(echo "$old_primary" | cut -d: -f1)
old_port=$(echo "$old_primary" | cut -d: -f2)
echo "    Current primary: ${old_host}:${old_port}"

# ── 3. Trigger failover ──────────────────────────────────────────────────────
echo "==> Triggering SENTINEL failover ${MASTER_NAME}..."
failover_response=$(sentinel_cli SENTINEL failover "$MASTER_NAME" 2>&1 || true)
echo "    Response: ${failover_response}"

# ── 4. Poll until primary changes ───────────────────────────────────────────
echo "==> Waiting up to ${TIMEOUT}s for primary to change (polling every ${POLL_INTERVAL}s)..."
elapsed=0
new_host=""
new_port=""

while [[ $elapsed -lt $TIMEOUT ]]; do
  sleep "$POLL_INTERVAL"
  elapsed=$(( elapsed + POLL_INTERVAL ))

  current=$(sentinel_cli SENTINEL get-master-addr-by-name "$MASTER_NAME" 2>/dev/null | tr '\n' ':' | sed 's/:$//' || true)
  if [[ -z "$current" ]]; then
    echo "    [${elapsed}s] No response yet, sentinel may be mid-election..."
    continue
  fi

  current_host=$(echo "$current" | cut -d: -f1)
  current_port=$(echo "$current" | cut -d: -f2)

  if [[ "$current_host" != "$old_host" || "$current_port" != "$old_port" ]]; then
    new_host="$current_host"
    new_port="$current_port"
    echo "    [${elapsed}s] Primary changed to ${new_host}:${new_port}"
    break
  fi

  echo "    [${elapsed}s] Primary still ${current_host}:${current_port}, waiting..."
done

# ── 5. Assert primary actually changed ──────────────────────────────────────
if [[ -z "$new_host" ]]; then
  echo ""
  echo "FAIL: Primary did not change within ${TIMEOUT}s."
  echo "      Old primary was: ${old_host}:${old_port}"
  exit 1
fi

# ── 6. Confirm quorum via SENTINEL masters ───────────────────────────────────
echo "==> Verifying quorum with SENTINEL masters..."
masters_output=$(sentinel_cli SENTINEL masters 2>&1 || true)
echo "$masters_output"

# Check that the master entry is present and not in an error state.
if echo "$masters_output" | grep -q "flags" && ! echo "$masters_output" | grep -q "s_down\|o_down\|disconnected"; then
  quorum_ok=true
else
  quorum_ok=false
fi

echo ""
if [[ "$quorum_ok" == "true" ]]; then
  echo "PASS: Failover completed successfully."
  echo "      Old primary: ${old_host}:${old_port}"
  echo "      New primary: ${new_host}:${new_port}"
  exit 0
else
  echo "FAIL: Failover completed but SENTINEL masters reports an unhealthy state."
  exit 1
fi
