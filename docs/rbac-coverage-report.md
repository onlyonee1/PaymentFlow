# RBAC Coverage Report

> **Generated for:** Issue #952 — Add traceability between the RBAC matrix and enforcement tests
>
> This report maps every permission group and endpoint from [`docs/authorization-matrix.md`](./authorization-matrix.md) to its test coverage status.
> Gaps are ordered by exposure: **PUBLIC** (highest risk) → **SCHOOL_ADMIN** → **SUPER_ADMIN** (internal tooling, lowest public risk).
>
> **Traceability requirement:** New roles or permissions require a matrix update *and* a test update in the same PR.
> See [`docs/rbac-enforcement.md § Traceability Requirement`](./rbac-enforcement.md#traceability-requirement).

---

## Coverage Status by Group

### Legend

| Symbol | Meaning |
|--------|---------|
| ✅ | Covered — at least one test asserts auth boundary (401/403) or structural enforcement |
| ⚠ GAP | No test covers this endpoint's auth boundary |

---

### PUBLIC Endpoints — Highest Exposure

These endpoints require no token. The risk is that (a) they accidentally *do* require auth (breaking public payers) or (b) they inadvertently leak cross-school data without a school-scope guard.

| Endpoint | Auth Level | Covering Test | Status |
|----------|-----------|--------------|--------|
| `GET /api/payments/verify/:txHash` | PUBLIC | — | ⚠ GAP |
| `POST /api/payments/verify` | PUBLIC | — | ⚠ GAP |
| `POST /api/payments/intent` | PUBLIC | — | ⚠ GAP |
| `POST /api/payments/submit` | PUBLIC | — | ⚠ GAP |
| `POST /api/disputes` | PUBLIC (school context) | — | ⚠ GAP |
| `GET /api/disputes` | PUBLIC (school context) | — | ⚠ GAP |
| `GET /api/disputes/:id` | PUBLIC (school context) | — | ⚠ GAP |
| `GET /api/students/public/:studentId` | PUBLIC | — | ⚠ GAP |

**Risk:** A regression could silently add auth to a public payment endpoint, breaking payer flows. No test currently asserts that these routes return a successful response without an `Authorization` header.

---

### SCHOOL_ADMIN Endpoints

These endpoints require a school-scoped JWT. Risks: wrong roles admitted, cross-school data leaked.

#### Reports (`/api/reports/*`)

| Endpoint | Roles Required | Covering Test | Status |
|----------|---------------|--------------|--------|
| `GET /api/reports` | owner, finance | `tests/financeRoleEnforcement.test.js` | ✅ |
| `GET /api/reports/dashboard` | owner, finance | `tests/financeRoleEnforcement.test.js` | ✅ |
| `GET /api/reports` (CSV format) | owner, finance | `tests/financeRoleEnforcement.test.js` | ✅ |
| `GET /api/reports/jobs/:jobId` | owner, finance | — | ⚠ GAP |
| `GET /api/reports/jobs/:jobId/download` | owner, finance | — | ⚠ GAP |

#### Analytics (`/api/analytics/*`)

| Endpoint | Roles Required | Covering Test | Status |
|----------|---------------|--------------|--------|
| `GET /api/analytics` | owner, finance | — | ⚠ GAP |
| `GET /api/analytics/summary` | owner, finance | — | ⚠ GAP |

#### Payments — Read (`/api/payments/*`, SCHOOL_ADMIN)

| Endpoint | Roles Required | Covering Test | Status |
|----------|---------------|--------------|--------|
| `GET /api/payments` | any | `tests/issue-35-authorization-matrix.test.js` | ✅ |
| `GET /api/payments/:studentId` | any | `tests/issue-35-authorization-matrix.test.js` | ✅ |
| `GET /api/payments/overpayments` | any | — | ⚠ GAP |
| `GET /api/payments/pending` | any | — | ⚠ GAP |
| `GET /api/payments/suspicious` | any | — | ⚠ GAP |

#### Fee Structures (`/api/fees/*`, SCHOOL_ADMIN reads)

| Endpoint | Roles Required | Covering Test | Status |
|----------|---------------|--------------|--------|
| `GET /api/fees` | any | `tests/issue-35-authorization-matrix.test.js` (structural) | ✅ |
| `GET /api/fees/:className` | any | `tests/issue-35-authorization-matrix.test.js` (structural) | ✅ |

**Gap note:** Cross-school rejection (`TENANT_MISMATCH`) for fee read routes is not explicitly tested. See priority table below.

---

### SUPER_ADMIN Endpoints

These endpoints are internal tooling. Public exposure is low, but a misconfigured auth guard could allow a school-scoped admin to invoke destructive operations.

#### Runtime Administration (`/api/admin/*`)

| Endpoint | Covering Test | Status |
|----------|--------------|--------|
| `POST /api/admin/log-level` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/webhooks/dlq` | `tests/admin-authorization.test.js` | ✅ |
| `POST /api/admin/webhooks/dlq/:id/retry` | `tests/admin-authorization.test.js` | ✅ |
| `POST /api/admin/webhooks/:id/replay` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/pending-verifications/backlog` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/pending-verifications/dead-letter` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/pending-verifications/:id` | `tests/admin-authorization.test.js` | ✅ |
| `POST /api/admin/pending-verifications/:id/retry` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/payment-limits` | `tests/admin-authorization.test.js` | ✅ |
| `PUT /api/admin/payment-limits` | `tests/admin-authorization.test.js` | ✅ |
| `DELETE /api/admin/payment-limits/:schoolId` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/retry-queue/failed` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/retry-queue/failed/:jobId` | `tests/admin-authorization.test.js` | ✅ |
| `POST /api/admin/retry-queue/failed/:jobId/retry` | `tests/admin-authorization.test.js` | ✅ |
| `DELETE /api/admin/retry-queue/failed/:jobId` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/retry-queue/stats` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/outbox/dead-letter` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/outbox/dead-letter/:eventId` | `tests/admin-authorization.test.js` | ✅ |
| `POST /api/admin/outbox/dead-letter/:eventId/replay` | `tests/admin-authorization.test.js` | ✅ |
| `DELETE /api/admin/outbox/dead-letter/:eventId` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/admin/outbox/stats` | `tests/admin-authorization.test.js` | ✅ |
| `GET /api/consistency` | — | ⚠ GAP |

#### Audit Logs (`/api/audit/*`)

| Endpoint | Covering Test | Status |
|----------|--------------|--------|
| `GET /api/audit` | `tests/admin-authorization.test.js` (prefix-level), `tests/issue-1175-audit-route.test.js` | ✅ |
| `GET /api/audit/recent` | `tests/admin-authorization.test.js` (prefix-level) | ✅ |
| `GET /api/audit/export` | — | ⚠ GAP |
| `GET /api/audit/verify-chain` | — | ⚠ GAP |

#### Students — Write (`/api/students/*`, SUPER_ADMIN)

| Endpoint | Covering Test | Status |
|----------|--------------|--------|
| `POST /api/students` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `POST /api/students/bulk` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `GET /api/students` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `GET /api/students/export` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `GET /api/students/:studentId` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `PUT /api/students/:studentId` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `DELETE /api/students/:studentId` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `POST /api/students/:studentId/restore` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `GET /api/students/:studentId/payments/audit` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `POST /api/students/:studentId/reset-payment` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `POST /api/students/:studentId/reconcile` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `POST /api/students/:studentId/credit-adjustments` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `GET /api/students/:studentId/fee-history` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |

#### Fee Structures — Write (`/api/fees/*`, SUPER_ADMIN)

| Endpoint | Covering Test | Status |
|----------|--------------|--------|
| `POST /api/fees` | `tests/routeAuthCoverage.test.js` (structural) | ✅ |
| `PUT /api/fees/:className` | `tests/routeAuthCoverage.test.js` (structural), `tests/feeStructureUpdate.test.js` | ✅ |
| `DELETE /api/fees/:className` | `tests/routeAuthCoverage.test.js` (structural), `tests/feeStructureSoftDelete.test.js` | ✅ |

#### Payments — Admin Write (`/api/payments/*`, SUPER_ADMIN)

| Endpoint | Covering Test | Status |
|----------|--------------|--------|
| `POST /api/payments/sync` | `tests/issue-35-authorization-matrix.test.js` (matrix structure) | ✅ |
| `POST /api/payments/finalize` | `tests/issue-35-authorization-matrix.test.js` (matrix structure) | ✅ |
| `PATCH /api/payments/:txHash/status` | — | ⚠ GAP |
| `PATCH /api/payments/bulk/status` | — | ⚠ GAP |
| `PATCH /api/payments/:txHash/suspicion-review` | — | ⚠ GAP |
| `POST /api/payments/:txHash/refund` | — | ⚠ GAP |

#### Disputes — Admin Write (`/api/disputes/*`, SUPER_ADMIN)

| Endpoint | Covering Test | Status |
|----------|--------------|--------|
| `PATCH /api/disputes/:id/resolve` | — | ⚠ GAP |
| `POST /api/disputes/:id/evidence` | — | ⚠ GAP |

#### Reconciliation (`/api/admin/reconciliation/*`)

| Endpoint | Covering Test | Status |
|----------|--------------|--------|
| `POST /api/admin/reconciliation/run` | — | ⚠ GAP |
| `GET /api/admin/reconciliation` | — | ⚠ GAP |
| `PATCH /api/admin/reconciliation/:id` | — | ⚠ GAP |

---

## Gap Priority Table

Gaps are ranked by the exposure of the unprotected surface. Fix higher-priority gaps first.

| Priority | Exposure | Group | Untested Endpoint(s) | Recommended Test File |
|----------|----------|-------|---------------------|----------------------|
| 1 | PUBLIC | Payments | `POST /intent`, `POST /submit`, `POST /verify`, `GET /verify/:txHash` | `tests/publicPaymentAuthBoundary.test.js` (new) |
| 2 | PUBLIC | Disputes | `POST /disputes`, `GET /disputes`, `GET /disputes/:id` | `tests/publicDisputeAuthBoundary.test.js` (new) |
| 3 | PUBLIC | Students | `GET /students/public/:studentId` | `tests/publicStudentEndpoint.test.js` (new) |
| 4 | SCHOOL_ADMIN | Reports | `GET /reports/jobs/:jobId`, `GET /reports/jobs/:jobId/download` | `tests/financeRoleEnforcement.test.js` (extend) |
| 5 | SCHOOL_ADMIN | Analytics | `GET /analytics`, `GET /analytics/summary` | `tests/analyticsRoleEnforcement.test.js` (new) |
| 6 | SCHOOL_ADMIN | Payments (read) | `GET /payments/overpayments`, `GET /payments/pending`, `GET /payments/suspicious` | `tests/paymentSchoolAdminEnforcement.test.js` (new) |
| 7 | SUPER_ADMIN | Payments (write) | `PATCH /:txHash/status`, `PATCH /bulk/status`, `PATCH /:txHash/suspicion-review`, `POST /:txHash/refund` | `tests/admin-authorization.test.js` (extend) |
| 8 | SUPER_ADMIN | Disputes (write) | `PATCH /:id/resolve`, `POST /:id/evidence` | `tests/admin-authorization.test.js` (extend) |
| 9 | SUPER_ADMIN | Audit | `GET /audit/export`, `GET /audit/verify-chain` | `tests/admin-authorization.test.js` (extend) |
| 10 | SUPER_ADMIN | Reconciliation | All three routes | `tests/admin-authorization.test.js` (extend) |
| 11 | SUPER_ADMIN | Admin misc | `GET /api/consistency` | `tests/admin-authorization.test.js` (extend) |

---

## Test Files Reference

| Test File | Scope | Type |
|-----------|-------|------|
| `tests/admin-authorization.test.js` | All `/api/admin/*` routes (401 boundary, role enforcement, response body contract) | Integration |
| `tests/issue-35-authorization-matrix.test.js` | `requireAdminAuth` and `requireSchoolAuth` middleware; authorization matrix structure and completeness | Unit + structural |
| `tests/financeRoleEnforcement.test.js` | Finance-gated report and receipt routes — full 401/403/200 role matrix | Integration |
| `tests/routeAuthCoverage.test.js` | Structural: all mutating routes in student, fee, school routers have `requireAdminAuth` | Structural |
| `tests/tenant-scope-plugin.test.js` | Mongoose tenant-scope plugin | Unit |

---

## Traceability Requirement

> **New roles or permissions require a matrix update *and* a test update in the same PR.**

When adding or modifying a role, permission, or protected endpoint:

1. Update the endpoint matrix in `docs/authorization-matrix.md`.
2. Update the `Test Coverage Map` section in `docs/authorization-matrix.md` with the new or updated test file.
3. Update this report (`docs/rbac-coverage-report.md`) — add or promote the row in the coverage table and remove any resolved ⚠ GAP entries.
4. Add or extend a test file from the table above (or create a new one) to assert the 401/403 boundary for the new endpoint.
5. Verify `tests/routeAuthCoverage.test.js` and `tests/issue-35-authorization-matrix.test.js` still pass.

A PR that adds a new protected endpoint without a corresponding test entry **must not be merged**.
