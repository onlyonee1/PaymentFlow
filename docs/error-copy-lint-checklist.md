# Error Copy Lint Checklist

## Purpose

This checklist must be attached to every PR that introduces or modifies user-facing error copy — including UI strings, API `error.message` values, notification templates, and any in-product text that communicates a failure condition to a user.

Reviewers must not approve a PR where unchecked items lack a documented `N/A` justification.

Consult [docs/error-message-guidelines.md](./error-message-guidelines.md) for the full rationale, tone rules, and rewritten reference messages behind each item.

---

## How to Use

1. Copy this checklist into your PR description.
2. Check each item that applies to the error copy in your change.
3. For items that do not apply, mark them `N/A` with a one-line reason (e.g., `N/A — backend-only change, no user-facing strings`).
4. Reviewers: treat any unchecked item without an `N/A` justification as a blocking finding.

---

## Checklist

### Structure

- [ ] **What happened is stated.** Each message describes the problem in one plain-language sentence. Raw error codes (e.g., `TX_SUBMISSION_FAILED`) are not used as the primary message text shown to users.
- [ ] **Why is included when useful.** The cause is stated when it helps the user understand what to do next. Technical or internal causes (e.g., database errors, provider payloads) are omitted.
- [ ] **A next action is provided.** Every message ends with a specific, concrete step the user can take — not "contact support" alone unless no self-service path exists, and in that case a reference identifier or support link is included.

### Tone — No User Blame

- [ ] **No "you" constructions that imply fault.** Messages do not use phrasing such as "you entered an invalid…", "you failed to…", or "your mistake…". The system or the situation is the subject, not the user's action.
- [ ] **Validation errors are instructional, not accusatory.** Corrections are framed as guidance ("Use the student reference code shown on your payment instructions") rather than faults ("Invalid format").
- [ ] **Transient errors are reassuring.** Messages for temporary failures (503, 504, 429) confirm that no action was taken and that retrying is safe, without implying the user caused the outage.

### No Internals Leakage

- [ ] **No stack traces or exception class names** appear in any user-facing string, tooltip, alert, or notification.
- [ ] **No database identifiers** — MongoDB field names, collection names, `_id` values, or query fragments — are exposed in user-facing copy.
- [ ] **No raw `error.code` values** (e.g., `AMOUNT_TOO_LOW`, `HORIZON_ERROR`) are rendered as the primary message in the UI. These are API identifiers for integrators; they may appear in developer-mode panels or log views only.
- [ ] **No third-party provider details** — Horizon response payloads, CoinGecko error strings, BullMQ job IDs, or any other upstream system detail — appear in user-facing copy.
- [ ] **No internal reference IDs** (UUIDs, trace IDs, request IDs) are shown to users unless they serve as a support reference token, in which case they are short, opaque, and clearly labelled (e.g., "Reference: a3f9c2b1").
- [ ] **No file paths, module names, or line numbers** appear in any user-visible output.

### Actionability

- [ ] **Every retryable error offers a retry path.** For errors categorised as `TRANSIENT` or `PROVIDER` (429, 503, 504, 502), the UI includes a retry control or explicit instruction to try again.
- [ ] **Non-retryable errors do not offer a retry button.** For errors that require a changed input (e.g., `AMOUNT_TOO_LOW`, `INVALID_MEMO`, `DUPLICATE_TX`), the UI does not show a retry option that would reproduce the same failure.
- [ ] **Session expiry redirects to sign-in.** `TOKEN_EXPIRED` errors redirect the user to the sign-in page and preserve the return URL so they land back on the page they were on.
- [ ] **Support contact includes a reference.** When "contact support" is the recommended next step, a short reference token (trace ID prefix, request ID, or similar) is surfaced alongside the instruction.

### Consistency with Tone Guide

- [ ] **Plain language.** No jargon that a non-technical user would not recognise, with the exception of terms that appear in payment instructions (e.g., "XLM", "memo", "student reference code").
- [ ] **Consistent terminology.** The same concept is referred to by the same term throughout the message set. For example, the payment reference is always called "memo" or always "student reference code" — not interchangeably.
- [ ] **No generic fallback where specific is possible.** "Something went wrong" is used only for unhandled internal errors where no specific cause or correction can be given. Any error with a known `error.code` has a specific rewritten message per [docs/error-message-guidelines.md §4](./error-message-guidelines.md#4-rewritten-messages-for-high-frequency-payment-errors).
- [ ] **Severity matches tone.** Recoverable validation errors are calm and instructional. Fatal or unexpected errors acknowledge the disruption without alarming language.

---

## High-Frequency Error Codes — Spot-Check

For the following codes, verify that the rewritten messages from [docs/error-message-guidelines.md §4](./error-message-guidelines.md#4-rewritten-messages-for-high-frequency-payment-errors) are used (or that any deviation is intentional and documented):

| Code | Expected rewritten message covers… |
|---|---|
| `AMOUNT_TOO_LOW` | Minimum amount injected; instructs user to enter a higher amount. |
| `AMOUNT_TOO_HIGH` | Maximum amount injected; instructs user to enter a lower amount. |
| `UNDERPAID` | Received vs required amounts shown; instructs user to submit the balance. |
| `PROVIDER_UNAVAILABLE` | Confirms no funds moved; instructs retry; no Horizon name. |
| `TX_SUBMISSION_FAILED` | Confirms no deduction; instructs retry with caution; no "Stellar" for non-technical users. |
| `RATE_LIMITED` | States wait time if `Retry-After` available; no "slow down" language. |
| `DUPLICATE_TX` | Confirms existing record; links to payment history; no retry option. |
| `INVALID_MEMO` | Directs user to payment instructions for the correct memo; no "format invalid". |
| `TOKEN_EXPIRED` | Instructs sign-in; acknowledges possible lost form state; preserves return URL. |
| `SERVICE_UNAVAILABLE` | Names the product, not "the backend"; links to status page; includes support escalation path. |

---

## Tracking Findings

When a checklist item cannot be checked off:

1. **Do not merge** until the item is resolved or formally waived.
2. **Open a GitHub issue** labelled `ux-debt` for each unchecked item:
   - Title: `[Error Copy] <Component>: <short description of the gap>`
   - Body: reference the failing checklist item, describe the observed copy, and the expected copy per the guidelines.
   - Link the issue in the PR description under a **"Error Copy Findings"** heading.
3. **Waivers**: if a finding is accepted as out-of-scope for this PR, add a comment with the issue number and approving reviewer's sign-off. The linked issue must remain open.

---

## Not Applicable Guidance

Mark this checklist `N/A` only when the PR contains **no user-facing error strings** — for example, a backend refactor that does not change `error.message` values, a migration, or a documentation-only change. When in doubt, attach the checklist and check the boxes.
