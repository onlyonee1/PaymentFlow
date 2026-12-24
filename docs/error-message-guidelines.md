# Error Message Tone and Content Guidelines

## Purpose

This document defines how user-facing error messages must be written across PaymentFlow. It applies to all copy that surfaces in the UI, API error responses visible to end users, and any in-product notifications triggered by a failure condition.

Consistent, well-written error messages reduce support load, build user trust, and help users recover quickly from problems. Poor error messages — ones that blame users, leak internals, or give no next step — do the opposite.

Reviewers, engineers, and content contributors must follow these guidelines before merging any change that introduces or modifies error copy. Use the [Error Copy Lint Checklist](./error-copy-lint-checklist.md) as the PR review gate.

---

## 1. Message Structure

Every error message should answer three questions in order:

1. **What happened?** — Describe the problem in plain language. One sentence, no jargon.
2. **Why did it happen?** — Include the reason when it is known and useful to the user. Omit it when the reason is technical internals that offer no help (e.g., "MongoDB write concern failed" tells the user nothing actionable).
3. **What should the user do next?** — Give a specific, concrete action. "Contact support" is acceptable only as a last resort when no self-service path exists; always include a reference identifier (e.g., a support ticket hint or a transaction reference) so the conversation has context.

### Template

```
[What happened]. [Why, if user-relevant]. [Next action.]
```

### Example

| ❌ Before | ✅ After |
|---|---|
| `Error: AMOUNT_TOO_LOW` | `The payment amount is below the minimum of {min}. Enter a higher amount and try again.` |
| `TX_SUBMISSION_FAILED: stellar horizon 400` | `Your payment could not be sent to the Stellar network. Wait a moment and try again. If the problem continues, contact support.` |

---

## 2. Tone Rules

### 2.1 Never blame the user

Write in the passive voice or place the subject on the system when describing what went wrong. Avoid "you" constructions that imply the user caused the problem.

| ❌ Avoid | ✅ Use |
|---|---|
| `You entered an invalid memo.` | `The memo format isn't recognised. Use the student ID shown on your payment instructions.` |
| `You haven't paid the full amount.` | `The payment received was less than the required fee.` |
| `Your session has timed out because you were inactive.` | `Your session has expired. Sign in again to continue.` |

### 2.2 Never leak internals

Do not expose any of the following in user-facing messages:

- Stack traces or exception class names
- Database field names, collection names, or query fragments
- Internal error codes that are not meaningful to users (e.g., `E11000`, `MongoServerError`, `BullMQ job failed`)
- Third-party provider payloads or raw HTTP responses from Horizon, CoinGecko, or any external API
- File paths, module names, or line numbers
- Server-generated UUIDs or internal IDs unless they serve as a user-facing reference

The `error.code` field (e.g., `AMOUNT_TOO_LOW`) is a stable, documented API identifier intended for integrators, not for display in the UI. Never render raw `error.code` values as the primary message shown to end users.

### 2.3 Use plain language

Write as you would explain the problem to a non-technical person. Avoid fintech or engineering jargon unless the term is already familiar in context (e.g., "XLM" or "memo" are acceptable because they appear in payment instructions).

- Prefer short sentences.
- Use the active voice where the system is the subject: "PaymentFlow could not connect to the payment network."
- Avoid hedging stacks like "It seems like there may have been a potential issue…"

### 2.4 Be specific, not generic

Generic messages like "Something went wrong" are acceptable only as a last-resort fallback for truly unexpected internal errors. For any error with a known cause, name the cause and the corrective action.

### 2.5 Match the severity

- Validation errors (user-correctable): direct, instructional, no alarm.
- Transient system errors: reassure the user that the problem is temporary and that retrying is safe.
- Permanent failures: be clear that the action did not complete, explain what can be done (e.g., retry with different parameters or contact support).

---

## 3. Lint / Review Checklist Integration

The standalone checklist is in [docs/error-copy-lint-checklist.md](./error-copy-lint-checklist.md). That checklist must be attached to any PR that introduces or modifies user-facing error copy, alongside the existing [UX Review Checklist](./ux-review-checklist.md).

The two checklists are complementary:

| Checklist | Scope |
|---|---|
| UX Review Checklist §3 (Error Recovery) | Flow-level: does the UI retain state, offer retry, show inline errors? |
| Error Copy Lint Checklist | Copy-level: is each message structured, blame-free, internal-free, and actionable? |

Both must pass before merging a change that affects error handling in the UI or API response layer.

---

## 4. Rewritten Messages for High-Frequency Payment Errors

The reference codes below come from [docs/error-codes.md](./error-codes.md) and [docs/payment-error-taxonomy.md](./payment-error-taxonomy.md). For each code, the table shows:

- **Current safe message** — the existing copy in the taxonomy documents.
- **Rewritten user-facing message** — copy suitable for display in the UI, following the structure and tone rules above.
- **Notes** — context for engineers implementing or reviewing the message.

---

### AMOUNT_TOO_LOW (HTTP 400 · VALIDATION · Not retryable)

| Field | Value |
|---|---|
| Current safe message | `The payment amount is below the minimum allowed threshold.` |
| **Rewritten user-facing message** | `The amount entered is below the minimum accepted for this payment. Enter {minAmount} {asset} or more and try again.` |
| Notes | Inject the actual minimum and asset code at render time. If the minimum is not available in the error details, fall back to: "Enter an amount that meets the minimum for this fee." |

---

### AMOUNT_TOO_HIGH (HTTP 400 · VALIDATION · Not retryable)

| Field | Value |
|---|---|
| Current safe message | `The payment amount exceeds the maximum allowed limit.` |
| **Rewritten user-facing message** | `The amount entered exceeds the maximum accepted for a single payment. Enter {maxAmount} {asset} or less and try again.` |
| Notes | Inject the actual maximum and asset code when available in `error.details`. |

---

### UNDERPAID (HTTP 400 · VALIDATION · Not retryable)

| Field | Value |
|---|---|
| Current safe message | `The payment amount is less than the required fee.` |
| **Rewritten user-facing message** | `The payment received was less than the required fee. {receivedAmount} {asset} was received; {requiredAmount} {asset} is needed. Submit a new payment for the outstanding balance.` |
| Notes | The backend underpayment reconciliation flow records the shortfall. Surface both the received amount and the outstanding balance when available in `error.details`. If the breakdown is unavailable, use: "The payment received was less than the required fee. Check your payment details and submit the remaining balance." |

---

### PROVIDER_UNAVAILABLE (HTTP 502 · PROVIDER · Retryable with backoff)

| Field | Value |
|---|---|
| Current safe message | `The payment provider service is temporarily unreachable.` |
| **Rewritten user-facing message** | `The payment network is temporarily unavailable. Your payment has not been submitted. Wait a moment and try again.` |
| Notes | Do not name Horizon or the specific upstream provider. Confirm that no funds have moved before surfacing this message. Include a retry button in the UI. |

---

### TX_SUBMISSION_FAILED (HTTP 502 · PROVIDER · Retryable per taxonomy; check idempotency)

| Field | Value |
|---|---|
| Current safe message | `Transaction submission to the Stellar network failed.` |
| **Rewritten user-facing message** | `Your payment could not be sent to the payment network. No funds have been deducted. Wait a moment and try again. If the problem continues, contact support.` |
| Notes | The error-codes.md marks this as not retryable, while the taxonomy marks it as retryable. Surface a retry option cautiously; ensure the idempotency key prevents duplicate submissions before allowing retry in the UI. Never say "Stellar" or "network transaction" to non-technical users. |

---

### RATE_LIMITED (HTTP 429 · TRANSIENT · Retryable after reset)

| Field | Value |
|---|---|
| Current safe message | `Too many requests. Please slow down and try again later.` |
| **Rewritten user-facing message** | `Too many requests have been made in a short time. Please wait a moment before trying again.` |
| Notes | If the API response includes a `Retry-After` header, surface a countdown or the specific wait time: "Please try again in {seconds} seconds." Avoid "Please slow down" — it implies the user is doing something wrong. |

---

### DUPLICATE_TX (HTTP 409 · CONFLICT · Not retryable)

| Field | Value |
|---|---|
| Current safe message | `This transaction has already been recorded and processed.` |
| **Rewritten user-facing message** | `This transaction has already been recorded. No new payment has been created. Check your payment history to confirm the existing record.` |
| Notes | Link directly to the payment history view if possible. This message is correct and final — do not offer a retry option. |

---

### INVALID_MEMO (HTTP 400 · VALIDATION · Not retryable)

| Field | Value |
|---|---|
| Current safe message | `The transaction memo format is invalid or unsupported.` |
| **Rewritten user-facing message** | `The payment memo wasn't recognised. Use the student reference code shown on your payment instructions and try again.` |
| Notes | Do not say "format is invalid" — users do not know what format is expected. Direct them to the source of the correct memo (the payment instructions screen or QR code). |

---

### TOKEN_EXPIRED (HTTP 401 · AUTHORIZATION · Not retryable — requires re-auth)

| Field | Value |
|---|---|
| Current safe message | `The authentication token has expired.` |
| **Rewritten user-facing message** | `Your session has expired. Sign in again to continue. Any unsaved changes on this page may need to be re-entered.` |
| Notes | Pre-empt user frustration by acknowledging the possibility of lost form state. Redirect to the sign-in page; preserve the return URL so the user lands back on the page they were on after authenticating. |

---

### SERVICE_UNAVAILABLE (HTTP 503 · TRANSIENT · Retryable with backoff)

| Field | Value |
|---|---|
| Current safe message | `Service is temporarily unavailable. Please try again shortly.` |
| **Rewritten user-facing message** | `PaymentFlow is temporarily unavailable. No action has been taken. Try again in a few minutes. If the problem continues, check the status page or contact support.` |
| Notes | Link to the status page if one exists. Do not use "our servers" or "the backend" — name the product instead. |

---

## 5. Fallback and Last-Resort Messages

For unhandled internal errors where no specific guidance can be given:

```
Something went wrong on our end. No action was taken on your payment.
Please try again. If the problem continues, contact support and quote
reference {errorReference}.
```

The `{errorReference}` should be a short, opaque, user-safe token (e.g., the first 8 characters of a request trace ID) that maps back to the full server-side log entry without exposing anything sensitive. Never use a raw MongoDB `_id`, exception class, or stack-trace fragment as the reference.

---

## 6. Maintenance

When a new error code is added to `docs/error-codes.md` or `docs/payment-error-taxonomy.md`:

1. Add a rewritten user-facing message to this document under the appropriate section.
2. Update the `error-copy-lint-checklist.md` if the new error introduces a new message pattern.
3. Ensure the UI implementation renders the rewritten message, not the raw `error.code` or the taxonomy's "safe message" directly.

Treat these guidelines as a living document. When a rewritten message proves unclear in production (e.g., generates support tickets asking what it means), update this document and the corresponding UI copy in the same PR.
