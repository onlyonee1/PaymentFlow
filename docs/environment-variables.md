# Environment Variables Reference

Complete reference for every environment variable used by PaymentFlow across all services. Every variable carries an explicit **classification** (`secret`, `config`, or `feature flag`), a **sensitivity** level aligned with [`docs/data-classification.md`](data-classification.md), an owning team, and — for every `secret` — a direct link to its rotation schedule entry in [`docs/secret-rotation-schedule.md`](secret-rotation-schedule.md).

> **Contributor workflow**: Follow the checklist in [`CONTRIBUTING.md`](../CONTRIBUTING.md#-introducing-a-new-environment-variable) whenever introducing or modifying an environment variable.
> **Complementary docs**: [`docs/environment-reference.md`](environment-reference.md) (ownership & fallback matrix), [`docs/configuration.md`](configuration.md) (per-key type & safe-example table), and [`docs/data-classification.md`](data-classification.md) (redaction & handling rules).
> **Executable example files**: [`.env.example`](../.env.example), [`backend/.env.example`](../backend/.env.example), and [`frontend/.env.local.example`](../frontend/.env.local.example).

---

## Variable Classification

Every environment variable in this reference belongs to one of three operational classes:

| Classification | Description | Allowed Sensitivity Levels | Rotation Schedule |
| --- | --- | --- | --- |
| `secret` | Cryptographic keys, passwords, bearer tokens, API keys, signing secrets, or URIs embedding credentials | `CRITICAL`, `SECRET` | **Required** — linked to [`docs/secret-rotation-schedule.md`](secret-rotation-schedule.md) |
| `config` | Runtime configuration, endpoints, timeouts, pool sizes, thresholds, retention periods, and resource limits | `RESTRICTED`, `INTERNAL`, `PUBLIC` | N/A (updated on operational or policy change) |
| `feature flag` | Boolean switches toggling product features, safety guards, or optional runtime behaviors | `INTERNAL`, `PUBLIC` | N/A (toggled on feature rollout or deprecation) |

---

## Sensitivity Classification

| Level | Meaning | Must never appear in… |
| --- | --- | --- |
| `CRITICAL` | Cryptographic key, private credential, signing secret | Logs, commits, screenshots, issue comments, chat |
| `SECRET` | Password, token, API key, bearer credential | Logs, commits, screenshots, issue comments |
| `RESTRICTED` | Identifier, address, or internal URL not for public broadcast | Public repositories, client-side code |
| `INTERNAL` | Non-secret service configuration | Real production values in public docs |
| `PUBLIC` | Safe to ship to a browser or public repository | — |

---

## Core Server & Runtime

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `NODE_ENV` | `config` | Backend | Express/runtime mode; disables Swagger UI when `production` | `development` | `INTERNAL` | Platform | N/A |
| `PORT` | `config` | Backend / Docker | Backend HTTP server port | `5000` | `INTERNAL` | Platform | N/A |
| `API_URL` | `config` | Backend | Public API URL used in Swagger/OpenAPI docs | `http://localhost:5000/api` | `PUBLIC` | Platform | On domain change |
| `APP_URL` | `config` | Backend | Public application base URL (required in production for notification links) | unset | `PUBLIC` | Platform | On domain change |
| `FRONTEND_URL` | `config` | Backend | Optional frontend URL used in notifications and generated links | unset | `PUBLIC` | Platform | On domain change |
| `ALLOWED_ORIGIN` | `config` | Backend | Allowed CORS origin(s), comma-separated; wildcard rejected in production | `http://localhost:3000` | `PUBLIC` | Platform | On domain change |
| `TRUSTED_PROXY_HOPS` | `config` | Backend | Number of trusted reverse-proxy hops for client IP extraction | `1` | `INTERNAL` | Platform | On infrastructure change |
| `API_VERSION` | `config` | Backend | Version returned in the `X-API-Version` response header | `1.0.0` | `PUBLIC` | Application | On API release |
| `SERVICE_NAME` | `config` | Backend | Service name attached to structured logs, traces, and metrics | application default | `INTERNAL` | Platform | N/A |
| `REQUEST_TIMEOUT_MS` | `config` | Backend | Inbound HTTP request timeout before returning 503 (ms) | `30000` | `INTERNAL` | Platform | N/A |
| `SHUTDOWN_TIMEOUT_MS` | `config` | Backend | Forced shutdown deadline after receiving a termination signal (ms) | `30000` | `INTERNAL` | Platform | N/A |
| `DRAIN_TIMEOUT_MS` | `config` | Backend | Worker drain timeout during graceful shutdown (ms) | `60000` | `INTERNAL` | Platform | N/A |
| `REPLICA_COUNT` | `config` | Backend | Explicit replica count for retry-backend safety warnings | `1` | `INTERNAL` | Platform | On scaling change |
| `WEB_CONCURRENCY` | `config` | Backend | Platform-provided worker count fallback | unset | `INTERNAL` | Platform | On scaling change |
| `INSTANCE_COUNT` | `config` | Backend | Platform-provided instance count fallback | unset | `INTERNAL` | Platform | On scaling change |
| `NUMBER_OF_REPLICAS` | `config` | Backend | Orchestrator-provided replica count fallback | unset | `INTERNAL` | Platform | On scaling change |

---

## Authentication & Access Control

The backend process **fails to start** when `JWT_SECRET` is absent or shorter than 32 characters.

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `JWT_SECRET` | `secret` | Backend | HMAC-SHA256 signing key for all admin JWTs (minimum 32 characters) | required | `CRITICAL` | Security / platform | [90 days](secret-rotation-schedule.md#jwt_secret) |
| `JWT_EXPIRES_IN` | `config` | Backend | Legacy admin JWT expiry duration | `8h` | `INTERNAL` | Security | With `JWT_SECRET` rotation |
| `JWT_ACCESS_TOKEN_TTL` | `config` | Backend | Admin access-token lifetime duration | `8h` | `INTERNAL` | Security | With `JWT_SECRET` rotation |
| `JWT_REFRESH_TOKEN_TTL` | `config` | Backend | Admin refresh-token lifetime duration | `30d` | `INTERNAL` | Security | With `JWT_SECRET` rotation |
| `ADMIN_USERNAME` | `config` | Backend / Docker | Break-glass super-admin username for `/api/auth/login` | `admin` | `RESTRICTED` | App operator | On credential rotation |
| `ADMIN_PASSWORD` | `secret` | Backend / Docker | Plaintext fallback admin password (local dev only; use hash in production) | unset | `CRITICAL` | App operator | [90 days](secret-rotation-schedule.md#admin-and-infrastructure-credentials) |
| `ADMIN_PASSWORD_HASH` | `secret` | Backend / Docker | Bcrypt hash for break-glass admin password (overrides `ADMIN_PASSWORD`) | unset | `SECRET` | App operator | [90 days](secret-rotation-schedule.md#admin-and-infrastructure-credentials) |
| `SCHOOL_ADMIN_PASSWORD` | `secret` | Backend | Plaintext fallback school-admin bootstrap password (dev only) | unset | `CRITICAL` | App operator | [90 days](secret-rotation-schedule.md#admin-and-infrastructure-credentials) |
| `SCHOOL_ADMIN_PASSWORD_HASH` | `secret` | Backend | Bcrypt hash for school-admin bootstrap password | unset | `SECRET` | App operator | [90 days](secret-rotation-schedule.md#admin-and-infrastructure-credentials) |
| `REQUIRE_MFA` | `feature flag` | Backend | Force MFA enrollment for all admins before accessing protected endpoints | `false` | `INTERNAL` | Security | N/A |
| `APPROVAL_SECRET` | `secret` | Backend | Shared secret authenticating privileged approval actions | unset | `CRITICAL` | Security | [90 days](secret-rotation-schedule.md#internal-encryption-and-signing-keys) |

---

## Signing, Encryption & Integrity Keys

> ⚠️ Compromise of `SIGNER_MASTER_KEY` exposes all stored school wallet secret keys. Never commit or log any key in this section.

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `SIGNER_MASTER_KEY` | `secret` | Backend | 64-char hex AES-256-GCM master key encrypting school wallet signing keys | required if wallets held | `CRITICAL` | Security / platform | [180 days](secret-rotation-schedule.md#signer_master_key) |
| `SIGNER_MASTER_KEY_OLD` | `secret` | Backend | Previous master key used temporarily during staged key rotation | unset | `CRITICAL` | Security / platform | [Remove post-rotation](secret-rotation-schedule.md#signer_master_key) |
| `SIGNER_KEY_SOURCE` | `config` | Backend | Master-key provider selector: `env`, `aws_secrets_manager`, or `http` | `env` | `INTERNAL` | Security / platform | N/A |
| `SIGNER_MASTER_KEY_SECRET_ID` | `config` | Backend | AWS Secrets Manager secret ID when `SIGNER_KEY_SOURCE` is `aws_secrets_manager` | unset | `RESTRICTED` | Security / platform | N/A |
| `SIGNER_MASTER_KEY_HTTP_URL` | `config` | Backend | Internal HTTP endpoint for Vault/GCP secret-manager sidecar | unset | `RESTRICTED` | Security / platform | N/A |
| `SIGNER_MASTER_KEY_HTTP_TOKEN` | `secret` | Backend | Bearer credential for authenticating to `SIGNER_MASTER_KEY_HTTP_URL` | unset | `SECRET` | Security / platform | [180 days](secret-rotation-schedule.md#signer_master_key) |
| `ROTATION_OPERATOR` | `config` | Scripts | Operator identifier recorded in key-rotation audit logs | unset | `INTERNAL` | Security / ops | N/A |
| `STUDENT_PII_ENCRYPTION_KEY` | `secret` | Backend | 64-char hex AES-256-GCM key encrypting student PII fields at rest | unset | `CRITICAL` | Security / platform | [180 days](secret-rotation-schedule.md#internal-encryption-and-signing-keys) |
| `AUDIT_HMAC_KEY` | `secret` | Backend | HMAC key signing audit-log integrity chain; falls back to `JWT_SECRET` | unset | `CRITICAL` | Security | [90 days](secret-rotation-schedule.md#internal-encryption-and-signing-keys) |
| `AUDIT_CURSOR_HMAC_KEY` | `secret` | Backend | Optional HMAC key signing audit-log pagination cursors | unset | `SECRET` | Security | [90 days](secret-rotation-schedule.md#internal-encryption-and-signing-keys) |
| `LIST_CURSOR_HMAC_KEY` | `secret` | Backend | Optional HMAC key signing list-endpoint pagination cursors | unset | `SECRET` | Security | [90 days](secret-rotation-schedule.md#internal-encryption-and-signing-keys) |
| `RECEIPT_SIGNATURE_SECRET` | `secret` | Backend | Secret used to cryptographically sign payment receipt payloads | unset | `CRITICAL` | Security | [90 days](secret-rotation-schedule.md#internal-encryption-and-signing-keys) |
| `WEBHOOK_SECRET_ENCRYPTION_KEY` | `secret` | Backend | 64-char hex AES-256 key encrypting per-school webhook HMAC secrets at rest | unset | `CRITICAL` | Security / platform | [90 days](secret-rotation-schedule.md#webhook_secret_encryption_key) |
| `WEBHOOK_SECRET_ENCRYPTION_KEY_PREVIOUS` | `secret` | Backend | Previous webhook encryption key kept during dual-key rotation window | unset | `CRITICAL` | Security / platform | [Remove post-rotation](secret-rotation-schedule.md#webhook_secret_encryption_key) |
| `STELLAR_FEE_SOURCE_SECRET` | `secret` | Backend | Optional Stellar fee-bump fee-source account secret key | unset | `CRITICAL` | School operator | [180 days](secret-rotation-schedule.md#signer_master_key) |

---

## MongoDB & Database

The backend process **fails to start** when `MONGO_URI` is absent.

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `MONGO_URI` | `secret` | Backend / migrations | MongoDB connection string (including credentials and replica-set parameter) | required | `CRITICAL` | Platform / database | [180 days](secret-rotation-schedule.md#mongodb-credentials) |
| `MONGO_ROOT_USERNAME` | `config` | Docker | MongoDB root username for Docker Compose initialization | `root` | `RESTRICTED` | Platform / database | On credential rotation |
| `MONGO_ROOT_PASSWORD` | `secret` | Docker | MongoDB root password for Docker Compose initialization | required in Compose | `CRITICAL` | Platform / database | [180 days](secret-rotation-schedule.md#mongodb-credentials) |
| `MONGODB_POOL_SIZE` | `config` | Backend | Canonical MongoDB maximum connection pool size | `20` | `INTERNAL` | Platform / database | N/A |
| `DB_MAX_POOL_SIZE` | `config` | Backend | Legacy alias for MongoDB maximum connection pool size | `20` | `INTERNAL` | Platform / database | N/A |
| `DB_MIN_POOL_SIZE` | `config` | Backend | Minimum idle sockets maintained in the MongoDB pool | `10` | `INTERNAL` | Platform / database | N/A |
| `DB_MAX_IDLE_TIME_MS` | `config` | Backend | Maximum idle time before closing a MongoDB socket (ms) | `30000` | `INTERNAL` | Platform / database | N/A |
| `DB_CONNECT_TIMEOUT_MS` | `config` | Backend | Initial MongoDB connection timeout (ms) | `10000` | `INTERNAL` | Platform / database | N/A |
| `DB_SOCKET_TIMEOUT_MS` | `config` | Backend | MongoDB socket inactivity timeout (ms) | `45000` | `INTERNAL` | Platform / database | N/A |
| `DB_SERVER_SELECTION_TIMEOUT_MS` | `config` | Backend | MongoDB replica-set server selection timeout (ms) | `5000` | `INTERNAL` | Platform / database | N/A |
| `DB_MAX_CONCURRENT` | `config` | Backend | Maximum concurrent database operations tracked by the app | `50` | `INTERNAL` | Platform / database | N/A |
| `DB_READ_CONCERN` | `config` | Backend | MongoDB transaction read concern (`local`, `majority`, `snapshot`) | `majority` | `INTERNAL` | Platform / database | N/A |
| `DB_WRITE_CONCERN` | `config` | Backend | MongoDB write concern (`0`, `1`, `majority`) | `1` | `INTERNAL` | Platform / database | N/A |
| `DB_JOURNAL` | `config` | Backend | Whether MongoDB writes request journal acknowledgement | `true` | `INTERNAL` | Platform / database | N/A |
| `DB_TRANSACTION_TIMEOUT_MS` | `config` | Backend | Multi-document MongoDB transaction timeout (ms) | `30000` | `INTERNAL` | Platform / database | N/A |
| `DB_MAX_RETRIES` | `config` | Backend | Maximum retries for transient MongoDB errors | `3` | `INTERNAL` | Platform / database | N/A |
| `DB_INITIAL_RETRY_DELAY_MS` | `config` | Backend | Initial delay before retrying a transient database error (ms) | `100` | `INTERNAL` | Platform / database | N/A |
| `DB_MAX_RETRY_DELAY_MS` | `config` | Backend | Maximum backoff delay for transient database retries (ms) | `5000` | `INTERNAL` | Platform / database | N/A |
| `MONGODB_CONNECT_RETRIES` | `config` | Backend | Startup MongoDB connection retry count | `5` | `INTERNAL` | Platform / database | N/A |
| `MONGODB_CONNECT_DELAY_MS` | `config` | Backend | Initial startup MongoDB retry delay (ms, exponential backoff) | `2000` | `INTERNAL` | Platform / database | N/A |
| `DB_REPORT_AGGREGATION_MAX_TIME_MS` | `config` | Backend | Max execution time for MongoDB report aggregation pipelines (ms) | application default | `INTERNAL` | Platform / database | N/A |

---

## Stellar, Soroban & Payment Sync

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `STELLAR_NETWORK` | `config` | Backend / Docker | Stellar network selector (`testnet` or `mainnet`) | `testnet` | `PUBLIC` | App operator | On environment promotion |
| `STELLAR_HORIZON_URL` | `config` | Backend | Primary Stellar Horizon API endpoint | network default | `PUBLIC` | Platform | N/A |
| `HORIZON_URL` | `config` | Backend | Legacy fallback Horizon API endpoint | unset | `PUBLIC` | Platform | N/A |
| `STELLAR_HORIZON_URLS` | `config` | Backend | Priority-ordered comma-separated Horizon failover URLs | unset | `PUBLIC` | Platform | N/A |
| `SOROBAN_RPC_URL` | `config` | Backend / scripts | Soroban RPC endpoint for smart contract queries and simulations | network default | `PUBLIC` | Platform | N/A |
| `SCHOOL_WALLET_ADDRESS` | `config` | Backend / scripts | Default school Stellar public wallet (`G...`) for seed/migration flows | unset | `RESTRICTED` | School operator | On wallet migration |
| `CONTRACT_ADMIN_ADDRESS` | `config` | Backend / scripts | Optional Stellar public address acting as Soroban contract administrator | unset | `RESTRICTED` | Security / platform | On governance change |
| `CONTRACT_SIMULATION_TOOLCHAIN` | `config` | Scripts / CI | Pinned toolchain version identifier for local contract simulation | unset | `INTERNAL` | Platform | On toolchain upgrade |
| `MULTISIG_APPROVAL_TTL_HOURS` | `config` | Backend | Expiration window for pending multisignature approvals (hours) | `24` | `INTERNAL` | Security | N/A |
| `MULTISIG_REQUIRED_SIGNERS` | `config` | Backend | Quorum count of signatures required for multisig contract actions | application default | `INTERNAL` | Security | On governance change |
| `MULTISIG_SIGNERS` | `config` | Backend | Comma-separated Stellar public addresses authorized for multisig approval | unset | `RESTRICTED` | Security | On signer rotation |
| `ACCEPTED_ASSET` | `config` | Backend | Default accepted payment asset code (`XLM` or `USDC`) | `XLM` | `PUBLIC` | App operator | On asset policy change |
| `USDC_ISSUER` | `config` | Backend | Optional Stellar issuer address override for USDC or credit asset | network default | `PUBLIC` | App operator | On issuer change |
| `CONFIRMATION_THRESHOLD` | `config` | Backend | Minimum ledger depth before a transaction is marked `confirmed` | `2` | `INTERNAL` | Payments operator | N/A |
| `FINALIZATION_THRESHOLD` | `config` | Backend | Minimum ledger depth before a transaction is marked `finalized` | `10` | `INTERNAL` | Payments operator | N/A |
| `FINALITY_POLL_INITIAL_DELAY_MS` | `config` | Backend | Initial wait before polling transaction finality (ms) | application default | `INTERNAL` | Payments operator | N/A |
| `FINALITY_POLL_MAX_DELAY_MS` | `config` | Backend | Maximum backoff delay between finality polls (ms) | application default | `INTERNAL` | Payments operator | N/A |
| `FINALITY_POLL_TIMEOUT_MS` | `config` | Backend | Maximum time spent polling for ledger inclusion (ms) | application default | `INTERNAL` | Payments operator | N/A |
| `FINALITY_TIMEOUT_MS` | `config` | Backend | Overall transaction-finality timeout (ms) | application default | `INTERNAL` | Payments operator | N/A |
| `SYNC_INTERVAL_MS` | `config` | Backend | Canonical automatic ledger sync interval (ms; `0` disables) | `60000` | `INTERNAL` | Payments operator | N/A |
| `POLL_INTERVAL_MS` | `config` | Backend | Legacy transaction polling interval alias (ms) | `30000` | `INTERNAL` | Payments operator | N/A |
| `POLL_MAX_BACKOFF_MS` | `config` | Backend | Maximum polling backoff after consecutive Horizon errors (ms) | `300000` | `INTERNAL` | Payments operator | N/A |
| `SYNC_LOCK_TTL_MS` | `config` | Backend | Distributed sync lock time-to-live (ms) | `60000` | `INTERNAL` | Payments operator | N/A |
| `SYNC_MAX_PAGES_PER_POLL` | `config` | Backend | Maximum Horizon pages processed in a single poll cycle | `50` | `INTERNAL` | Payments operator | N/A |
| `SYNC_MAX_CONCURRENT_SCHOOLS` | `config` | Backend | Maximum schools polled concurrently per cycle | `4` | `INTERNAL` | Payments operator | N/A |
| `VERIFY_LOCK_TTL_MS` | `config` | Backend | Payment verification distributed lock TTL (ms) | `30000` | `INTERNAL` | Payments operator | N/A |
| `STELLAR_TIMEOUT_MS` | `config` | Backend | Generic outbound Stellar Horizon HTTP timeout (ms) | `10000` | `INTERNAL` | Payments operator | N/A |
| `STELLAR_NETWORK_TIMEOUT_MS` | `config` | Backend | Transaction retry queue Stellar request timeout (ms) | `10000` | `INTERNAL` | Payments operator | N/A |
| `STELLAR_CALL_RETRY_ATTEMPTS` | `config` | Backend | Generic Stellar call retry attempts | `3` | `INTERNAL` | Payments operator | N/A |
| `STELLAR_CALL_RETRY_DELAY_MS` | `config` | Backend | Generic Stellar call retry delay (ms) | `1000` | `INTERNAL` | Payments operator | N/A |
| `STELLAR_TX_TIMEOUT_SECONDS` | `config` | Backend | Outgoing Stellar transaction `maxTime` window (seconds) | `300` | `INTERNAL` | Payments operator | N/A |
| `STELLAR_TX_BASE_FEE` | `config` | Backend | Fallback base transaction fee in stroops | `100` | `INTERNAL` | Payments operator | N/A |
| `STELLAR_TX_FEE_MULTIPLIER` | `config` | Backend | Multiplier applied over Horizon p80 `fee_stats` | `1.5` | `INTERNAL` | Payments operator | N/A |
| `FEE_BUMP_MULTIPLIER` | `config` | Backend | Multiplier applied to compute fee-bump maximum fee | `10` | `INTERNAL` | Payments operator | N/A |
| `FEE_BUMP_MAX_FEE_STROOPS` | `config` | Backend | Hard cap on fee-bump total fee in stroops | `100000` | `INTERNAL` | Payments operator | N/A |
| `STELLAR_RATE_LIMIT_MIN_TIME` | `config` | Backend | Minimum spacing between Horizon requests (ms) | `50` | `INTERNAL` | Platform / payments | N/A |
| `STELLAR_RATE_LIMIT_MAX_CONCURRENT` | `config` | Backend | Maximum concurrent outbound Horizon requests | `10` | `INTERNAL` | Platform / payments | N/A |
| `STELLAR_RATE_LIMIT_HIGH_WATER` | `config` | Backend | Horizon Bottleneck limiter queue high-water mark | `100` | `INTERNAL` | Platform / payments | N/A |
| `STELLAR_RATE_LIMIT_STRATEGY` | `config` | Backend | Horizon limiter overflow strategy (`LEAK` or `OVERFLOW`) | `LEAK` | `INTERNAL` | Platform / payments | N/A |
| `STELLAR_RETRY_MAX_ATTEMPTS` | `config` | Backend | Rate-limited Stellar client maximum retry attempts | `5` | `INTERNAL` | Platform / payments | N/A |
| `STELLAR_RETRY_INITIAL_DELAY` | `config` | Backend | Rate-limited Stellar client initial retry delay (ms) | `1000` | `INTERNAL` | Platform / payments | N/A |
| `STELLAR_RETRY_MAX_DELAY` | `config` | Backend | Rate-limited Stellar client maximum retry delay (ms) | `30000` | `INTERNAL` | Platform / payments | N/A |
| `STELLAR_RETRY_FACTOR` | `config` | Backend | Exponential backoff multiplier for Stellar client retries | `2` | `INTERNAL` | Platform / payments | N/A |
| `HORIZON_RATE_LIMIT_PER_HOUR` | `config` | Backend | Horizon API request allowance per hour for coordinated polling | `3600` | `INTERNAL` | Platform / payments | N/A |
| `HORIZON_RATE_LIMIT_HEADER` | `config` | Backend | Expected Horizon hourly rate-limit header budget | `3600` | `INTERNAL` | Platform / payments | N/A |
| `HORIZON_RATE_LIMIT_WINDOW_MS` | `config` | Backend | Horizon rate-limit window duration (ms) | `3600000` | `INTERNAL` | Platform / payments | N/A |
| `HORIZON_POLL_BUDGET_SAFETY_FACTOR` | `config` | Backend | Fraction of Horizon budget reserved for background polling (0–1) | `0.6` | `INTERNAL` | Payments operator | N/A |
| `HORIZON_POLL_REPLICA_COUNT` | `config` | Backend | Replica count used to divide per-process Horizon poll budget | `1` | `INTERNAL` | Platform | On scaling change |
| `HORIZON_POLL_MIN_BUDGET` | `config` | Backend | Floor on per-cycle Horizon poll budget | `4` | `INTERNAL` | Payments operator | N/A |
| `HORIZON_POLL_RECENT_ACTIVITY_WINDOW_MS` | `config` | Backend | Window for elevating active schools in poll priority (ms) | `3600000` | `INTERNAL` | Payments operator | N/A |
| `STELLAR_BURST_ALLOWANCE` | `config` | Backend | Maximum short-window Stellar request burst size | `20` | `INTERNAL` | Platform / payments | N/A |
| `STELLAR_BURST_WINDOW` | `config` | Backend | Stellar burst protection window duration (ms) | `1000` | `INTERNAL` | Platform / payments | N/A |
| `CB_FAILURE_THRESHOLD` | `config` | Backend | Consecutive failures to open the Horizon circuit breaker | `5` | `INTERNAL` | Payments operator | N/A |
| `CB_RESET_TIMEOUT_MS` | `config` | Backend | Cooldown before Horizon circuit breaker enters half-open state (ms) | `30000` | `INTERNAL` | Payments operator | N/A |
| `CB_HALF_OPEN_SUCCESS_THRESHOLD` | `config` | Backend | Consecutive successes required to close half-open Horizon circuit | `2` | `INTERNAL` | Payments operator | N/A |
| `CB_SUCCESS_THRESHOLD` | `config` | Backend | Successes required to close half-open currency circuit breaker | application default | `INTERNAL` | Payments operator | N/A |
| `CIRCUIT_FAILURE_THRESHOLD` | `config` | Backend | Consecutive failures to open the generic circuit breaker | `5` | `INTERNAL` | Platform | N/A |
| `CIRCUIT_RESET_TIMEOUT_MS` | `config` | Backend | Generic circuit-breaker reset timeout (ms) | `30000` | `INTERNAL` | Platform | N/A |
| `CIRCUIT_HALF_OPEN_SUCCESS_THRESHOLD` | `config` | Backend | Successes required to close generic half-open circuit breaker | `2` | `INTERNAL` | Platform | N/A |
| `CURRENCY_CB_FAILURE_THRESHOLD` | `config` | Backend | Failure threshold for the price-feed circuit breaker | application default | `INTERNAL` | Payments operator | N/A |
| `CURRENCY_CB_RESET_TIMEOUT_MS` | `config` | Backend | Reset timeout for the price-feed circuit breaker (ms) | application default | `INTERNAL` | Payments operator | N/A |
| `CURRENCY_CB_SUCCESS_THRESHOLD` | `config` | Backend | Success threshold to close the price-feed circuit breaker | application default | `INTERNAL` | Payments operator | N/A |
| `PROVIDER_DEFAULT_TIMEOUT_MS` | `config` | Backend | Default timeout for outbound provider requests (ms) | application default | `INTERNAL` | Platform | N/A |
| `PROVIDER_DEFAULT_MAX_ATTEMPTS` | `config` | Backend | Default maximum retry attempts for outbound provider requests | application default | `INTERNAL` | Platform | N/A |
| `PROVIDER_DEFAULT_BASE_DELAY_MS` | `config` | Backend | Default initial retry delay for outbound provider requests (ms) | application default | `INTERNAL` | Platform | N/A |
| `PROVIDER_DEFAULT_MAX_DELAY_MS` | `config` | Backend | Default maximum retry backoff for outbound provider requests (ms) | application default | `INTERNAL` | Platform | N/A |

---

## Redis, Queues & Distributed Coordination

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `REDIS_HOST` | `config` | Backend / Docker | Redis hostname; when unset, falls back to MongoDB retry and in-process limiters | unset | `RESTRICTED` | Platform | N/A |
| `REDIS_PORT` | `config` | Backend / Docker | Redis server port | `6379` | `INTERNAL` | Platform | N/A |
| `REDIS_PASSWORD` | `secret` | Backend / Docker | Redis AUTH password | unset | `SECRET` | Platform | [90 days](secret-rotation-schedule.md#admin-and-infrastructure-credentials) |
| `REDIS_REQUIRED` | `feature flag` | Backend | Require a ready Redis connection at startup instead of falling back | `false` | `INTERNAL` | Platform | N/A |
| `REDIS_STARTUP_TIMEOUT_MS` | `config` | Backend | Maximum wait for Redis readiness during startup (ms) | application default | `INTERNAL` | Platform | N/A |
| `REDIS_CACHE_TIMEOUT_MS` | `config` | Backend | Timeout for Redis cache read/write operations (ms) | application default | `INTERNAL` | Platform | N/A |
| `REDIS_CHECK_TIMEOUT_MS` | `config` | Backend | Timeout for Redis health-check probes (ms) | application default | `INTERNAL` | Platform | N/A |
| `REDIS_LOG_THROTTLE_MS` | `config` | Backend | Minimum interval between repeated Redis connection log lines (ms) | `60000` | `INTERNAL` | Platform | N/A |
| `REDIS_RECONNECT_MAX_ATTEMPTS` | `config` | Backend | Maximum Redis reconnect attempts before circuit trips | `8` | `INTERNAL` | Platform | N/A |
| `REDIS_RECONNECT_BASE_DELAY_MS` | `config` | Backend | Initial Redis reconnect backoff delay (ms) | `500` | `INTERNAL` | Platform | N/A |
| `REDIS_RECONNECT_MAX_DELAY_MS` | `config` | Backend | Maximum Redis reconnect backoff delay (ms) | `30000` | `INTERNAL` | Platform | N/A |
| `LEADER_LOCK_TTL_MS` | `config` | Backend | Distributed leader-election lock lease TTL (ms) | `30000` | `INTERNAL` | Platform | N/A |
| `LEADER_RENEW_INTERVAL_MS` | `config` | Backend | Leader-election lease renewal interval (ms) | `15000` | `INTERNAL` | Platform | N/A |
| `LEADER_ACQUIRE_INTERVAL_MS` | `config` | Backend | Interval for non-leader replicas to attempt lock acquisition (ms) | `10000` | `INTERNAL` | Platform | N/A |
| `RETRIES_ENABLED` | `feature flag` | Backend | Enable or disable the BullMQ transaction retry queue | `true` | `INTERNAL` | Ops | N/A |
| `RETRY_INTERVAL_MS` | `config` | Backend | MongoDB fallback retry worker polling interval (ms) | `60000` | `INTERNAL` | Payments operator | N/A |
| `RETRY_MAX_ATTEMPTS` | `config` | Backend | MongoDB fallback retry worker maximum attempts | `10` | `INTERNAL` | Payments operator | N/A |
| `MAX_RETRY_ATTEMPTS` | `config` | Backend | BullMQ transaction retry maximum attempts | `10` | `INTERNAL` | Payments operator | N/A |
| `INITIAL_RETRY_DELAY_MS` | `config` | Backend | BullMQ initial retry delay (ms) | `60000` | `INTERNAL` | Payments operator | N/A |
| `MAX_RETRY_DELAY_MS` | `config` | Backend | BullMQ maximum retry delay cap (ms) | `3600000` | `INTERNAL` | Payments operator | N/A |
| `RETRY_BACKOFF_MULTIPLIER` | `config` | Backend | Exponential backoff factor for BullMQ retries | `2` | `INTERNAL` | Payments operator | N/A |
| `RETRY_JITTER_RATIO` | `config` | Backend | Random jitter ratio applied to BullMQ retry delays | `0.2` | `INTERNAL` | Payments operator | N/A |
| `DLQ_ENABLED` | `feature flag` | Backend | Enable dead-letter queue routing for exhausted jobs | `true` | `INTERNAL` | Ops | N/A |
| `DLQ_MAX_AGE_MS` | `config` | Backend | Dead-letter queue entry retention window (ms) | `604800000` | `INTERNAL` | Ops | N/A |
| `QUEUE_CONCURRENCY` | `config` | Backend | BullMQ retry worker concurrency | `5` | `INTERNAL` | Platform | N/A |
| `TX_QUEUE_CONCURRENCY` | `config` | Backend | Transaction processing queue worker concurrency | `5` | `INTERNAL` | Platform | N/A |
| `TX_QUEUE_HEARTBEAT_INTERVAL_MS` | `config` | Backend | Transaction queue worker heartbeat interval (ms) | application default | `INTERNAL` | Platform | N/A |
| `QUEUE_LOCK_DURATION_MS` | `config` | Backend | BullMQ job lock duration (ms) | `30000` | `INTERNAL` | Platform | N/A |
| `QUEUE_STALLED_INTERVAL_MS` | `config` | Backend | BullMQ stalled-job check interval (ms) | `30000` | `INTERNAL` | Platform | N/A |
| `QUEUE_MAX_STALLED_COUNT` | `config` | Backend | Maximum stalled recoveries before permanently failing a job | `2` | `INTERNAL` | Platform | N/A |
| `QUEUE_MAX_CONCURRENT` | `config` | Backend | Maximum concurrent request-queue operations | `50` | `INTERNAL` | Platform | N/A |
| `QUEUE_MAX_SIZE` | `config` | Backend | Maximum request-queue buffer depth | `1000` | `INTERNAL` | Platform | N/A |
| `QUEUE_DEFAULT_TIMEOUT_MS` | `config` | Backend | Default timeout for queued request operations (ms) | `30000` | `INTERNAL` | Platform | N/A |
| `MAX_QUEUE_DEPTH` | `config` | Backend | Maximum in-flight payment processing depth before returning `QUEUE_FULL` | `1000` | `INTERNAL` | Payments operator | N/A |
| `QUEUE_BACKPRESSURE_HIGH_WATER` | `config` | Backend | Queue depth threshold where backpressure alerts/throttling activate | `800` | `INTERNAL` | Payments operator | N/A |
| `QUEUE_BACKPRESSURE_LOW_WATER` | `config` | Backend | Queue depth threshold where backpressure clears | `500` | `INTERNAL` | Payments operator | N/A |
| `JOB_RECOVERY_INTERVAL_MS` | `config` | Backend | Interval for scanning interrupted jobs for recovery (ms) | application default | `INTERNAL` | Platform | N/A |
| `JOB_RECOVERY_BASE_DELAY_MS` | `config` | Backend | Initial backoff delay for recovered jobs (ms) | application default | `INTERNAL` | Platform | N/A |
| `JOB_RECOVERY_MAX_DELAY_MS` | `config` | Backend | Maximum backoff delay for recovered jobs (ms) | application default | `INTERNAL` | Platform | N/A |
| `JOB_RECOVERY_MAX_RETRIES` | `config` | Backend | Maximum recovery attempts for interrupted jobs | application default | `INTERNAL` | Platform | N/A |
| `WORKER_HEARTBEAT_GRACE_MS` | `config` | Backend | Grace window before marking a silent worker stale (ms) | application default | `INTERNAL` | Ops | N/A |
| `OUTBOX_DISPATCH_INTERVAL_MS` | `config` | Backend | Transactional outbox dispatcher polling interval (ms) | `5000` | `INTERNAL` | Ops | N/A |
| `OUTBOX_LOCK_TTL_MS` | `config` | Backend | Lease duration for claiming an outbox event record (ms) | `30000` | `INTERNAL` | Ops | N/A |
| `OUTBOX_MAX_RETRIES` | `config` | Backend | Maximum dispatch retries per outbox event | application default | `INTERNAL` | Ops | N/A |
| `OUTBOX_PROCESSED_TTL_SECONDS` | `config` | Backend | Retention TTL for successfully dispatched outbox records (seconds) | application default | `INTERNAL` | Ops | N/A |
| `REPORT_QUEUE_CONCURRENCY` | `config` | Backend | Async report generation worker concurrency | `2` | `INTERNAL` | Ops | N/A |
| `REPORT_JOB_TTL_MS` | `config` | Backend | Async report job metadata retention window (ms) | `21600000` | `INTERNAL` | Ops | N/A |
| `REPORTS_S3_BUCKET` | `config` | Backend | Private S3 bucket storing generated async report artifacts | unset | `RESTRICTED` | Platform / ops | N/A |
| `REPORTS_S3_REGION` | `config` | Backend | S3 region for report artifacts (falls back to `AWS_REGION`) | unset | `INTERNAL` | Platform / ops | N/A |
| `REPORTS_S3_ENDPOINT` | `config` | Backend | Optional S3-compatible endpoint override (MinIO/LocalStack) | unset | `RESTRICTED` | Platform / ops | N/A |

---

## Payments, Idempotency, Precision & Currency Conversion

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `IDEMPOTENCY_KEY_TTL_SECONDS` | `config` | Backend | Stored idempotency-key retention window (seconds) | `86400` | `INTERNAL` | Payments operator | N/A |
| `IDEMPOTENCY_IN_FLIGHT_TTL_MS` | `config` | Backend | In-flight idempotency reservation lock timeout (ms) | `30000` | `INTERNAL` | Payments operator | N/A |
| `PAYMENT_INTENT_TTL_SECONDS` | `config` | Backend | MongoDB TTL index lifetime for abandoned payment intents (seconds) | `86400` | `INTERNAL` | Payments operator | N/A |
| `PAYMENT_INTENT_TTL_MS` | `config` | Backend | Runtime payment-intent expiration window (ms) | `86400000` | `INTERNAL` | Payments operator | N/A |
| `MIN_PAYMENT_AMOUNT` | `config` | Backend | Minimum accepted payment amount in XLM/USDC | `0.01` | `INTERNAL` | Payments operator | N/A |
| `MAX_PAYMENT_AMOUNT` | `config` | Backend | Maximum accepted payment amount in XLM/USDC | `100000` | `INTERNAL` | Payments operator | N/A |
| `MIN_TRANSACTION_AMOUNT` | `config` | Backend | Lower bound for amount normalizer transaction validation | `0.0000001` | `INTERNAL` | Payments operator | N/A |
| `MAX_TRANSACTION_AMOUNT` | `config` | Backend | Upper bound for amount normalizer transaction validation | `100000000000` | `INTERNAL` | Payments operator | N/A |
| `DECIMAL_PRECISION` | `config` | Backend | Decimal.js precision for fixed-point Stellar math | `20` | `INTERNAL` | Payments operator | N/A |
| `MAX_DISPLAY_DECIMALS` | `config` | Backend | Maximum decimal places formatted for display | `7` | `INTERNAL` | Payments operator | N/A |
| `AMOUNT_STRICT_VALIDATION` | `feature flag` | Backend | Enforce strict decimal/precision validation on inbound payment amounts | `true` | `INTERNAL` | Payments operator | N/A |
| `PAYMENT_LIMITS_CACHE_TTL_MS` | `config` | Backend | In-process cache lifetime for per-school payment limits (ms) | `30000` | `INTERNAL` | Payments operator | N/A |
| `PAYMENT_LIMITS_READ_TIMEOUT_MS` | `config` | Backend | Database read timeout when loading payment limits (ms) | application default | `INTERNAL` | Payments operator | N/A |
| `STUDENT_BALANCE_LOCK_TTL_MS` | `config` | Backend | Distributed lock duration for per-student balance updates (ms) | `15000` | `INTERNAL` | Payments operator | N/A |
| `STUDENT_QUOTA_UPGRADE_URL` | `config` | Backend | Optional hosted subscription upgrade link returned when quota is reached | unset | `PUBLIC` | Product | On URL change |
| `DEFAULT_FIAT_CURRENCY` | `config` | Backend | Default fiat currency code for conversion snapshots | `USD` | `PUBLIC` | Product | N/A |
| `ALLOWED_FIAT_CURRENCIES` | `config` | Backend | Optional comma-separated allowlist of supported fiat codes | application allowlist | `INTERNAL` | Product | N/A |
| `PRICE_CACHE_TTL_MS` | `config` | Backend | Fresh exchange-rate cache lifetime (ms) | `60000` | `INTERNAL` | Payments operator | N/A |
| `PRICE_STALE_THRESHOLD_MS` | `config` | Backend | Maximum age for serving stale fallback exchange rates (ms) | `3600000` | `INTERNAL` | Payments operator | N/A |
| `SUPPORTED_CURRENCIES_TTL_MS` | `config` | Backend | Cache lifetime for supported fiat currency metadata (ms) | `3600000` | `INTERNAL` | Payments operator | N/A |
| `CURRENCY_LRU_MAX_SIZE` | `config` | Backend | Maximum entries in the per-process fiat conversion LRU cache | `50` | `INTERNAL` | Payments operator | N/A |
| `COINGECKO_API_KEY` | `secret` | Backend | Optional CoinGecko Pro API key for higher exchange-rate quotas | unset | `SECRET` | Integrations | [365 days](secret-rotation-schedule.md#api-keys--external-tokens) |

---

## Request Limits, Rate Limiting & Validation

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `RATE_LIMIT_WINDOW_MS` | `config` | Backend | Global API rate-limit window (ms) | `60000` | `INTERNAL` | App operator | N/A |
| `RATE_LIMIT_MAX_REQUESTS` | `config` | Backend | Global maximum requests per IP per rate-limit window | `100` | `INTERNAL` | App operator | N/A |
| `VERIFY_RATE_LIMIT` | `config` | Backend | Maximum `POST /api/payments/verify` requests per minute per IP | `10` | `INTERNAL` | App operator | N/A |
| `BULK_IMPORT_RATE_LIMIT` | `config` | Backend | Maximum `POST /api/students/bulk` requests per hour per IP | `5` | `INTERNAL` | App operator | N/A |
| `BULK_IMPORT_MAX_FAILURES` | `config` | Backend | Maximum row errors recorded/tolerated in a bulk import job | application default | `INTERNAL` | App operator | N/A |
| `BULK_PAYMENT_STATUS_LIMIT` | `config` | Backend | Maximum payment IDs accepted in a single bulk-status query | application default | `INTERNAL` | App operator | N/A |
| `STUDENT_IMPORT_CONCURRENCY` | `config` | Backend | Maximum concurrent bulk student-import jobs | application default | `INTERNAL` | Platform | N/A |
| `MAX_BODY_SIZE` | `config` | Backend | Maximum JSON / URL-encoded request body size | `100kb` | `INTERNAL` | App operator | N/A |
| `JSON_MAX_DEPTH` | `config` | Backend | Maximum JSON object nesting depth accepted by request sanitizer | `10` | `INTERNAL` | App operator | N/A |
| `JSON_MAX_ARRAY_LENGTH` | `config` | Backend | Maximum JSON array length accepted by request sanitizer | `100` | `INTERNAL` | App operator | N/A |
| `CSV_MAX_SIZE_BYTES` | `config` | Backend | Maximum CSV bulk-import upload size in bytes | `5242880` | `INTERNAL` | App operator | N/A |
| `CSV_MAX_ROWS` | `config` | Backend | Maximum rows permitted in a single CSV import | `10000` | `INTERNAL` | App operator | N/A |
| `CSV_MAX_COLUMNS` | `config` | Backend | Maximum columns permitted in a single CSV import | `20` | `INTERNAL` | App operator | N/A |
| `CSV_MAX_FIELD_LENGTH` | `config` | Backend | Maximum character length of a single CSV field | application default | `INTERNAL` | App operator | N/A |
| `REPORT_MAX_RANGE_DAYS` | `config` | Backend | Maximum date range span allowed for report queries (days) | `366` | `INTERNAL` | Ops | N/A |
| `LARGE_REPORT_THRESHOLD_DAYS` | `config` | Backend | Date-range threshold switching reports from synchronous to async mode (days) | `30` | `INTERNAL` | Ops | N/A |

---

## Schedulers, Reconciliation & Data Retention

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `CONSISTENCY_CHECK_INTERVAL_MS` | `config` | Backend | Periodic consistency-checker scheduler interval (ms) | `300000` | `INTERNAL` | Ops | N/A |
| `RECONCILIATION_INTERVAL_MS` | `config` | Backend | Payment reconciliation scheduler interval (ms) | `86400000` | `INTERNAL` | Payments operator | N/A |
| `RECONCILIATION_CRON` | `config` | Backend | Cron schedule (UTC) for daily Stellar settlement reconciliation | `55 23 * * *` | `INTERNAL` | Payments operator | N/A |
| `RECONCILIATION_DRIFT_THRESHOLD` | `config` | Backend | Percent drift threshold triggering reconciliation alerts | `0.5` | `INTERNAL` | Payments operator | N/A |
| `RECONCILIATION_SLACK_WEBHOOK_URL` | `config` | Backend | Incoming Slack webhook URL for settlement discrepancy notifications | unset | `RESTRICTED` | Ops | On URL change |
| `RECONCILIATION_BATCH_SIZE` | `config` | Backend | Batch size for paginated reconciliation passes | `500` | `INTERNAL` | Payments operator | N/A |
| `RECONCILIATION_LOCAL_PAGE_SIZE` | `config` | Backend | Page size for local MongoDB reconciliation reads | application default | `INTERNAL` | Payments operator | N/A |
| `RECONCILIATION_MAX_DISCREPANCIES` | `config` | Backend | Maximum discrepancy entries retained per reconciliation run | application default | `INTERNAL` | Payments operator | N/A |
| `RECONCILIATION_MAX_RANGE_DAYS` | `config` | Backend | Maximum time window covered in one reconciliation run (days) | application default | `INTERNAL` | Payments operator | N/A |
| `RECONCILIATION_CHAIN_LOOKBACK_DAYS` | `config` | Backend | Horizon lookback window when computing on-chain totals (days) | `90` | `INTERNAL` | Payments operator | N/A |
| `RECONCILIATION_CHAIN_TOTAL_TTL_SEC` | `config` | Backend | Cache TTL for computed per-school on-chain totals (seconds) | `300` | `INTERNAL` | Payments operator | N/A |
| `STUCK_PAYMENT_THRESHOLD_MS` | `config` | Backend | Age before a `SUBMITTED` payment is eligible for reconciliation (ms) | `600000` | `INTERNAL` | Payments operator | N/A |
| `STUCK_PAYMENT_RECONCILIATION_INTERVAL_MS` | `config` | Backend | Scheduled stuck-payment reconciliation interval (ms) | `900000` | `INTERNAL` | Payments operator | N/A |
| `STUCK_PAYMENT_RECONCILIATION_MAX_BATCH` | `config` | Backend | Maximum stuck payments reconciled per pass | `100` | `INTERNAL` | Payments operator | N/A |
| `PAYMENT_RECONCILIATION_MISMATCH_RATE_THRESHOLD` | `config` | Backend | Alert threshold for reconciliation mismatch rate (0–1) | `0.1` | `INTERNAL` | Payments operator | N/A |
| `METRICS_RECONCILE_INTERVAL_MS` | `config` | Backend | Metrics rollup reconciliation interval (ms) | `21600000` | `INTERNAL` | Ops | N/A |
| `DAILY_METRICS_TTL_SECONDS` | `config` | Backend | Retention period for daily metric rollup documents (seconds) | `34560000` | `INTERNAL` | Ops | N/A |
| `SESSION_CLEANUP_INTERVAL_MS` | `config` | Backend | Expired refresh-token session cleanup interval (ms) | `3600000` | `INTERNAL` | Ops | N/A |
| `AUDIT_LOG_RETENTION_DAYS` | `config` | Backend | Runtime audit-log cleanup retention window (days) | `730` | `INTERNAL` | Compliance | On policy change |
| `AUDIT_LOG_TTL_DAYS` | `config` | Backend / migrations | MongoDB TTL index retention period for audit logs (days) | `730` | `INTERNAL` | Compliance | On policy change |
| `STUDENT_PII_RETENTION_DAYS` | `config` | Backend | Days before inactive student PII becomes eligible for anonymization | `2555` | `INTERNAL` | Compliance | On policy change |
| `PAYMENT_MEMO_RETENTION_DAYS` | `config` | Backend | Retention period for stored payment memo fields (days) | `1825` | `INTERNAL` | Compliance | On policy change |
| `DATA_RETENTION_INTERVAL_MS` | `config` | Backend | Interval between scheduled data-retention passes (ms) | `86400000` | `INTERNAL` | Compliance / ops | N/A |
| `DATA_RETENTION_AUTO_PURGE` | `feature flag` | Backend | Automatically purge retention-eligible records after dry-run review | `false` | `INTERNAL` | Compliance / ops | N/A |
| `REMINDER_LOG_TTL_SECONDS` | `config` | Backend | Reminder log collection TTL retention (seconds) | `7776000` | `INTERNAL` | Compliance | On policy change |
| `STUDENT_FEE_HISTORY_CAP` | `config` | Backend | Maximum fee entries kept inline on a student document before archiving | `100` | `INTERNAL` | Compliance | N/A |
| `DISPUTE_SLA_HOURS` | `config` | Backend | Hours before an open dispute breaches SLA and escalates | `72` | `INTERNAL` | Ops | On SLA change |
| `DEFAULT_SCHOOL_ID` | `config` | Scripts / migrations | Default school identifier used by legacy migration scripts | `SCH-DEFAULT` | `RESTRICTED` | App operator | N/A |
| `SEED_SCHOOL_ID` | `config` | Scripts | School ID created by demo/test seed scripts | unset | `RESTRICTED` | App operator | N/A |
| `SEED_SCHOOL_NAME` | `config` | Scripts | Display name used by demo/test seed scripts | unset | `INTERNAL` | App operator | N/A |
| `SEED_SCHOOL_SLUG` | `config` | Scripts | URL slug used by demo/test seed scripts | unset | `INTERNAL` | App operator | N/A |

---

## Webhooks

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `PAYMENT_WEBHOOK_URL` | `config` | Backend | Optional legacy single-school outbound payment webhook URL | unset | `RESTRICTED` | Integrations | On URL change |
| `WEBHOOK_URL` | `config` | Docker / backup | Optional webhook URL for backup failure alerts | unset | `RESTRICTED` | Ops | On URL change |
| `WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS` | `config` | Backend | Maximum age accepted for inbound webhook timestamps (seconds) | `300` | `INTERNAL` | Security | N/A |
| `WEBHOOK_REPLAY_WINDOW_S` | `config` | Backend | Outbound webhook replay protection window (seconds) | `300` | `INTERNAL` | Security | N/A |
| `WEBHOOK_NONCE_TTL_SECONDS` | `config` | Backend | Retention period for inbound webhook replay-prevention nonces (seconds) | `86400` | `INTERNAL` | Security | N/A |
| `WEBHOOK_REPLAY_NONCES_LOCAL` | `feature flag` | Backend | Use in-process local nonce cache when Redis is unavailable | `false` | `INTERNAL` | Security | N/A |
| `WEBHOOK_MAX_ATTEMPTS` | `config` | Backend | Maximum delivery attempts per outbound webhook event | `3` | `INTERNAL` | Ops | N/A |
| `WEBHOOK_LEASE_TIMEOUT_MS` | `config` | Backend | Lease timeout for claiming a pending webhook delivery (ms) | `30000` | `INTERNAL` | Ops | N/A |
| `WEBHOOK_RETRY_INTERVAL_MS` | `config` | Backend | Webhook retry scheduler polling interval (ms) | `60000` | `INTERNAL` | Ops | N/A |
| `WEBHOOK_MAX_BACKOFF_MS` | `config` | Backend | Maximum exponential backoff delay for webhook retries (ms) | application default | `INTERNAL` | Ops | N/A |
| `WEBHOOK_DELIVERY_TTL_SECONDS` | `config` | Backend | Optional override for webhook delivery log TTL (seconds) | `604800` | `INTERNAL` | Compliance | On policy change |
| `WEBHOOK_DELIVERY_RETENTION_DAYS` | `config` | Backend | Retention period for webhook delivery history (days) | `7` | `INTERNAL` | Compliance | On policy change |

---

## Email, Reminders, SMS & Alerts

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `REMINDER_INTERVAL_MS` | `config` | Backend | Fee reminder scheduler run interval (ms) | `3600000` | `INTERNAL` | Ops | N/A |
| `REMINDER_COOLDOWN_HOURS` | `config` | Backend | Minimum hours between consecutive reminders to the same student | `48` | `INTERNAL` | Ops | N/A |
| `REMINDER_MAX_COUNT` | `config` | Backend | Maximum automated fee reminders sent per student | `5` | `INTERNAL` | Ops | N/A |
| `REMINDER_CRON` | `config` | Backend | Cron schedule for instalment due-date reminder job | `0 8 * * *` | `INTERNAL` | Ops | N/A |
| `INSTALMENT_REMINDER_WINDOW_DAYS` | `config` | Backend | Comma-separated days before due date to send instalment reminders | `3,1` | `INTERNAL` | Ops | N/A |
| `GRACE_PERIOD_DAYS` | `config` | Backend | Days after due date before an overdue instalment enters grace period | `3` | `INTERNAL` | Ops | N/A |
| `EMAIL_UNSUBSCRIBE_SECRET` | `secret` | Backend | Dedicated HMAC signing key for email unsubscribe links | unset | `SECRET` | Security | [90 days](secret-rotation-schedule.md#internal-encryption-and-signing-keys) |
| `EMAIL_PROVIDER` | `config` | Backend | Email delivery provider (`console`, `smtp`, `ses`, or `sendgrid`) | `console` | `INTERNAL` | Integrations | N/A |
| `EMAIL_MAX_RETRIES` | `config` | Backend | Maximum send retries for transient email errors | `3` | `INTERNAL` | Integrations | N/A |
| `EMAIL_RETRY_BASE_MS` | `config` | Backend | Initial retry backoff for email delivery (ms) | `500` | `INTERNAL` | Integrations | N/A |
| `EMAIL_RETRY_MAX_MS` | `config` | Backend | Maximum retry backoff for email delivery (ms) | `30000` | `INTERNAL` | Integrations | N/A |
| `EMAIL_PROVIDER_WEBHOOK_SECRET` | `secret` | Backend | Shared secret verifying inbound email-provider delivery webhooks | unset | `SECRET` | Integrations | [365 days](secret-rotation-schedule.md#api-keys--external-tokens) |
| `EMAIL_WEBHOOK_SECRET` | `secret` | Backend | Shared secret verifying bounce and complaint webhook routes | unset | `SECRET` | Integrations | [365 days](secret-rotation-schedule.md#api-keys--external-tokens) |
| `SMTP_HOST` | `config` | Backend | SMTP server hostname when `EMAIL_PROVIDER` is `smtp` | unset | `RESTRICTED` | Integrations | On provider change |
| `SMTP_PORT` | `config` | Backend | SMTP server port | `587` | `INTERNAL` | Integrations | N/A |
| `SMTP_SECURE` | `config` | Backend | Use implicit TLS from connection start (`true`/`false`) | `false` | `INTERNAL` | Integrations | N/A |
| `SMTP_USER` | `config` | Backend | SMTP authentication username | unset | `RESTRICTED` | Integrations | On credential rotation |
| `SMTP_PASS` | `secret` | Backend | SMTP authentication password or app password | unset | `CRITICAL` | Integrations | [365 days](secret-rotation-schedule.md#api-keys--external-tokens) |
| `SMTP_FROM` | `config` | Backend | Default sender address for outbound emails | `noreply@stellaredupay.com` | `INTERNAL` | Integrations | On domain change |
| `SMTP_FROM_EMAIL` | `config` | Backend | Sender email for admin alert emails (falls back to `SMTP_USER`) | unset | `INTERNAL` | Integrations | On domain change |
| `SENDGRID_API_KEY` | `secret` | Backend | SendGrid API key when `EMAIL_PROVIDER` is `sendgrid` | unset | `CRITICAL` | Integrations | [365 days](secret-rotation-schedule.md#api-keys--external-tokens) |
| `AWS_REGION` | `config` | Backend | AWS region for SES email delivery and S3 report storage | unset | `PUBLIC` | Integrations / platform | N/A |
| `TWILIO_ACCOUNT_SID` | `config` | Backend | Twilio Account SID for SMS and WhatsApp notifications | unset | `RESTRICTED` | Integrations | On account change |
| `TWILIO_AUTH_TOKEN` | `secret` | Backend | Twilio authentication token | unset | `CRITICAL` | Integrations | [365 days](secret-rotation-schedule.md#api-keys--external-tokens) |
| `TWILIO_FROM_NUMBER` | `config` | Backend | E.164 SMS sender phone number provisioned in Twilio | unset | `RESTRICTED` | Integrations | On number change |
| `TWILIO_WHATSAPP_FROM` | `config` | Backend | Twilio WhatsApp sender identifier (`whatsapp:+...`) | unset | `RESTRICTED` | Integrations | On number change |
| `ADMIN_ALERT_EMAIL` | `config` | Backend | Recipient email for warning and critical admin alerts | unset | `RESTRICTED` | Ops | On team change |
| `ADMIN_ALERT_WEBHOOK_URL` | `config` | Backend | Webhook URL receiving critical admin alerts | unset | `RESTRICTED` | Ops | On URL change |

---

## Logging, Monitoring & Observability

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `LOG_LEVEL` | `config` | Backend | Initial structured log verbosity (`error`, `warn`, `info`, `debug`) | `info` | `INTERNAL` | Ops | N/A |
| `LOG_MAX_SIZE` | `config` | Backend | Maximum size of each rotated log file | `100m` | `INTERNAL` | Ops | N/A |
| `LOG_MAX_FILES` | `config` | Backend | Count or age of rotated log files retained | `14d` | `INTERNAL` | Ops / compliance | N/A |
| `LOG_REDACT_FIELDS` | `config` | Backend | Comma-separated request fields redacted from logs | `txHash,studentId,memo,senderAddress` | `INTERNAL` | Security | N/A |
| `LOG_REQUEST_HEADERS` | `feature flag` | Backend | Include redacted HTTP headers in request logs | `false` | `INTERNAL` | Security / ops | N/A |
| `LOG_SHIPPING_URL` | `config` | Backend | Optional external log collector endpoint | unset | `RESTRICTED` | Ops | On endpoint change |
| `LOG_SHIPPING_TIMEOUT_MS` | `config` | Backend | Timeout for forwarding log batches to collector (ms) | application default | `INTERNAL` | Ops | N/A |
| `SSE_HEARTBEAT_MS` | `config` | Backend | Keepalive heartbeat interval for SSE payment streams (ms) | `15000` | `INTERNAL` | Platform | N/A |
| `SSE_MAX_CONNECTIONS_PER_SCHOOL` | `config` | Backend | Per-school concurrent SSE connection cap | `100` | `INTERNAL` | Platform | N/A |
| `METRICS_TOKEN` | `secret` | Backend / monitoring | Bearer credential required to scrape `GET /metrics` | unset | `SECRET` | Security / ops | [90 days](secret-rotation-schedule.md#admin-and-infrastructure-credentials) |
| `METRICS_BEARER_TOKEN` | `secret` | Backend / monitoring | Alternate bearer credential for Prometheus metrics scraping | unset | `SECRET` | Security / ops | [90 days](secret-rotation-schedule.md#admin-and-infrastructure-credentials) |
| `SWAGGER_ENABLED` | `feature flag` | Backend | Toggle `/api/docs` Swagger UI (disabled in production by default) | enabled outside prod | `PUBLIC` | Ops | N/A |
| `GRAFANA_PASSWORD` | `secret` | Monitoring | Grafana admin password for `docker-compose.monitoring.yml` | required in monitoring stack | `SECRET` | Ops | [90 days](secret-rotation-schedule.md#admin-and-infrastructure-credentials) |

---

## Docker Compose, Backups & CI Tooling

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `BACKEND_MEM_LIMIT` | `config` | Docker | Backend container memory limit | `512m` | `INTERNAL` | Platform | On capacity change |
| `BACKEND_CPUS` | `config` | Docker | Backend container CPU quota | `1.0` | `INTERNAL` | Platform | On capacity change |
| `FRONTEND_MEM_LIMIT` | `config` | Docker | Frontend container memory limit | `256m` | `INTERNAL` | Platform | On capacity change |
| `FRONTEND_CPUS` | `config` | Docker | Frontend container CPU quota | `0.5` | `INTERNAL` | Platform | On capacity change |
| `MONGO_MEM_LIMIT` | `config` | Docker | MongoDB container memory limit | `1g` | `INTERNAL` | Platform | On capacity change |
| `MONGO_CPUS` | `config` | Docker | MongoDB container CPU quota | `1.0` | `INTERNAL` | Platform | On capacity change |
| `REDIS_MEM_LIMIT` | `config` | Docker | Redis container memory limit | `128m` | `INTERNAL` | Platform | On capacity change |
| `BACKUP_DIR` | `config` | Docker / backup | Host directory mounted for MongoDB backup archives | `./backups` | `INTERNAL` | Platform / database | N/A |
| `RETAIN_DAYS` | `config` | Docker / backup | Number of days to retain backup archives before pruning | `7` | `INTERNAL` | Platform / compliance | On policy change |
| `MIN_BACKUP_SIZE` | `config` | Docker / backup | Minimum expected backup archive size in bytes before corrupt alert | `1024` | `INTERNAL` | Platform / database | N/A |
| `BACKUP_NOTIFY_TOKEN` | `secret` | Backend / backup | Bearer credential authenticating backup-heartbeat and alert notifications | unset | `SECRET` | Platform / database | [365 days](secret-rotation-schedule.md#api-keys--external-tokens) |
| `BUNDLE_MAX_CHUNK_KB` | `config` | CI / scripts | Optional maximum JavaScript chunk budget checked in CI (KB) | script default | `INTERNAL` | Frontend | N/A |
| `BUNDLE_MAX_INITIAL_GZIP_KB` | `config` | CI / scripts | Optional maximum initial bundle gzip budget checked in CI (KB) | script default | `INTERNAL` | Frontend | N/A |
| `BUNDLE_MAX_ROUTE_INITIAL_KB` | `config` | CI / scripts | Optional per-route initial bundle budget checked in CI (KB) | script default | `INTERNAL` | Frontend | N/A |
| `BUNDLE_MAX_SHARED_KB` | `config` | CI / scripts | Optional shared-chunk bundle budget checked in CI (KB) | script default | `INTERNAL` | Frontend | N/A |
| `DEPENDENCY_REPORT_OUTPUT` | `config` | Scripts / CI | Optional file path for the dependency compliance report script | stdout / default | `INTERNAL` | Platform | N/A |

---

## Frontend (Next.js)

> All `NEXT_PUBLIC_*` variables are embedded into the browser bundle at build time. **They must never be classified as `secret` or contain sensitive credentials.**

| Variable | Classification | Service | Purpose | Default | Sensitivity | Rotation Owner | Rotation Schedule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `config` | Frontend / Docker | Frontend API base URL (`/api` uses same-origin proxy) | `/api` | `PUBLIC` | Frontend / platform | On API endpoint change |
| `NEXT_PUBLIC_STELLAR_NETWORK` | `config` | Frontend | Stellar network indicator shown in UI (`testnet` or `mainnet`) | `testnet` | `PUBLIC` | App operator | On environment promotion |
| `NEXT_PUBLIC_REQUEST_TIMEOUT_MS` | `config` | Frontend | Frontend API client request timeout (ms) | `15000` | `PUBLIC` | Frontend | N/A |
| `BACKEND_PROXY_TARGET` | `config` | Frontend (dev) | Upstream backend origin for Next.js `/api` proxy rewrites | `http://localhost:5000` | `INTERNAL` | Frontend / platform | N/A |
| `NEXT_PUBLIC_FEATURE_PAYMENT_PLANS` | `feature flag` | Frontend | Enable payment plans UI capability | `false` | `PUBLIC` | Product | N/A |
| `NEXT_PUBLIC_FEATURE_FEE_ADJUSTMENTS` | `feature flag` | Frontend | Enable fee adjustments UI capability | `false` | `PUBLIC` | Product | N/A |
| `NEXT_PUBLIC_FEATURE_DISPUTES` | `feature flag` | Frontend | Enable dispute management UI capability | `false` | `PUBLIC` | Product | N/A |
| `NEXT_PUBLIC_FEATURE_REFUNDS` | `feature flag` | Frontend | Enable refunds UI capability | `false` | `PUBLIC` | Product | N/A |
| `NEXT_PUBLIC_FEATURE_MULTI_ASSET` | `feature flag` | Frontend | Enable multi-asset UI capability | `false` | `PUBLIC` | Product | N/A |
| `NEXT_PUBLIC_FEATURE_PAYMENT_VERIFICATION` | `feature flag` | Frontend | Enable manual payment verification UI capability | `false` | `PUBLIC` | Product | N/A |
| `NEXT_PUBLIC_FEATURE_BULK_STUDENT_IMPORT` | `feature flag` | Frontend | Enable bulk CSV student import UI capability | `false` | `PUBLIC` | Product | N/A |
| `NEXT_PUBLIC_FEATURE_SOURCE_VALIDATION` | `feature flag` | Frontend | Enable source wallet validation rules UI capability | `false` | `PUBLIC` | Product | N/A |

---

## Variables That Must Never Appear in Logs or Commits

Every variable classified as `secret` (`CRITICAL` or `SECRET` sensitivity) must be stored in a secret manager or Kubernetes Secret and must never be committed or logged. Treat any exposure as a security incident and follow [`docs/secret-rotation-schedule.md`](secret-rotation-schedule.md) immediately. See [`docs/data-classification.md`](data-classification.md) for the full redaction policy.

The `requestLogger` middleware automatically redacts `LOG_REDACT_FIELDS` from request logs, and `backend/src/utils/redactConfig.js` (`redactConfig` / `redactLogValue`) scrubs sensitive keys from configuration and log dumps.

---

## Secret Rotation Runbooks

| Secret Category | Schedule & Runbook |
| --- | --- |
| `JWT_SECRET` | [`docs/secret-rotation-schedule.md#jwt_secret`](secret-rotation-schedule.md#jwt_secret) · `scripts/rotate-jwt-secret.js` |
| `SIGNER_MASTER_KEY` | [`docs/secret-rotation-schedule.md#signer_master_key`](secret-rotation-schedule.md#signer_master_key) · [`docs/runbooks/signer-key-rotation.md`](runbooks/signer-key-rotation.md) |
| `WEBHOOK_SECRET_ENCRYPTION_KEY` | [`docs/secret-rotation-schedule.md#webhook_secret_encryption_key`](secret-rotation-schedule.md#webhook_secret_encryption_key) · `scripts/rotate-webhook-encryption-key.js` |
| Internal encryption & signing keys | [`docs/secret-rotation-schedule.md#internal-encryption-and-signing-keys`](secret-rotation-schedule.md#internal-encryption-and-signing-keys) |
| Admin & infrastructure credentials | [`docs/secret-rotation-schedule.md#admin-and-infrastructure-credentials`](secret-rotation-schedule.md#admin-and-infrastructure-credentials) |
| MongoDB credentials | [`docs/secret-rotation-schedule.md#mongodb-credentials`](secret-rotation-schedule.md#mongodb-credentials) |
| External API keys & tokens | [`docs/secret-rotation-schedule.md#api-keys--external-tokens`](secret-rotation-schedule.md#api-keys--external-tokens) |
| Secret rotation rollback | [`docs/runbooks/secret-rotation-rollback.md`](runbooks/secret-rotation-rollback.md) |

---

## Adding a New Environment Variable

Follow the full review path and checklist in [`CONTRIBUTING.md` (§ Introducing a New Environment Variable)](../CONTRIBUTING.md#-introducing-a-new-environment-variable):

1. Add the variable with a safe placeholder or empty default to `.env.example` (and `backend/.env.example` or `frontend/.env.local.example` as applicable).
2. Add a row to **this document** (`docs/environment-variables.md`) with `Classification` (`secret`, `config`, or `feature flag`), `Sensitivity`, `Rotation Owner`, and `Rotation Schedule`.
3. Update [`docs/configuration.md`](configuration.md) and [`docs/environment-reference.md`](environment-reference.md).
4. If classified as `secret`, link its `Rotation Schedule` cell to [`docs/secret-rotation-schedule.md`](secret-rotation-schedule.md), ensure redaction in `backend/src/utils/redactConfig.js`, and obtain Security/Platform reviewer approval.
5. CI automatically validates coverage, classification, and rotation-schedule links via `node scripts/validate-env-docs.js` alongside `tests/envExample.test.js` and `tests/environmentReference.test.js`.
