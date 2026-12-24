# Live Stellar Testnet fixtures

Create a dedicated Testnet master account and fund it once using Stellar
Friendbot. Set `TEST_STELLAR_MASTER_SECRET` to its secret and
`TEST_STELLAR_FIXTURE_MNEMONIC` to a dedicated BIP-39 mnemonic. Keep both in
local environment variables or CI secrets. Reuse the mnemonic to reproduce the
same Testnet addresses. Serialize runs that share this mnemonic for the same
suite, or give parallel CI jobs separate mnemonics.

`TEST_STELLAR_POOL_SIZE` defaults to two accounts per suite and supports 2–100.
The integration and payment pipeline suites derive accounts from disjoint
ranges of Stellar SEP-0005 paths. Suite setup merges stale accounts into the
master before creating fresh accounts with the configured starting balance.
Each suite leases its sender and recipient for the duration of its sequential
payment scenarios. The pool hands out each key exclusively and returns funds
to the master by merging the accounts during teardown.

Run the integration suite with `npm run test:integration` from the root.
For the payment pipeline suite, run:

```sh
RUN_TESTNET_E2E_TESTS=true STELLAR_INTEGRATION_TESTS=true \
  npx jest tests/e2e/paymentPipelineTestnet.e2e.test.js --runInBand \
  --testPathIgnorePatterns=/node_modules/ --moduleNameMapper='{}'
```

Both commands use the real HTTP client and an in-memory MongoDB replica set.

## Automated fixture provisioning (CI)

CI runs `scripts/provision-testnet-fixtures.sh` before the contract suite to
ensure testnet accounts are funded and not stale. This eliminates intermittent
failures caused by swept accounts or Friendbot rate limiting.

### How it works

The script is idempotent: on each run it checks whether a fixture state file
(`/tmp/testnet-fixtures-state.json`) exists and contains a `provisionedAt`
timestamp within `MAX_FIXTURE_AGE_HOURS` hours (default 24). If the fixtures
are still fresh it exits immediately with code 0. If they are stale or missing
it calls Friendbot to fund each account listed in `FIXTURE_ACCOUNT_IDS`.

The state file written on successful provisioning looks like:

```json
{
  "provisionedAt": "2025-01-15T08:00:00Z",
  "accounts": ["GABC...", "GDEF..."],
  "network": "testnet",
  "poolSize": 2
}
```

### Friendbot retry and backoff

Friendbot calls use `curl` with up to 5 retries and exponential backoff
starting at 2 seconds (2 s, 4 s, 8 s, 16 s, 32 s). If all retries fail for
every account the script exits with **code 2**, not code 1. This lets the
caller distinguish an infra failure (rate-limited or unreachable Friendbot)
from a real script error.

### Max-age and "stale" fixtures

An account is considered stale when its `provisionedAt` timestamp is older
than `MAX_FIXTURE_AGE_HOURS` hours. The default is 24 hours; override it with
the `MAX_FIXTURE_AGE_HOURS` environment variable. Run
`scripts/check-fixture-freshness.js` at any time to query freshness without
triggering reprovisioning.

### CI skip behaviour on infra failure

When provisioning exits with code 2, the GitHub Actions step sets
`SKIP_CONTRACT_SUITE=true` in `$GITHUB_ENV` and emits a workflow warning
labelled `infra-skip`. All subsequent contract suite steps check
`env.SKIP_CONTRACT_SUITE != 'true'` before running. The job completes
without failing, so an unavailable Friendbot does not block code review or
break the deployment pipeline.

### Running locally

```sh
# Provision or refresh fixtures (re-provisions only if stale)
bash scripts/provision-testnet-fixtures.sh

# Check freshness only — no provisioning
bash scripts/provision-testnet-fixtures.sh --check-only

# Check freshness via the Node helper
node scripts/check-fixture-freshness.js
```

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `TEST_STELLAR_MASTER_SECRET` | — | Master account secret key |
| `HORIZON_URL` | `https://horizon-testnet.stellar.org` | Horizon endpoint |
| `FRIENDBOT_URL` | `https://friendbot.stellar.org` | Friendbot endpoint |
| `MAX_FIXTURE_AGE_HOURS` | `24` | Hours before fixtures are reprovisioned |
| `TEST_STELLAR_POOL_SIZE` | `2` | Number of fixture accounts to fund |
| `FIXTURE_ACCOUNT_IDS` | — | Comma-separated public keys to fund in CI |
| `FIXTURE_STATE_FILE` | `/tmp/testnet-fixtures-state.json` | State file path |
