#!/usr/bin/env bash
# provision-testnet-fixtures.sh — Provision or verify Stellar testnet fixture accounts.
#
# Exits:
#   0 — fixtures are provisioned and fresh
#   1 — unexpected error
#   2 — Friendbot unavailable after retries (caller should skip tests with infra label)
#
# Usage:
#   ./scripts/provision-testnet-fixtures.sh           # provision if stale
#   ./scripts/provision-testnet-fixtures.sh --check-only  # only check freshness
#
# Environment variables:
#   TEST_STELLAR_MASTER_SECRET  — master account secret (optional for provisioning)
#   HORIZON_URL                 — Horizon endpoint (default: https://horizon-testnet.stellar.org)
#   FRIENDBOT_URL               — Friendbot endpoint (default: https://friendbot.stellar.org)
#   MAX_FIXTURE_AGE_HOURS       — max age in hours before reprovisioning (default: 24)
#   TEST_STELLAR_POOL_SIZE      — number of fixture accounts (default: 2)
#   FIXTURE_ACCOUNT_IDS         — comma-separated list of account public keys to fund
#   FIXTURE_STATE_FILE          — path to state file (default: /tmp/testnet-fixtures-state.json)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_FILE="${FIXTURE_STATE_FILE:-/tmp/testnet-fixtures-state.json}"
HORIZON_URL="${HORIZON_URL:-https://horizon-testnet.stellar.org}"
FRIENDBOT_URL="${FRIENDBOT_URL:-https://friendbot.stellar.org}"
MAX_FIXTURE_AGE_HOURS="${MAX_FIXTURE_AGE_HOURS:-24}"
POOL_SIZE="${TEST_STELLAR_POOL_SIZE:-2}"
CHECK_ONLY=false

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log()  { echo -e "${GREEN}[$(date -u +%Y-%m-%dT%H:%M:%SZ)]${NC} $*"; }
warn() { echo -e "${YELLOW}[$(date -u +%Y-%m-%dT%H:%M:%SZ)] WARN:${NC} $*"; }
err()  { echo -e "${RED}[$(date -u +%Y-%m-%dT%H:%M:%SZ)] ERROR:${NC} $*" >&2; }

# Parse flags
for arg in "$@"; do
  case "$arg" in
    --check-only) CHECK_ONLY=true ;;
  esac
done

# ── Friendbot with retry/backoff ─────────────────────────────────────────────

friendbot_fund() {
  local account_id="$1"
  local max_retries=5
  local retry_count=0
  local wait_seconds=2

  log "Funding account via Friendbot: ${account_id:0:8}..."

  while [ $retry_count -lt $max_retries ]; do
    local response
    if response=$(curl -sf --max-time 30 "${FRIENDBOT_URL}/?addr=${account_id}" 2>&1); then
      log "  ✓ Friendbot funded ${account_id:0:8}"
      return 0
    fi
    retry_count=$((retry_count + 1))
    if [ $retry_count -lt $max_retries ]; then
      warn "  Friendbot attempt $retry_count/$max_retries failed — retrying in ${wait_seconds}s..."
      sleep $wait_seconds
      wait_seconds=$((wait_seconds * 2))
    fi
  done

  warn "Friendbot unavailable after $max_retries attempts for ${account_id:0:8}"
  return 1
}

# ── Fixture freshness check ───────────────────────────────────────────────────

check_fixture_freshness() {
  if [ ! -f "$STATE_FILE" ]; then
    log "No fixture state file found at $STATE_FILE"
    return 1
  fi

  local provisioned_at
  provisioned_at=$(python3 -c "import json,sys; d=json.load(open('$STATE_FILE')); print(d.get('provisionedAt',''))" 2>/dev/null || echo "")

  if [ -z "$provisioned_at" ]; then
    log "State file missing provisionedAt field"
    return 1
  fi

  local age_seconds
  age_seconds=$(python3 -c "
from datetime import datetime, timezone
t = datetime.fromisoformat('$provisioned_at'.replace('Z','+00:00'))
now = datetime.now(timezone.utc)
print(int((now - t).total_seconds()))
" 2>/dev/null || echo "999999")

  local max_age_seconds=$(( MAX_FIXTURE_AGE_HOURS * 3600 ))

  if [ "$age_seconds" -lt "$max_age_seconds" ]; then
    log "Fixtures are fresh (age: ${age_seconds}s, max: ${max_age_seconds}s)"
    return 0
  else
    log "Fixtures are stale (age: ${age_seconds}s, max: ${max_age_seconds}s)"
    return 1
  fi
}

# ── Write state file ─────────────────────────────────────────────────────────

write_state_file() {
  local accounts_json="$1"
  local now
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  cat > "$STATE_FILE" <<EOF
{
  "provisionedAt": "$now",
  "accounts": $accounts_json,
  "network": "testnet",
  "poolSize": $POOL_SIZE
}
EOF
  log "State file written to $STATE_FILE"
}

# ── Provision fixtures ────────────────────────────────────────────────────────

provision_fixtures() {
  log "Provisioning $POOL_SIZE testnet fixture accounts..."
  local failed=0
  local accounts="[]"

  # In CI, TEST_STELLAR_POOL_SIZE accounts are derived from the BIP-39 mnemonic.
  # This script provisions them via Friendbot. Account addresses are either
  # passed via FIXTURE_ACCOUNT_IDS (comma-separated) or generated as placeholders
  # for local testing.
  local account_ids=()
  if [ -n "${FIXTURE_ACCOUNT_IDS:-}" ]; then
    IFS=',' read -ra account_ids <<< "$FIXTURE_ACCOUNT_IDS"
  else
    # Generate deterministic placeholder addresses for local testing
    for i in $(seq 1 $POOL_SIZE); do
      account_ids+=("GCTEST${i}XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX${i}${i}")
    done
    warn "FIXTURE_ACCOUNT_IDS not set — using placeholder addresses. Set FIXTURE_ACCOUNT_IDS in CI."
  fi

  local funded_accounts=()
  for acct in "${account_ids[@]}"; do
    if friendbot_fund "$acct"; then
      funded_accounts+=("\"$acct\"")
    else
      failed=$((failed + 1))
    fi
  done

  if [ $failed -gt 0 ]; then
    warn "$failed account(s) could not be funded via Friendbot"
    if [ $failed -eq ${#account_ids[@]} ]; then
      err "All Friendbot funding attempts failed — Friendbot appears unavailable"
      exit 2
    fi
  fi

  # Build JSON array of funded accounts
  local joined
  joined=$(printf '%s,' "${funded_accounts[@]}")
  accounts="[${joined%,}]"
  write_state_file "$accounts"
  log "Fixture provisioning complete: ${#funded_accounts[@]}/${#account_ids[@]} accounts funded"
}

# ── Main ─────────────────────────────────────────────────────────────────────

main() {
  log "Testnet fixture provisioner starting (MAX_FIXTURE_AGE_HOURS=$MAX_FIXTURE_AGE_HOURS, POOL_SIZE=$POOL_SIZE)"

  if [ "$CHECK_ONLY" = "true" ]; then
    if check_fixture_freshness; then
      log "Fixture check passed — fixtures are fresh"
      exit 0
    else
      warn "Fixture check failed — fixtures are stale or missing"
      exit 1
    fi
  fi

  if check_fixture_freshness; then
    log "Fixtures are fresh — skipping provisioning"
    exit 0
  fi

  provision_fixtures
  log "Testnet fixtures ready"
}

main "$@"
