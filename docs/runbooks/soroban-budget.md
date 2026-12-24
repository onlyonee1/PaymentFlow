# Runbook: Soroban Instruction Budget Thresholds

**Owner:** Blockchain / Contracts Team  
**Last Reviewed:** 2026-12-23  
**Review Cadence:** 90 days  
**Runbook Index:** [`docs/runbooks/README.md`](README.md)  
**Alert names:** `SorobanInstructionBudgetHigh` · `SorobanInstructionBudgetCritical`  
**Severity:** warning (≥ 80% budget) / critical (≥ 95% budget)  
**Component:** Soroban smart contract invocations (`backend/src/services/contractSimulationService.js`)

## Scope

Covers diagnosis, mitigation, and recovery when Soroban contract simulation or transaction execution approaches or exceeds the Stellar network CPU/memory instruction budget ceiling (`SorobanInstructionBudgetHigh`, `SorobanInstructionBudgetCritical`).

## Prerequisites

- Read access to Prometheus/Grafana (`monitoring/grafana/dashboards/soroban.json`) and backend structured logs.
- Access to `SOROBAN_RPC_URL` and `scripts/contract-simulation.js` for reproducing transaction simulations.
- Maintainer or OWNER authority if emergency pause (`contractUpgradeControls.js`) or contract WASM optimization is required.

## Success Criteria

- Simulated and live Soroban instruction usage returns below 70% of the ledger transaction budget.
- Both `SorobanInstructionBudgetHigh` and `SorobanInstructionBudgetCritical` alerts clear in Prometheus.
- No payment registration or escrow transactions are failing with `BudgetExceeded` errors.

---

## Diagnosis Steps

1. Open the **Soroban Budget** Grafana dashboard (`monitoring/grafana/dashboards/soroban.json`) and identify which contract entry point (`deposit`, `release`, `register_payment`, batch registration) is consuming the most CPU instructions or memory bytes.
2. Inspect Prometheus metrics for recent instruction spikes:
   ```promql
   max by (method) (soroban_instruction_budget_utilization_ratio)
   ```
3. Check whether batch size (`POST /api/payments/batch-intent`, up to 10 fees) or large storage vectors (`get_payments` on high-history students) triggered the jump.
4. Run a local simulation check to reproduce the cost deterministically:
   ```bash
   node scripts/contract-simulation.js
   ```

## Mitigation Actions

1. **Reduce batch fan-out:** Temporarily cap batch payment registration sizes on the client/API layer so individual invocations stay comfortably below 80% of the network instruction limit.
2. **Isolate anomalous callers:** Inspect logs for repeated large-payload simulations and apply rate limits if a single tenant or integration is triggering excessive compute.
3. **Emergency circuit protection:** If critical transactions are failing with `BudgetExceeded` and threatening fund flows, coordinate with an OWNER to evaluate pausing affected contract writes via [`docs/runbooks/contract-upgrade-failure.md`](contract-upgrade-failure.md).
4. **Optimize contract WASM:** File a follow-up PR to reduce storage reads/iterations in `contracts/payment-registry/src/lib.rs`, verify via `tests/contract-budget.test.js`, and upgrade following [`docs/contract-versioning-policy.md`](../contract-versioning-policy.md).

## Recovery Verification

1. Confirm `soroban_instruction_budget_utilization_ratio < 0.70` across all active entry points for at least 15 minutes.
2. Verify end-to-end payment intent simulation and confirmation succeed without budget errors.
3. Document root cause and any batch-size adjustments in the incident record.

## Escalation

- **Primary:** Blockchain / Contracts On-Call (`#blockchain-on-call`)
- **Secondary:** Backend / API On-Call (`#backend-on-call`)
- **Incident Commander:** Page via PagerDuty if `SorobanInstructionBudgetCritical` persists > 15 minutes.
