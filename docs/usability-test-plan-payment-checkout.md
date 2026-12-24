# Usability Test Plan — Multi-Step Payment Checkout Flow

Issue: #964
Status: Ready for scheduling

---

## 1. Objective

Validate that the multi-step payment checkout flow (student ID lookup →
amount/asset confirmation → QR code/wallet details) is comprehensible and
completable by the two primary user personas — school admins and finance staff —
without relying on prior training or documentation.

The flow was most recently changed by: TTL countdown on payment intents,
decimal-precision display changes, and the confirmation review step (#101).
These changes added cognitive load that component tests cannot assess.

---

## 2. Scope

### In scope

| Flow step | Component | Key behavior to validate |
|---|---|---|
| Student ID lookup | `PaymentForm.jsx` (search field) | Users understand what to type; understand the debounce delay; can distinguish "student found" from "student not found" |
| Confirmation review | `PaymentConfirmationStep.jsx` | Users read and understand the recipient wallet, amount, currency, and memo before confirming; the irreversibility notice is noticed |
| QR code / wallet details | `PaymentForm.jsx` (post-confirm) | Users understand they must scan the QR **or** manually copy the wallet address **and** memo; they do not omit the memo |
| Memo type selector | `PaymentForm.jsx` (`#1118` MEMO_ID/MEMO_HASH) | Users who reach this control understand what it is for without help |
| Payment history | `PaymentForm.jsx` (history list) | Users can read their payment history and distinguish valid / overpaid / underpaid statuses |
| Error recovery | `PaymentForm.jsx` (error alert) | Users who enter a non-existent student ID understand the error and can correct it |
| Offline state | `PaymentForm.jsx` (offline banner) | Users understand why the submit button is disabled while offline |

### Out of scope (this round)

- Admin-side dispute, refund, and fee-structure flows.
- Backend configuration screens.
- Webhook and API integrations.

---

## 3. Participant profiles

### Persona A — School admin

**Profile:** School-designated administrator responsible for onboarding parents,
monitoring payment status, and resolving payment queries. Familiar with the
school's fee structure but not necessarily technical. Uses the product at least
weekly.

**Recruitment criteria:**
- Currently holds admin role on a live or staging instance.
- Or: representative proxy — a school bursar, accountant, or operations
  coordinator who works with payment records.
- English literacy sufficient to read UI labels without assistance.

**Target sessions:** minimum 5 participants.

### Persona B — Finance staff

**Profile:** Finance officer or accountant who downloads payment reports,
reconciles payments against bank statements, and investigates discrepancies.
Uses the reports and payment history features most heavily.

**Recruitment criteria:**
- Has regular contact with payment records (reconciliation, receipt requests,
  report downloads).
- May not have ever initiated a payment lookup directly — exploring the
  checkout flow may be a new context for them.

**Target sessions:** minimum 5 participants.

---

## 4. Session structure

### Format

- **Moderated, think-aloud** sessions conducted over video call or in person.
- Each session runs approximately **50 minutes** (5 min intro + 35 min tasks +
  10 min debrief).
- Facilitator guides but does not answer UI questions during task execution.
- One observer takes notes; a second may join silently.
- Sessions are recorded (with participant consent) for async review.

### Environment

- Staging instance with realistic anonymised data (at least 10 students with
  payment histories, some with zero payments, some with partial payments).
- Payment instructions pointed at Stellar testnet — no real transactions.
- Screen sharing enabled so the facilitator can observe mouse movements and
  hesitations.

---

## 5. Tasks

Tasks are presented verbally and on a task card. The facilitator does not
narrate the UI or hint at the correct path.

### Task 1 — Locate a student and reach the payment details

> "A parent has told you their child's student ID is **[STUDENT_ID_A]**. Find
> their payment details so the parent can make a payment."

**Success:** Participant reaches the QR code and wallet address without help.

**Failure indicators:**
- Cannot find the student ID input.
- Submits without entering an ID.
- Waits more than 10 seconds after entering the ID, unsure whether to click
  "Look up" or wait for the debounce.

---

### Task 2 — Read the confirmation step and decide whether to proceed

> "You've found the student. Before continuing, tell me everything you see on
> this screen, what it means, and whether you would proceed."

**Success:** Participant correctly reads the recipient wallet, amount, currency
(XLM or USDC), and memo; acknowledges the irreversibility notice; can explain
what the memo is for.

**Failure indicators:**
- Does not read the wallet address or cannot explain what it represents.
- Does not notice or dismisses the irreversibility notice.
- Does not understand what the memo is for ("STU-042" or similar).
- Clicks "Edit" because the confirmation step looks like an error screen.

---

### Task 3 — Guide the parent to pay using the QR code

> "Walk me through how you would tell the parent to actually make the payment
> using what's on screen."

**Success:** Participant explains scan-the-QR **or** copy-wallet-plus-memo, and
specifically mentions the memo as a required step.

**Failure indicators:**
- Explains only the QR code without mentioning the memo.
- Does not mention copying the wallet address as an alternative to QR.
- Cannot explain what happens if the memo is omitted.

---

### Task 4 — Understand a partial payment in the history

> "Look at this student's payment history. How much have they paid so far?
> What does the status badge mean?"

Present a student with one `underpaid` payment.

**Success:** Participant reads the amount and interprets "underpaid" correctly
(paid less than required, more payment expected).

**Failure indicators:**
- Confuses "underpaid" with "failed" or "rejected."
- Cannot determine the remaining balance from the history.

---

### Task 5 — Recover from a student-not-found error

> "Try looking up student ID **[NONEXISTENT_ID]**."

**Success:** Participant reads the error, understands the student was not found,
and attempts to correct the ID without prompting.

**Failure indicators:**
- Does not see the error message (focus management failure).
- Reads the error but does not understand it means the student is not in the
  system (versus a network error).
- Cannot find the input to try again.

---

### Task 6 (Persona B only) — Reconcile a report with a bank statement

> "Generate a report for January 2026 and find the total amount collected.
> What timezone are the timestamps in? How would you change it?"

**Success:** Participant generates the report, reads the total, identifies the
timezone label, and locates the timezone control.

**Failure indicators:**
- Cannot find the timezone label on timestamps.
- Assumes timestamps are always UTC without checking.
- Cannot find the timezone control.

---

## 6. Success metrics

| Metric | Definition | Target |
|---|---|---|
| Task completion rate | % of participants who complete the task without facilitator help | ≥ 80% per task |
| Time on task | Median seconds from task start to success | Benchmark in first round; improve in follow-up |
| Error rate | % of participants who make at least one recoverable error per task | Log and triage |
| Confusion events | Think-aloud expressions of confusion, hesitation > 10s, or incorrect first action | Log with timestamp for async review |
| Satisfaction (SUS) | System Usability Scale score (5-question subset) collected post-session | Baseline in round 1; target ≥ 70 in follow-up |

---

## 7. Findings triage

After each session debrief, findings are logged to a shared tracking sheet with:

| Field | Values |
|---|---|
| **Task** | Task number |
| **Participant** | Anonymised ID (P1–P10) |
| **Finding** | Description of what happened |
| **Severity** | 1 Critical / 2 Serious / 3 Minor / 4 Cosmetic |
| **Frequency** | How many participants encountered this |
| **Hypothesis** | Root-cause hypothesis |
| **Linked component** | File / component |

Severity definitions:

| Level | Meaning |
|---|---|
| **1 Critical** | Prevents task completion or causes a user to submit incorrect payment details (e.g. omit memo) |
| **2 Serious** | Significant delay or repeated errors; likely affects most users |
| **3 Minor** | Causes confusion or inefficiency but user recovers without help |
| **4 Cosmetic** | Does not affect usability; can be deferred |

---

## 8. Issue filing

Each finding at severity 1 or 2 must be filed as a GitHub issue within 48 hours
of the session. Issue format:

```
Title: [UX] <Component>: <short description>
Labels: ux-debt, frontend, ui-ux
Body:
  - Session round and participant ID
  - Task in which the finding occurred
  - Observed behaviour
  - Expected behaviour
  - Severity and frequency
  - Facilitator's hypothesis
  - Screenshot or screen recording timestamp (if available)
```

Severity-3 and -4 findings are batched and filed after the full round completes.

---

## 9. Follow-up sessions

After severity-1 and -2 fixes are implemented and merged:

- Run a **follow-up round** with 3 participants per persona (6 total) on the
  same tasks that surfaced the original findings.
- A finding is considered resolved when ≥ 80% of follow-up participants
  complete the affected task without error.
- If a critical finding is not resolved in one follow-up round, it blocks the
  next production release of the checkout flow.

---

## 10. References

- `docs/ux-review-checklist.md` — PR-level UX checklist that informed task design
- `frontend/src/components/PaymentForm.jsx` — primary checkout component
- `frontend/src/components/PaymentConfirmationStep.jsx` — confirmation step (#101)
- `tests/paymentFormComponent.test.js` — component behavior tests (not comprehension)
- `frontend/src/components/__tests__/PaymentConfirmationStep.test.js` — unit tests
