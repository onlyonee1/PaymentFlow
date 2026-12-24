# Frontend Optimistic Update Policy

Optimistic updates are limited to reversible, non-financial metadata where the previous value can be restored without changing payment state.

## Allowed

- Student profile fields: name, class, parent email, parent phone, and reminder opt-out preference.
- Future student tags or payment notes may be added only when their mutation follows the same snapshot, rollback, and user-visible failure pattern.

## Disallowed

- Payment amounts, balances, fees, refunds, and payment-plan installment amounts.
- Payment, refund, dispute, or installment status transitions.
- Any operation whose failure could imply funds moved, were received, or were returned.

## Required mutation lifecycle

1. Snapshot the prior values of only the fields being changed.
2. Apply the safe metadata update immediately.
3. On failure, restore the snapshot without overwriting unrelated or financial fields and show an accessible error with the failure reason.
4. On success, reconcile with server data.

Implementation note (#862): every optimistic mutation in the dashboard and
notification center goes through the shared `useOptimisticAction` hook
(`frontend/src/hooks/useOptimisticAction.js`) together with the reconciliation
helpers in `frontend/src/utils/optimisticReconcile.js`. The hook captures the
snapshot before the optimistic apply, restores it on rejection, surfaces the
failure reason, and hands the server response to the caller so success paths
merge the entity the server returned rather than the local echo. Mutations that
this policy disallows — fee-adjustment rule changes and dispute status
transitions — are server-confirmed: the fee-adjustments table and dispute cards
reconcile only server-returned entities and are never updated from optimistic
state.

The student profile edit follows this policy in the dashboard. It uses the existing API client and local React state because React Query is not a project dependency. Financial and status mutations remain server-confirmed.
