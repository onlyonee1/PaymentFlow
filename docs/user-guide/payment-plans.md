# Payment plans and underpayment handling

This guide is for school finance staff who manage student payment plans in PaymentFlow. It explains how to create and monitor plans, what happens when a payment falls short, and how to work through the reconciliation queue.

> **Screenshot status:** Screenshots are pending. Capture only synthetic student data when screenshots are added.

---

## Payment plans

### What is a payment plan?

Instead of paying the full fee at once, a student can pay in instalments on a schedule. Each instalment has a due date and an amount. The plan is active while there are unpaid instalments.

For example, a student with a £1,000 term fee might pay three instalments: £400 on 1 September, £400 on 1 October, and £200 on 1 November. The plan remains active until all three instalments are paid.

### Creating a payment plan

1. Open **Dashboard** and search for the student by name or ID.
2. Open the student's record and choose the **Payment plan** option.
3. Enter the number of instalments and the amount for each one.
4. Set the due dates using one of two methods:
   - **Explicit dates:** enter a specific due date for each instalment.
   - **Interval-based:** enter a start date and an interval in days (for example, start date 1 September, every 30 days). PaymentFlow calculates the remaining due dates automatically.
5. Review the plan summary, then confirm.

The plan appears on the student record with status **active**.

**Example:** a £1,000 fee split into three instalments — £400, £400, and £200 — with a start date of 1 September and an interval of 30 days produces due dates of 1 September, 1 October, and 1 November.

### Viewing and updating instalments

Open the student's record from **Dashboard**. The payment plan section lists each instalment with its due date, amount, amount paid so far, and status (upcoming, paid, or overdue).

To record a partial payment against a specific instalment:

1. Find the instalment in the list.
2. Choose the **Record payment** (patch) action for that instalment.
3. Enter the amount being paid and confirm.

PaymentFlow adds the amount to the instalment's running paid total. The outstanding balance for that instalment updates immediately.

### Proration and partial instalments

If a parent pays less than the instalment amount, the payment accumulates against that instalment's paid amount. The outstanding balance is the instalment amount minus what has been paid so far.

The instalment is only marked **paid** once the cumulative paid amount reaches the full instalment amount. Until then, the instalment remains open and the outstanding balance is visible on the student record.

### Instalment reminders

PaymentFlow sends reminder emails automatically:

- **3 days before the due date** — a standard reminder.
- **1 day before the due date** — a second reminder.
- **After the due date (grace period)** — a grace-period notice. The default grace period is 3 days; your system administrator can adjust this.

After the grace period ends without full payment, the instalment is marked overdue and the plan's current status changes to reflect this.

---

## Underpayment handling

### What counts as an underpayment?

Whether a payment is considered an underpayment depends on whether the student has an active payment plan.

**Student with an active payment plan:** a payment is an underpayment only if it falls below the amount of the specific instalment it is paying — not below the total fee. Each instalment is judged on its own.

> **Example:** the instalment amount is £400 and the parent pays £380. That is an underpayment of £20 for that instalment. If the parent pays £400 or more, it is not an underpayment — even though the total fee has not yet been paid in full.

**Student without a payment plan:** a payment is an underpayment if it is below the student's total fee amount.

### What happens when a payment falls short?

There are two possible outcomes:

1. **Credit application.** The payment is recorded against the instalment (or the student's balance), and the remaining balance is carried forward. The parent's next payment will be expected to cover the outstanding amount.

   > **Example:** instalment amount is £400, parent pays £350. PaymentFlow records £350 against the instalment, leaving a balance of £50. The instalment stays open until that £50 is paid.

2. **Follow-up balance.** If the shortfall is significant, the reconciliation system flags the payment so a finance administrator can review it. These payments appear in the reconciliation queue.

### The reconciliation queue

The reconciliation queue lists payments that may need review. For students on a payment plan, only genuine shortfalls — payments below the specific instalment amount — appear here. A payment that covers an instalment in full will not appear in the queue, even if the student's total fee is not yet fully paid.

To review a flagged payment:

1. Open **Reconciliation** from the main navigation.
2. Find the case by student name, ID, or date.
3. Open the case to review the recorded payment amount, the benchmark amount (instalment or total fee), and the outstanding balance.
4. If the payment has been correctly accounted for and no further action is needed, choose **Resolve** and enter a clear resolution note.
5. If the case is still being investigated, leave it open or mark it **Under review**.

Resolution notes become part of the school's audit history. Keep notes factual and follow your school's review policy.

---

## Terminology used in this guide

| Term | Meaning |
|---|---|
| **Instalment** | A single scheduled payment in a payment plan. |
| **Plan** | A group of instalments covering a student's total fee. |
| **Underpayment** | A payment below the benchmark amount: the instalment amount for plan holders, or the total fee for students without a plan. |
| **Reconciliation** | The process of reviewing and resolving flagged underpayments. |
| **Grace period** | The days after a due date before an instalment is marked overdue (default 3 days). |

---

## Technical reference

For the full technical details of instalment scheduling, reminder configuration, and the `GRACE_PERIOD_DAYS` environment variable, see [docs/payment-plan-scheduling.md](../payment-plan-scheduling.md).

For the underpayment classification rules and how the reconciliation service evaluates plan holders against instalment amounts, see [docs/payment-plans-underpaid-reconciliation.md](../payment-plans-underpaid-reconciliation.md).
