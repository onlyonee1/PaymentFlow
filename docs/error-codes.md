# Error Codes Taxonomy

## Overview

StellarEduPay provides a structured, versioned error taxonomy across all API endpoints. Every error response includes a stable machine-readable code, HTTP status, categorization, safe user-facing message, and retryability semantics.

Clients should evaluate the `code` and `retryable` properties to determine programmatic error handling and recovery behavior.

## Catalog completeness contract

- **Every error code the backend can emit appears in this catalog.** The inventory is derived from the payment error taxonomy (`backend/src/errors/paymentErrorTaxonomy.js`), the global status map (`backend/src/middleware/errorHandler.js`), and every emitted `code` literal across `backend/src`.
- **Every entry documents meaning, typical cause, and caller remediation**, so a caller can act without opening a support loop.
- **A new error code cannot merge without a catalog entry.** `scripts/check-error-code-catalog.js` and `tests/issue-945-error-code-catalog.test.js` cross-reference this catalog against the backend error constants and emitted literals, and fail the build on a code with no entry or an entry without caller remediation. The generated coverage report is published at `docs/reports/error-code-catalog-coverage.md`.

## Canonical Error Response Envelope

```json
{
  "success": false,
  "error": {
    "code": "AMOUNT_TOO_LOW",
    "message": "The payment amount is below the minimum allowed threshold.",
    "category": "VALIDATION",
    "retryable": false,
    "details": null
  }
}
```

## Taxonomy Reference

### 1. Validation Errors (HTTP 400 / 404)

| Error Code | HTTP Status | Retryable | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `VALIDATION_ERROR` | 400 | No | The request payload or parameter failed schema validation. | A required field is missing, mistyped, or fails its Joi/schema rule. | Fix the reported field(s) and resubmit; `details` names the offending fields. Do not retry unchanged. |
| `INVALID_AMOUNT` | 400 | No | The payment amount is invalid. | Amount is not a positive decimal number. | Send a positive decimal amount within supported precision and retry once corrected. |
| `AMOUNT_TOO_LOW` | 400 | No | The payment amount is below the minimum allowed threshold. | Amount is below the configured minimum for the asset/school. | Raise the amount to at least the advertised minimum and resubmit. |
| `AMOUNT_TOO_HIGH` | 400 | No | The payment amount exceeds the maximum allowed limit. | Amount exceeds the single-transaction limit. | Split the payment or request a limit increase, then resubmit. |
| `INVALID_HASH_FORMAT` | 400 | No | The transaction hash format is invalid. | Hash is not a 64-character hex string. | Copy the full transaction hash from the wallet submission receipt and resubmit. |
| `MISSING_MEMO` | 400 | No | The transaction is missing a required student identification memo. | No memo attached, so the payment cannot be routed to a student. | Resubmit the transaction with the student ID memo shown in the payment instructions. |
| `INVALID_MEMO` | 400 | No | The transaction memo format is invalid or unsupported. | Memo does not match the expected student identifier format. | Use the exact memo string from the payment instructions and resubmit. |
| `MISSING_XDR` | 400 | No | The transaction envelope XDR is required. | Signed transaction submission arrived without an envelope. | Attach the base64 XDR envelope produced by the wallet and retry. |
| `INVALID_DESTINATION` | 400 | No | The transaction destination does not match the school wallet. | Funds were addressed to a different account. | Re-issue the transaction to the school wallet address from the payment instructions. |
| `UNSUPPORTED_ASSET` | 400 | No | The asset used in the transaction is not supported. | Asset code is not in the supported set. | Pay with one of the accepted assets listed by the payment instructions endpoint. |
| `ASSET_NOT_ACCEPTED` | 400 | No | The asset is not accepted by this school. | The school has not enabled this asset. | Choose an asset the school accepts, or ask the school to enable it. |
| `INVALID_FEE_CATEGORY` | 400 | No | The specified fee category was not found for this student. | Fee category identifier does not exist for the student. | Re-fetch the student fee list and reference a valid category. |
| `MISSING_SCHOOL_CONTEXT` | 400 | No | School tenant context header or identifier is required. | School scope header/query is absent on a school-scoped route. | Send `X-School-ID` (or the documented school scope parameter) with the request. |
| `MISSING_IDEMPOTENCY_KEY` | 400 | No | Idempotency-Key header is required for this operation. | Mutating endpoint was called without the required header. | Generate a UUID Idempotency-Key and retry the same request with it. |
| `UNDERPAID` | 400 | No | The payment amount is less than the required fee. | On-chain amount is below the assessed fee for the student. | Top up with an additional payment that references the same student memo; check the balance endpoint before retrying. |
| `INVALID_TRANSITION` | 400 | No | The requested payment status transition is invalid. | The payment is not in a state that allows the requested action. | Re-fetch the payment, act only from its current status, and use the documented transition endpoint. |
| `STUDENT_NOT_FOUND` | 404 | No | The associated student could not be found. | Student ID does not exist in this school tenant. | Verify the student identifier with the school, then retry. |
| `PAYMENT_NOT_FOUND` | 404 | No | The requested payment was not found. | Payment reference does not exist in this tenant. | Confirm the payment id/hash and retry with the correct reference. |
| `INTENT_NOT_FOUND` | 404 | No | The requested payment intent was not found. | Intent expired, completed, or belongs to another tenant. | Create a new payment intent from the instructions endpoint. |
| `SCHOOL_NOT_FOUND` | 404 | No | The requested school was not found. | School slug/id is unknown or the school is inactive. | Confirm the school identifier from the public school directory and retry. |
| `NOT_FOUND` | 404 | No | The requested resource was not found. | Route-agnostic miss for a tenant-scoped resource. | Correct the resource identifier and retry; if it persists, confirm the resource exists for this tenant. |

### 2. Authorization Errors (HTTP 401 / 403)

| Error Code | HTTP Status | Retryable | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `UNAUTHORIZED` | 401 | No | Authentication credentials are required or invalid. | No usable session credential was supplied. | Log in again to obtain a fresh session cookie or bearer token and retry. |
| `INVALID_TOKEN` | 401 | No | The authentication token provided is invalid. | JWT is malformed or has an invalid signature. | Refresh the session and retry with the newly issued token. |
| `TOKEN_EXPIRED` | 401 | No | The authentication token has expired. | Token lifetime elapsed. | Use the refresh token to obtain a new access token, then retry. |
| `FORBIDDEN` | 403 | No | You do not have permission to perform this action. | Authenticated role lacks the required privilege. | Request the required role from the school owner or use an account that already holds it. |
| `INTENT_MISMATCH` | 403 | No | The payment intent does not belong to the authenticated school context. | Tenant boundary violation between token claims and requested intent. | Retry inside the school tenant that owns the intent. |
| `TENANT_ACCESS_DENIED` | 403 | No | Access to this school tenant is denied. | Caller is not a member of the requested tenant. | Ask an owner of that school to grant access, then retry. |

### 3. Conflict Errors (HTTP 409 / 428)

| Error Code | HTTP Status | Retryable | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `DUPLICATE_TX` | 409 | No | This transaction has already been recorded and processed. | Transaction hash was already recorded. | Treat as success: fetch the existing payment by hash instead of resubmitting. |
| `DUPLICATE_PAYMENT_INTENT` | 409 | No | A payment intent with this memo already exists. | Intent memo collision. | Reuse the existing intent (fetch by memo) rather than creating another. |
| `DUPLICATE_IDEMPOTENCY_KEY` | 409 | No | A request with this Idempotency-Key is processing or had different parameters. | Concurrent in-flight request or payload mismatch under the same key. | Wait for the in-flight response or generate a new key for a genuinely new request. |
| `SYNC_IN_PROGRESS` | 409 | Yes (backoff) | A synchronization or verification operation is already in progress. | Lock contention on the tenant/resource. | Retry after the suggested backoff interval; do not force a new sync. |
| `STATE_CONFLICT` | 409 | No | The resource state conflicts with the requested action. | Resource was modified concurrently. | Re-read the resource and retry with its current state/version. |

### 4. Upstream / Provider Errors (HTTP 400 / 502)

| Error Code | HTTP Status | Retryable | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `PROVIDER_ERROR` | 502 | Yes (backoff) | The upstream payment provider encountered an unexpected failure. | Generic Horizon/provider failure envelope. | Retry with exponential backoff; if persistent, check the provider status page before contacting support. |
| `PROVIDER_UNAVAILABLE` | 502 | Yes (backoff) | The payment provider service is temporarily unreachable. | Horizon or RPC gateway offline/unresponsive. | Retry after backoff; the service is expected to recover without caller-side changes. |
| `STELLAR_NETWORK_ERROR` | 502 | Yes (backoff) | Communication with the Stellar network failed. | Network/RPC transport error while contacting Stellar. | Retry with backoff; verify network status before escalating. |
| `HORIZON_ERROR` | 502 | Yes (backoff) | The Stellar Horizon endpoint returned an error. | Horizon responded with a non-success status. | Retry with backoff; inspect the failure reason if the response includes one. |
| `HORIZON_ALL_FAILED` | 502 | Yes (backoff) | Every configured Horizon endpoint failed. | All failover candidates exhausted. | Retry later once Horizon recovers; no caller-side fix exists in the interim. |
| `HORIZON_ALL_UNAVAILABLE` | 502 | Yes (backoff) | Every configured Horizon endpoint is unavailable. | Failover candidates unreachable or rate-limited. | Retry after an extended backoff window. |
| `TX_SUBMISSION_FAILED` | 502 | Yes (backoff) | Failed to submit the transaction to the Stellar network. | Submission transport failure (not a ledger rejection). | Resubmit the same signed envelope; submission is idempotent per transaction hash. |
| `TX_FAILED` | 400 | No | The transaction was processed on-chain but resulted in failure. | Ledger rejected the operation (e.g. insufficient balance, bad sequence). | Fix the underlying wallet condition, then submit a new transaction. |
| `ONCHAIN_FAILURE` | 502 | No | Transaction execution failed on the ledger. | On-chain operation failure surfaced by verification. | Inspect the failure reason, correct the transaction, and submit a replacement. |

### 5. Transient & System Errors (HTTP 429 / 503 / 504)

| Error Code | HTTP Status | Retryable | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `RATE_LIMITED` | 429 | Yes (backoff) | Too many payment requests; throttling applied. | Caller exceeded its rate budget. | Pause and retry at a slower rate; honour any `Retry-After` hint. |
| `SERVICE_UNAVAILABLE` | 503 | Yes (backoff) | The payment service is temporarily unavailable. | Maintenance window or overload. | Retry shortly; check the status page if it persists. |
| `QUEUE_UNAVAILABLE` | 503 | Yes (backoff) | The background processing queue is temporarily unavailable. | Redis/BullMQ unavailable or degraded. | Retry after backoff; queued work resumes when the queue recovers. |
| `TRANSIENT_FAILURE` | 503 | Yes (backoff) | A transient error occurred; retry shortly. | Short-lived downstream failure. | Retry with backoff without changing the request. |
| `HORIZON_UNAVAILABLE` | 503 | Yes (backoff) | Stellar Horizon is temporarily unreachable. | Horizon outage or aggressive throttling. | Retry after backoff; verification continues in the background. |
| `REQUEST_TIMEOUT` | 504 | Yes (backoff) | The request timed out waiting for downstream dependencies. | Downstream latency exceeded the request budget. | Retry once with the same idempotency key; do not fan out retries. |
| `GATEWAY_TIMEOUT` | 504 | Yes (backoff) | The upstream request timed out. | Upstream provider timeout. | Retry after backoff; the operation is safe to repeat. |
| `EXCHANGE_RATE_UNAVAILABLE` | 502 | Yes (backoff) | Unable to retrieve current currency exchange rates. | CoinGecko/oracle failure or staleness. | Retry with backoff; amounts can also be supplied in the native asset to bypass conversion. |
| `INTERNAL_ERROR` | 500 | No | An internal server error occurred. | Unhandled exception. | Do not retry immediately; report the request id to support for diagnosis. |

## Domain and Operational Error Codes

The codes below are emitted by specific subsystems. They carry the same envelope as the taxonomy codes above; the HTTP status shown is the status the emitting subsystem returns.

### Amounts, fees, and monetary precision

| Error Code | HTTP Status | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `AMOUNT_REQUIRED` | 400 | A monetary amount field is required. | Amount omitted from a request that requires one. | Provide the amount and retry. |
| `AMOUNT_INVALID_TYPE` | 400 | The amount field has the wrong type. | Amount supplied as a non-numeric value. | Send the amount as a decimal number and retry. |
| `AMOUNT_INVALID_FORMAT` | 400 | The amount string is not a valid decimal. | Amount contains stray characters or multiple decimal separators. | Format the amount as a plain decimal string and retry. |
| `AMOUNT_NEGATIVE` | 400 | The amount must not be negative. | A negative value was supplied where money is expected. | Send a non-negative amount and retry. |
| `AMOUNT_PARSE_FAILED` | 400 | The amount could not be parsed under decimal rules. | Precision/rounding rules rejected the representation. | Resend the amount with no more than the supported decimal places. |
| `AMOUNT_TOO_PRECISE` | 400 | The amount has more decimal places than the asset allows. | Stroop-level precision exceeded for the asset. | Round the amount to the asset’s supported precision and retry. |
| `INVALID_FEE` | 400 | The fee value is invalid. | Fee amount missing, negative, or malformed in the request. | Correct the fee amount and resubmit. |
| `INVALID_ADJUSTMENT` | 400 | The fee adjustment payload is invalid. | Adjustment rule fields fail validation. | Fix the adjustment fields flagged in `details` and resubmit. |
| `INVALID_PAYMENT_LIMITS` | 400 | The payment limit configuration is invalid. | Limit values are inconsistent (min above max, negative). | Submit a coherent min/max pair and retry. |
| `RANGE_TOO_LARGE` | 400 | The requested date/report range is too large. | Range exceeds the maximum allowed span. | Split the request into smaller ranges and retry each. |
| `EXPORT_TOO_LARGE` | 400 | The requested export exceeds the allowed size. | Result set larger than the export cap. | Narrow filters/date range and export in batches. |
| `BATCH_TOO_LARGE` | 400 | The submitted batch exceeds the size limit. | More items than the configured batch cap. | Split the batch and submit sequentially. |

### Students, bulk import, and CSV processing

| Error Code | HTTP Status | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `FILE_REQUIRED` | 400 | An upload file is required. | Request reached the handler without an attachment. | Attach the file and retry. |
| `FILE_TOO_LARGE` | 400 | The uploaded file is too large. | File exceeds the upload size cap. | Split the file or remove rows, then retry. |
| `CSV_TOO_LARGE` | 400 | The CSV payload exceeds the size budget. | Streaming upload surpassed byte limit. | Import in smaller CSV files. |
| `CSV_TOO_MANY_ROWS` | 400 | The CSV exceeds the row limit. | Row count above the import cap. | Paginate the import into multiple files. |
| `CSV_FIELD_TOO_LARGE` | 400 | A CSV field exceeds its size limit. | A single cell exceeds the per-field byte cap. | Shorten the offending field(s) reported in `details` and re-import. |
| `CSV_INVALID_EXTENSION` | 400 | The file extension is not accepted. | Upload does not end in .csv. | Convert/export the file as CSV and retry. |
| `CSV_INVALID_MIME_TYPE` | 400 | The file MIME type is not accepted. | Content type is not text/csv. | Re-send the upload with the correct content type. |
| `CSV_INVALID_FORMAT` | 400 | The CSV structure is invalid. | Delimiter/header layout does not parse. | Match the published import template and retry. |
| `CSV_MISSING_HEADERS` | 400 | Required CSV headers are missing. | One or more mandatory columns absent. | Add the missing columns exactly as named in the template. |
| `CSV_INVALID_ROW` | 400 | A CSV row failed validation. | Row data violates field rules. | Fix the row(s) reported in `details` and re-import. |
| `INVALID_ROW` | 400 | A data row is invalid. | Generic row-level validation failure. | Correct the reported row and retry. |
| `INVALID_CLASS_OPTIONS` | 400 | The class options provided are invalid. | Class list contains unknown/malformed entries. | Choose class options returned by the school lookup endpoint. |
| `STUDENT_QUOTA_EXCEEDED` | 403 | The school student quota is exhausted. | Tenant reached its licensed student count. | Free inactive student slots or raise the quota, then retry. |
| `STUDENT_ID_GENERATION_FAILED` | 500 | A unique student ID could not be generated. | ID sequence collision after retries. | Retry the registration; if repeated, contact support with the request id. |
| `INVALID_HASH_LENGTH` | 400 | The transaction hash length is invalid. | Hash is not 64 hex characters. | Supply the full transaction hash and retry. |
| `INVALID_HASH_TYPE` | 400 | The transaction hash type is invalid. | Hash contains non-hex characters. | Copy the hash exactly from the wallet receipt. |
| `MISSING_HASH` | 400 | A transaction hash is required. | Hash field omitted. | Include the transaction hash and retry. |

### Intents, disputes, jobs, and lifecycle transitions

| Error Code | HTTP Status | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `INTENT_EXPIRED` | 409 | The payment intent has expired. | Intent TTL elapsed before settlement. | Create a new intent and complete payment inside its validity window. |
| `INTENT_NOT_PENDING` | 409 | The intent is not in a pending state. | Intent already fulfilled or cancelled. | Fetch the intent’s current status and act accordingly. |
| `INVALID_DISPUTE_TRANSITION` | 400 | The dispute status transition is invalid. | Dispute is not in the state required for the action. | Re-read the dispute and use the transition allowed for its status. |
| `DISPUTE_ALREADY_EXISTS` | 409 | A dispute already exists for the transaction. | Duplicate dispute raised for the same payment. | Follow the existing dispute instead of opening another. |
| `VERIFICATION_REQUIRED` | 400 | Manual verification is required before proceeding. | Automated checks could not confirm the payment. | Complete the documented verification flow, then retry. |
| `EVENT_NOT_FOUND` | 404 | The requested event was not found. | Event/outbox record missing or expired. | Use the event listing endpoint to find the current event id. |
| `JOB_NOT_FOUND` | 404 | The background job was not found. | Job id unknown or artifact TTL expired. | Re-enqueue the operation to obtain a fresh job id. |
| `INVALID_JOB_STATE` | 409 | The job is not in a state that allows the action. | Operation requested for a completed/failed job. | Poll job status and only act on a terminal state. |
| `REPORT_EXPIRED` | 410 | The report artifact has expired. | ReportJob TTL elapsed (6 h by default). | Regenerate the report and download promptly. |
| `PDF_GENERATION_ERROR` | 500 | Receipt PDF generation failed. | Renderer failure for the receipt payload. | Retry the receipt request; if repeated, contact support. |
| `REASON_REQUIRED` | 400 | A reason field is required. | State-changing request omitted its mandatory reason. | Provide the reason string and retry. |
| `NOT_FLAGGED` | 400 | The requested item is not flagged. | Action taken on a resource that is not flagged. | No remediation needed; correct the target reference and retry. |

### Authentication sessions, MFA, and credential lifecycle

| Error Code | HTTP Status | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `MISSING_AUTH_TOKEN` | 401 | No bearer token/session cookie was provided. | Request reached an authenticated route without credentials. | Authenticate and retry with the issued token. |
| `INVALID_AUTH_TOKEN` | 401 | The token is invalid or expired. | JWT verification failed. | Refresh the session and retry. |
| `INSUFFICIENT_ROLE` | 403 | The token does not carry the required role. | Role claim missing for the endpoint. | Use an account with the required role. |
| `STEP_UP_REQUIRED` | 403 | A step-up authentication challenge is required. | Sensitive operation attempted with a baseline session. | Complete the documented step-up (MFA) flow and retry the request. |
| `INVALID_CREDENTIALS` | 401 | The supplied credentials are invalid. | Wrong username or password. | Re-enter credentials; use password recovery if lost. |
| `INVALID_PASSWORD` | 400 | The password fails policy validation. | Password does not meet strength rules. | Choose a compliant password and retry. |
| `PASSWORD_CHANGED` | 401 | The password changed during the session. | Credentials rotated while tokens were outstanding. | Re-authenticate with the new password. |
| `ACCOUNT_LOCKED` | 423 | The account is locked. | Repeated failed attempts triggered lockout. | Wait out the lockout window or contact an administrator. |
| `IP_BLOCKED` | 403 | The source IP is blocked. | Abuse/rate guard tripped for the caller. | Retry from an unblocked network or request unblocking. |
| `USER_NOT_FOUND` | 404 | The referenced user was not found. | User id unknown to the tenant. | Confirm the user identifier and retry. |
| `MISSING_REFRESH_TOKEN` | 401 | The refresh token is missing. | Refresh request arrived without the token. | Include the refresh token and retry. |
| `INVALID_REFRESH_TOKEN` | 401 | The refresh token is invalid or revoked. | Token reuse, rotation, or revocation. | Re-authenticate from the login flow. |
| `TOKEN_REUSE_DETECTED` | 401 | Refresh token reuse detected. | A rotated token was presented again. | Re-authenticate; reuse is rejected by design. |
| `TOKEN_STORE_ERROR` | 500 | The token store could not be reached. | Session store backend error. | Retry shortly; contact support if it persists. |
| `SESSION_NOT_FOUND` | 404 | The session was not found. | Session id expired or revoked. | Authenticate again to establish a session. |
| `SESSION_REVOKED` | 401 | The session was revoked. | Logout/rotation invalidated the session. | Log in again and retry. |
| `SESSION_LIST_ERROR` | 500 | Sessions could not be listed. | Session store read failure. | Retry; escalate with the request id if repeated. |
| `SESSION_REVOKE_ERROR` | 500 | The session could not be revoked. | Session store write failure. | Retry the revoke; verify via the session list. |
| `MFA_SETUP_REQUIRED` | 403 | MFA setup must be completed first. | Protected action attempted before enrollment. | Complete MFA enrollment, then retry. |
| `MFA_NOT_SETUP` | 400 | MFA is not set up for this account. | Enable requested without enrollment. | Enroll MFA first. |
| `MFA_SETUP_ERROR` | 500 | MFA enrollment failed. | Secret/QR generation failure. | Retry enrollment; contact support if repeated. |
| `MFA_ALREADY_ACTIVE` | 409 | MFA is already active. | Duplicate enable request. | No action needed; proceed to verification. |
| `MFA_NOT_CONFIGURED` | 400 | MFA is not configured on the tenant. | Feature flag/tenant settings absent. | Enable MFA for the tenant and retry. |
| `MFA_NOT_AVAILABLE` | 503 | MFA is temporarily unavailable. | Backend dependency degraded. | Retry after backoff. |
| `INVALID_MFA_CODE` | 400 | The MFA code is invalid. | TOTP mismatch or malformed code. | Enter the current code from the authenticator. |
| `MISSING_MFA_CODE` | 400 | The MFA code is missing. | Verification request omitted the code. | Supply the current TOTP code and retry. |
| `MFA_ENABLE_ERROR` | 500 | MFA could not be enabled. | Persistence failure during activation. | Retry activation; escalate with the request id. |
| `MFA_DISABLE_ERROR` | 500 | MFA could not be disabled. | Persistence failure during deactivation. | Retry; escalate if repeated. |
| `MFA_REGENERATE_ERROR` | 500 | MFA secrets could not be regenerated. | Rotation persistence failure. | Retry regeneration. |

### Webhooks, email, and inbound provider events

| Error Code | HTTP Status | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `INVALID_WEBHOOK_URL` | 400 | The webhook URL is invalid. | URL malformed, non-HTTPS, or resolves to a blocked target. | Register an HTTPS endpoint reachable from the platform and retry. |
| `INVALID_SIGNATURE` | 401 | The webhook signature is invalid. | HMAC does not match the payload and shared secret. | Re-sign the payload with the current secret and retry. |
| `MISSING_SIGNATURE` | 401 | The webhook signature header is missing. | Delivery/ingest arrived unsigned. | Include the documented signature headers and retry. |
| `MISSING_TIMESTAMP` | 401 | The timestamp header is missing. | Replay window cannot be evaluated. | Add the timestamp header and retry. |
| `INVALID_TIMESTAMP` | 401 | The timestamp is outside the accepted window. | Skew beyond the replay tolerance. | Resend with a current timestamp. |
| `TIMESTAMP_SKEW` | 400 | Clock skew exceeds tolerance. | Sender/recipient clocks diverge. | Sync clocks and resend. |
| `INVALID_PAYLOAD` | 400 | The inbound payload is invalid. | Body fails the expected schema. | Correct the payload per the integration guide and retry. |
| `DUPLICATE_DELIVERY` | 409 | The delivery has already been processed. | Retry collided with a completed delivery. | Acknowledge and stop retrying this delivery. |
| `WEBHOOK_ERROR` | 502 | Webhook delivery failed. | Endpoint returned an error or timed out. | Inspect the endpoint, then replay the delivery from the console. |
| `INVALID_BODY_MARKUP` | 400 | Email body markup is invalid. | Template/markup failed sanitisation. | Simplify the markup and retry. |

### Tenant context, tenancy, and request plumbing

| Error Code | HTTP Status | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `MISSING_SCHOOL_ID` | 400 | A school identifier is required. | School id absent on a school-scoped call. | Provide the school identifier and retry. |
| `MISSING_SCHOOL_SLUG` | 400 | A school slug is required. | Slug absent where it is the lookup key. | Supply the school slug and retry. |
| `MISSING_TENANT_CLAIM` | 401 | The token carries no tenant claim. | JWT minted without a schoolId claim. | Re-authenticate for the intended tenant. |
| `TENANT_MISMATCH` | 403 | The token tenant does not match the request. | Scope header disagrees with token claims. | Retry within the tenant named by the token. |
| `TENANT_ISOLATION_VIOLATION` | 403 | A tenant isolation boundary was violated. | Query referenced another tenant’s data. | Scope the request to the authenticated tenant. |
| `SCHOOL_INACTIVE` | 403 | The school is deactivated. | Tenant suspended for non-payment/admin action. | Ask the operator to reactivate the school, then retry. |
| `SCHOOL_MAINTENANCE_MODE` | 503 | The school is in per-school maintenance mode. | Tenant-scoped maintenance flag is active. | Retry when the school exits maintenance mode. |
| `MAINTENANCE_MODE` | 503 | The platform is in maintenance mode. | Global maintenance flag is active. | Retry after the announced window. |
| `DUPLICATE_SCHOOL` | 409 | A school with this slug/id already exists. | Creation collided with an existing tenant. | Use a unique slug or update the existing school. |
| `DUPLICATE_STUDENT` | 409 | A student record already exists. | Student id/email collision within the tenant. | Update the existing student instead of re-creating. |
| `DUPLICATE_STUDENT_ID` | 409 | The student id already exists. | Generated/supplied id collides. | Retry with a distinct student identifier. |
| `DUPLICATE_FEE_STRUCTURE` | 409 | A fee structure already exists for the target. | Class/term structure duplication. | Update the existing fee structure instead. |
| `DUPLICATE_RULE` | 409 | A rule already exists with the same key. | Source-validation rule duplication. | Edit the existing rule. |
| `FEE_STRUCTURE_NOT_FOUND` | 404 | The fee structure was not found. | Structure missing, deactivated, or scoped elsewhere. | Create or reactivate the structure, then retry. |

### Stellar, providers, and contract execution

| Error Code | HTTP Status | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `INVALID_STELLAR_ADDRESS` | 400 | The Stellar address is invalid. | Address failed format/checksum validation. | Provide a valid G… public key and retry. |
| `STELLAR_ADDRESS_UNCHANGED` | 400 | The new Stellar address equals the current one. | Rotation submitted with the existing address. | Submit a genuinely different address. |
| `UNSUPPORTED_PROVIDER` | 400 | The payment provider is not supported. | Provider id outside the registry. | Use a provider returned by the provider registry. |
| `PAYMENT_PROVIDER_DISABLED` | 503 | The payment provider is disabled. | Provider switched off by policy/failure. | Retry when the provider is re-enabled, or use another provider. |
| `SIMULATION_FAILED` | 400 | Contract simulation failed. | Simulated instruction sequence would fail on-chain. | Adjust the instruction bundle per the simulation report and retry. |
| `CONTRACT_PAUSED` | 503 | The smart contract is paused. | Emergency pause is engaged on the contract. | Retry after the contract is unpaused; monitor status communications. |
| `UNSUPPORTED_CURRENCY` | 400 | The currency is not supported. | Fiat code outside the configured set. | Use a supported currency code or pay in the native asset. |
| `INVALID_SUSPICIOUS_AMOUNT_CONFIG` | 500 | The suspicious-payment config is invalid. | Configured thresholds are inconsistent. | No caller action; operators must correct the configuration — retry afterwards. |
| `INVALID_SUSPICIOUS_PAYMENT_MULTIPLIER` | 500 | The suspicious-payment multiplier is invalid. | Multiplier misconfigured. | Retry once operators correct the multiplier setting. |

### Idempotency, concurrency, and rate guards

| Error Code | HTTP Status | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `IDEMPOTENCY_KEY_IN_PROGRESS` | 409 | A request with this idempotency key is in flight. | Duplicate request arrived during processing. | Wait for the original response before retrying. |
| `IDEMPOTENCY_KEY_REUSE` | 409 | The idempotency key was reused with a different payload. | Same key, different canonical request. | Use a fresh key for a new request payload. |
| `IDEMPOTENCY_STORE_UNAVAILABLE` | 503 | The idempotency store is unavailable. | Backing store degraded. | Retry with backoff; the key will deduplicate once restored. |
| `PAYMENT_LOCKED` | 423 | The payment is locked by another operation. | Concurrent mutation holds the optimistic lock. | Retry after the lock releases or use the unlock endpoint if permitted. |
| `STALE_RESOURCE` | 428 | The resource version is stale. | If-Match precondition failed. | Re-read the resource and retry with its current version. |
| `INVALID_IF_MATCH` | 400 | The If-Match header is invalid. | Malformed ETag/precondition value. | Send the ETag returned by the last read and retry. |
| `PRECONDITION_REQUIRED` | 428 | A versioning precondition is required. | Mutating call omitted If-Match. | Include the current ETag in If-Match and retry. |
| `RATE_LIMIT_EXCEEDED` | 429 | The rate limit was exceeded. | Caller surpassed its quota window. | Back off and retry within the advertised quota. |
| `SYNC_RATE_LIMITED` | 429 | The sync rate limit was exceeded. | Too many syncs requested in the window. | Wait for the window to reset before syncing again. |
| `QUEUE_FULL` | 503 | The background queue is at capacity. | Backpressure limit reached. | Retry after backoff; shedding is temporary. |

### Platform, storage, and diagnostics

| Error Code | HTTP Status | Meaning | Typical cause | Caller remediation |
|---|---|---|---|---|---|
| `DB_ERROR` | 500 | A database operation failed. | MongoDB error during read/write. | Retry once; escalate with the request id if repeated. |
| `AUTH_DB_ERROR` | 500 | The auth store operation failed. | Session/credential store error. | Retry; escalate if persistent. |
| `DEDUP_ERROR` | 500 | Deduplication bookkeeping failed. | Dedup store write error. | Retry the operation; duplicates are reconciled on success. |
| `AUTH_MIDDLEWARE_MISSING` | 500 | Authentication middleware was not configured. | Route wired without its auth guard. | No caller action; report to support — the endpoint needs repair. |
| `AUTH_MISCONFIGURED` | 500 | Authentication is misconfigured. | Secrets/claims configuration invalid. | No caller action; await operator remediation. |
| `INVALID_LOG_LEVEL` | 400 | The requested log level is invalid. | Level outside the allowed set. | Choose a supported log level and retry. |
| `PAYLOAD_TOO_LARGE` | 413 | The request body exceeds the size limit. | Body larger than the configured cap. | Reduce the payload size and retry. |
| `PAYLOAD_TOO_COMPLEX` | 400 | The request body nesting exceeds the depth limit. | Deeply nested JSON triggered the depth guard. | Flatten the payload and retry. |
| `ROUTE_NOT_FOUND` | 404 | No route matches the request. | Unknown method/path combination. | Correct the endpoint path/method per the API reference. |
| `INVALID_SETTING_KEY` | 400 | The settings key is invalid. | Key outside the supported settings set. | Use a key returned by the settings listing. |
| `INVALID_TIMEZONE` | 400 | The timezone is invalid. | Value is not a valid IANA timezone identifier. | Send an IANA identifier such as `Africa/Lagos` and retry. |
| `INVALID_CURSOR` | 400 | The pagination cursor is invalid. | Cursor is malformed, expired, or does not match the query signature. | Restart pagination from the first page or re-request the cursor with unchanged filters. |

