# Authorization Matrix

Single authoritative reference for authentication level, role requirements, and ownership constraints for every protected endpoint in PaymentFlow.

---

## Auth Levels

| Level | Middleware | Description |
|-------|-----------|-------------|
| `SUPER_ADMIN` | `requireAdminAuth` | Global administrator. Accepts tokens with `role:'admin'` or `roles:['super_admin']`. Not restricted to a single school. |
| `SCHOOL_ADMIN` | `requireSchoolAuth(roles)` | Tenant-scoped. Token `schoolId` must match `X-School-ID` request header. Optional per-group role restriction. |
| `PUBLIC` | none | No authentication required. |

**Super-admin bypass**: a valid `SUPER_ADMIN` token can reach any `SCHOOL_ADMIN` endpoint without a matching `X-School-ID`. This is the break-glass path for cross-school operations.

---

## Ownership Check Policy

When **Ownership Check = Yes**, the controller must verify that the target resource (student, payment, fee structure) belongs to `req.schoolId` **before** performing any mutation. The auth middleware enforces tenant isolation at the token level; controllers enforce resource-level ownership.

---

## Endpoint Matrix

### Super-Admin: Runtime Administration (`/api/admin/*`)

| Method | Endpoint | Auth Level | Roles | Cross-School | Ownership Check |
|--------|----------|-----------|-------|-------------|----------------|
| `POST` | `/api/admin/log-level` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/webhooks/dlq` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `POST` | `/api/admin/webhooks/dlq/:id/retry` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `POST` | `/api/admin/webhooks/:id/replay` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/pending-verifications/backlog` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/pending-verifications/dead-letter` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/pending-verifications/:id` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `POST` | `/api/admin/pending-verifications/:id/retry` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/payment-limits` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `PUT` | `/api/admin/payment-limits` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `DELETE` | `/api/admin/payment-limits/:schoolId` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/retry-queue/failed` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/retry-queue/failed/:jobId` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `POST` | `/api/admin/retry-queue/failed/:jobId/retry` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `DELETE` | `/api/admin/retry-queue/failed/:jobId` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/retry-queue/stats` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/outbox/dead-letter` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/outbox/dead-letter/:eventId` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `POST` | `/api/admin/outbox/dead-letter/:eventId/replay` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `DELETE` | `/api/admin/outbox/dead-letter/:eventId` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/outbox/stats` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/consistency` | SUPER_ADMIN | admin, super_admin | Yes | No |

---

### Super-Admin: Audit Logs (`/api/audit/*`)

| Method | Endpoint | Auth Level | Roles | Cross-School | Ownership Check |
|--------|----------|-----------|-------|-------------|----------------|
| `GET` | `/api/audit` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/audit/recent` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/audit/export` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/audit/verify-chain` | SUPER_ADMIN | admin, super_admin | Yes | No |

---

### Audit export limits

`GET /api/audit/export` streams records without buffering the full result set.
The request is capped at 10,000 rows and a 366-day span. The JSON format is
newline-delimited JSON (NDJSON); CSV remains a standard CSV download.

| Scenario | HTTP status | Code |
|---|---:|---|
| `startDate` is after `endDate` | 400 | `INVALID_DATE_RANGE` |
| Date span exceeds 366 days | 400 | `RANGE_TOO_LARGE` |
| `limit` exceeds 10,000 | 400 | `ROW_LIMIT_EXCEEDED` |

---

### Students (`/api/students/*`)

| Method | Endpoint | Auth Level | Roles | Cross-School | Ownership Check |
|--------|----------|-----------|-------|-------------|----------------|
| `POST` | `/api/students` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `POST` | `/api/students/bulk` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `GET` | `/api/students` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `GET` | `/api/students/export` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `GET` | `/api/students/:studentId` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `PUT` | `/api/students/:studentId` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `DELETE` | `/api/students/:studentId` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `POST` | `/api/students/:studentId/restore` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `GET` | `/api/students/:studentId/payments/audit` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `POST` | `/api/students/:studentId/reset-payment` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `POST` | `/api/students/:studentId/reconcile` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `POST` | `/api/students/:studentId/credit-adjustments` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `GET` | `/api/students/:studentId/fee-history` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `GET` | `/api/students/public/:studentId` | PUBLIC | — | Yes | No |

---

### Fee Structures (`/api/fees/*`)

| Method | Endpoint | Auth Level | Roles | Cross-School | Ownership Check |
|--------|----------|-----------|-------|-------------|----------------|
| `POST` | `/api/fees` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `GET` | `/api/fees` | SCHOOL_ADMIN | any | No | No |
| `GET` | `/api/fees/:className` | SCHOOL_ADMIN | any | No | No |
| `PUT` | `/api/fees/:className` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `DELETE` | `/api/fees/:className` | SUPER_ADMIN | admin, super_admin | No | Yes |

---

### Payments (`/api/payments/*`)

| Method | Endpoint | Auth Level | Roles | Cross-School | Ownership Check |
|--------|----------|-----------|-------|-------------|----------------|
| `GET` | `/api/payments/verify/:txHash` | PUBLIC | — | Yes | No |
| `POST` | `/api/payments/verify` | PUBLIC | — | Yes | No |
| `POST` | `/api/payments/intent` | PUBLIC | — | Yes | No |
| `POST` | `/api/payments/submit` | PUBLIC | — | Yes | No |
| `GET` | `/api/payments` | SCHOOL_ADMIN | any | No | Yes |
| `GET` | `/api/payments/:studentId` | SCHOOL_ADMIN | any | No | Yes |
| `GET` | `/api/payments/overpayments` | SCHOOL_ADMIN | any | No | Yes |
| `GET` | `/api/payments/pending` | SCHOOL_ADMIN | any | No | Yes |
| `GET` | `/api/payments/suspicious` | SCHOOL_ADMIN | any | No | Yes |
| `POST` | `/api/payments/sync` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `POST` | `/api/payments/finalize` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `PATCH` | `/api/payments/:txHash/status` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `PATCH` | `/api/payments/bulk/status` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `PATCH` | `/api/payments/:txHash/suspicion-review` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `POST` | `/api/payments/:txHash/refund` | SUPER_ADMIN | admin, super_admin | No | Yes |

---

### Disputes (`/api/disputes/*`)

| Method | Endpoint | Auth Level | Roles | Cross-School | Ownership Check |
|--------|----------|-----------|-------|-------------|----------------|
| `POST` | `/api/disputes` | PUBLIC (school context) | — | No | No |
| `GET` | `/api/disputes` | PUBLIC (school context) | — | No | No |
| `GET` | `/api/disputes/:id` | PUBLIC (school context) | — | No | No |
| `PATCH` | `/api/disputes/:id/resolve` | SUPER_ADMIN | admin, super_admin | No | Yes |
| `POST` | `/api/disputes/:id/evidence` | SUPER_ADMIN | admin, super_admin | No | Yes |

---

### Reports (`/api/reports/*`)

| Method | Endpoint | Auth Level | Roles | Cross-School | Ownership Check |
|--------|----------|-----------|-------|-------------|----------------|
| `GET` | `/api/reports` | SCHOOL_ADMIN | owner, finance | No | No |
| `GET` | `/api/reports/dashboard` | SCHOOL_ADMIN | owner, finance | No | No |
| `GET` | `/api/reports/jobs/:jobId` | SCHOOL_ADMIN | owner, finance | No | No |
| `GET` | `/api/reports/jobs/:jobId/download` | SCHOOL_ADMIN | owner, finance | No | No |

---

## Error Response Contract

All auth failures return a consistent `{ error: string, code: string }` JSON body:

| Scenario | HTTP Status | Code |
|----------|------------|------|
| No token provided | `401` | `MISSING_AUTH_TOKEN` |
| Token expired | `401` | `TOKEN_EXPIRED` |
| Invalid / malformed token | `401` | `INVALID_AUTH_TOKEN` |
| IP temporarily blocked | `429` | `IP_BLOCKED` |
| Insufficient role | `403` | `INSUFFICIENT_ROLE` |
| Token not scoped to a school | `403` | `MISSING_TENANT_CLAIM` |
| Token schoolId ≠ X-School-ID | `403` | `TENANT_MISMATCH` |
| MFA setup required | `403` | `MFA_SETUP_REQUIRED` |

---

## Cross-School Access Prevention

The `requireSchoolAuth` middleware enforces tenant isolation automatically:

1. The JWT `schoolId` claim is compared to the `X-School-ID` request header.
2. A mismatch returns `403 TENANT_MISMATCH` before the controller runs.
3. Controllers receive `req.schoolId` populated from the **token** (not the header) and must use it for all database queries to prevent data leakage.
4. Super-admin tokens (`role:'admin'` or `roles:['super_admin']`) bypass the schoolId check — this is the intentional break-glass path.

---

## Implementation References

| Component | File |
|-----------|------|
| Auth middleware | `backend/src/middleware/auth.js` |
| Authorization matrix module | `backend/src/middleware/authorizationMatrix.js` |
| Admin routes | `backend/src/routes/adminRoutes.js` |
| Student routes | `backend/src/routes/studentRoutes.js` |
| Payment routes | `backend/src/routes/paymentRoutes.js` |
| Fee routes | `backend/src/routes/feeRoutes.js` |
| Dispute routes | `backend/src/routes/disputeRoutes.js` |
| Audit routes | `backend/src/routes/auditRoutes.js` |
| Report routes | `backend/src/routes/reportRoutes.js` |

---

### Reconciliation Admin (`/api/admin/reconciliation/*`)

> Added in Issue #283.

| Method | Endpoint | Auth Level | Roles | Cross-School | Ownership Check |
|--------|----------|-----------|-------|-------------|----------------|
| `POST` | `/api/admin/reconciliation/run` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `GET` | `/api/admin/reconciliation` | SUPER_ADMIN | admin, super_admin | Yes | No |
| `PATCH` | `/api/admin/reconciliation/:id` | SUPER_ADMIN | admin, super_admin | Yes | No |

---

### Analytics (`/api/analytics/*`)

> Added in Issue #283.

| Method | Endpoint | Auth Level | Roles | Cross-School | Ownership Check |
|--------|----------|-----------|-------|-------------|----------------|
| `GET` | `/api/analytics` | SCHOOL_ADMIN | owner, finance | No | No |
| `GET` | `/api/analytics/summary` | SCHOOL_ADMIN | owner, finance | No | No |

---

## Test Coverage Map

> This section links every functional group in the matrix to its enforcing test file(s).
> Rows marked **⚠ GAP** have no dedicated test coverage. Gaps are ordered by exposure risk:
> `PUBLIC` (highest) → `SCHOOL_ADMIN` → `SUPER_ADMIN` (lowest, internal tooling).
>
> See also: [`docs/rbac-coverage-report.md`](./rbac-coverage-report.md)

### Super-Admin: Runtime Administration (`/api/admin/*`)

| Test File | What It Covers |
|-----------|---------------|
| `tests/admin-authorization.test.js` | 401 on every `/api/admin/*` route when unauthenticated; authenticated admin → non-401; cross-tenant token → 401 or 403; parent role → 401 or 403; response body contract (no stack trace). |
| `tests/issue-35-authorization-matrix.test.js` | `requireAdminAuth` middleware: missing/expired/invalid tokens → 401, school-scoped token → 403 `INSUFFICIENT_ROLE`, valid super-admin token (both `role:'admin'` and `roles:['super_admin']`) → `next()`. Cookie token source accepted. Admin route structural check: every route in `adminRoutes` has `requireAdminAuth` in its middleware stack. |

**Gaps:** Log-level mutation (`POST /api/admin/log-level`), outbox DLQ replay/delete, and retry-queue job discard are covered for the 401/auth boundary but have no test asserting the *business-logic* side-effects of a successful request (e.g. that the log level actually changes). These are internal SUPER_ADMIN endpoints with no public exposure, so risk is low.

---

### Super-Admin: Audit Logs (`/api/audit/*`)

| Test File | What It Covers |
|-----------|---------------|
| `tests/issue-35-authorization-matrix.test.js` | `requireAdminAuth` middleware behaviour (token validation, role check). Structural check that all admin routes have auth middleware. |
| `tests/auditCoverage.test.js` | Audit log field coverage. |
| `tests/issue-1175-audit-route.test.js` | Audit route integration. |

**Gaps:** `GET /api/audit/verify-chain` and `GET /api/audit/export` have no dedicated per-route 401/403 test equivalent to the runtime-admin matrix. ⚠ GAP (SUPER_ADMIN exposure; low public risk).

---

### Students (`/api/students/*`)

| Test File | What It Covers |
|-----------|---------------|
| `tests/routeAuthCoverage.test.js` | Structural: all mutating routes (`POST`, `PUT`, `PATCH`, `DELETE`) in `studentRoutes` have `requireAdminAuth` middleware. |
| `tests/issue-35-authorization-matrix.test.js` | `requireSchoolAuth` tenant isolation: `TENANT_MISMATCH` on cross-school token, `MISSING_TENANT_CLAIM` for school-less token, role check before mutation, super-admin cross-school bypass. |
| `tests/student.test.js` | Student CRUD happy-path and error cases. |

**Gaps:**
- `GET /api/students/public/:studentId` (PUBLIC, no auth) has no dedicated test asserting it is *reachable without a token* while all other `/api/students/*` routes reject unauthenticated requests. ⚠ GAP (**PUBLIC** — highest exposure).
- `POST /api/students/:studentId/restore`, `POST /api/students/:studentId/reset-payment`, `POST /api/students/:studentId/reconcile`, and `POST /api/students/:studentId/credit-adjustments` are covered structurally by `routeAuthCoverage.test.js` but have no per-route 401/403 integration tests.

---

### Fee Structures (`/api/fees/*`)

| Test File | What It Covers |
|-----------|---------------|
| `tests/routeAuthCoverage.test.js` | Structural: all mutating routes in `feeRoutes` have `requireAdminAuth`. |
| `tests/feeStructureUpdate.test.js` | `PUT /api/fees/:className` update logic. |
| `tests/feeStructureSoftDelete.test.js` | `DELETE /api/fees/:className` soft-delete behaviour. |
| `tests/issue-35-authorization-matrix.test.js` | SCHOOL_ADMIN tenant isolation for read routes. |

**Gaps:** `GET /api/fees` and `GET /api/fees/:className` (SCHOOL_ADMIN, any role) have no test asserting a request with a mismatched `X-School-ID` is rejected. ⚠ GAP (SCHOOL_ADMIN exposure).

---

### Payments (`/api/payments/*`)

| Test File | What It Covers |
|-----------|---------------|
| `tests/issue-35-authorization-matrix.test.js` | `MATRIX` structure includes `PUBLIC` and `PAYMENT_ADMIN` groups; `flattenMatrix()` completeness; no duplicate endpoints. SCHOOL_ADMIN tenant isolation. |
| `tests/payment.test.js` | Core payment lifecycle. |
| `tests/payment-idempotency.test.js` | Idempotency on payment submission. |
| `tests/payment-limits.test.js` | Limit enforcement. |

**Gaps:**
- `POST /api/payments/intent`, `POST /api/payments/submit`, `POST /api/payments/verify`, `GET /api/payments/verify/:txHash` are PUBLIC endpoints — they have no test asserting they are reachable *without* a token and no test confirming they reject tokens with forged fields. ⚠ GAP (**PUBLIC** — highest exposure).
- `GET /api/payments/suspicious`, `PATCH /api/payments/:txHash/suspicion-review`, and `POST /api/payments/:txHash/refund` have no dedicated 401/403 enforcement tests.

---

### Disputes (`/api/disputes/*`)

| Test File | What It Covers |
|-----------|---------------|
| `tests/dispute.test.js` | Dispute creation and resolution logic. |
| `tests/disputeHold.test.js` | Dispute hold flow. |

**Gaps:**
- `POST /api/disputes`, `GET /api/disputes`, `GET /api/disputes/:id` are PUBLIC (school context) with no test asserting the absence of auth requirement or confirming they reject cross-school data leakage. ⚠ GAP (**PUBLIC** — highest exposure).
- `PATCH /api/disputes/:id/resolve` and `POST /api/disputes/:id/evidence` (SUPER_ADMIN) have no dedicated 401/403 enforcement tests. ⚠ GAP (SUPER_ADMIN exposure).

---

### Reports (`/api/reports/*`)

| Test File | What It Covers |
|-----------|---------------|
| `tests/financeRoleEnforcement.test.js` | Per-route 401/403/200 assertions for `GET /api/reports`, `GET /api/reports/dashboard`, `GET /api/reports?format=csv`, and `GET /api/receipts/:txHash`. Tests all role combinations: no token, expired, invalid, `staff` (403), `viewer` (403), `finance` (200), `owner` (200), super-admin bypass (200). |
| `tests/report-async.test.js` | Async report generation. |
| `tests/reportDownload.test.js` | Report file download. |

**Gaps:** `GET /api/reports/jobs/:jobId` and `GET /api/reports/jobs/:jobId/download` are not tested in `financeRoleEnforcement.test.js`. ⚠ GAP (SCHOOL_ADMIN exposure, `owner`/`finance` role restriction).

---

### Reconciliation Admin (`/api/admin/reconciliation/*`)

| Test File | What It Covers |
|-----------|---------------|
| `tests/reconciliation-scenarios.test.js` | Reconciliation run scenarios. |
| `tests/issue-334-reconciliation-scenarios.test.js` | Additional reconciliation cases. |
| `tests/admin-authorization.test.js` | 401 boundary for all `/api/admin/*` routes (reconciliation routes fall under this prefix). |

**Gaps:** `POST /api/admin/reconciliation/run`, `GET /api/admin/reconciliation`, and `PATCH /api/admin/reconciliation/:id` have no per-route 401/403 test equivalent to the runtime-admin matrix rows. ⚠ GAP (SUPER_ADMIN exposure; low public risk).

---

### Analytics (`/api/analytics/*`)

| Test File | What It Covers |
|-----------|---------------|
| `tests/issue-35-authorization-matrix.test.js` | MATRIX includes `REPORT` group covering analytics-equivalent `owner`/`finance` restriction. |

**Gaps:** `GET /api/analytics` and `GET /api/analytics/summary` have no dedicated 401/403 enforcement tests (no test equivalent to `financeRoleEnforcement.test.js` for analytics routes). ⚠ GAP (SCHOOL_ADMIN exposure, `owner`/`finance` role restriction).

---

### Summary of Gaps by Exposure

| Priority | Group | Endpoint(s) | Exposure | Gap |
|----------|-------|-------------|----------|-----|
| 1 | Payments (PUBLIC) | `POST /intent`, `POST /submit`, `POST /verify`, `GET /verify/:txHash` | PUBLIC | No auth-boundary test for public payment endpoints |
| 2 | Disputes (PUBLIC) | `POST /disputes`, `GET /disputes`, `GET /disputes/:id` | PUBLIC | No auth-boundary or data-leakage test |
| 3 | Students (PUBLIC) | `GET /students/public/:studentId` | PUBLIC | No test asserting reachability without token |
| 4 | Reports (SCHOOL_ADMIN) | `GET /reports/jobs/:jobId`, `GET /reports/jobs/:jobId/download` | SCHOOL_ADMIN | Missing from `financeRoleEnforcement.test.js` |
| 5 | Analytics (SCHOOL_ADMIN) | `GET /analytics`, `GET /analytics/summary` | SCHOOL_ADMIN | No dedicated finance-role enforcement test |
| 6 | Fees (SCHOOL_ADMIN) | `GET /fees`, `GET /fees/:className` | SCHOOL_ADMIN | No cross-school rejection test for reads |
| 7 | Disputes (SUPER_ADMIN) | `PATCH /disputes/:id/resolve`, `POST /disputes/:id/evidence` | SUPER_ADMIN | No dedicated 401/403 test |
| 8 | Audit (SUPER_ADMIN) | `GET /audit/export`, `GET /audit/verify-chain` | SUPER_ADMIN | No dedicated per-route 401/403 test |
| 9 | Reconciliation (SUPER_ADMIN) | All three routes | SUPER_ADMIN | No per-route auth enforcement test |

---

## Role Enforcement Middleware (Issue #283)

Two new middleware helpers complement the existing auth middleware:

### `requireRole(...roles)`

File: `backend/src/middleware/requireRole.js`

Enforces explicit role requirements **after** `requireAdminAuth` or
`requireSchoolAuth` has run.  If the authenticated user does not hold any of the
listed roles, the request is rejected with `403 INSUFFICIENT_ROLE`.

```js
const { requireRole } = require('../middleware/requireRole');

// Only owner or finance may generate reports
router.get('/reports', requireSchoolAuth(), requireRole('owner', 'finance'), handler);
```

**Super-admin bypass**: tokens with `role: 'admin'` or `roles: ['super_admin']`
always pass.

### `assertTenantScope`

File: `backend/src/middleware/tenantIsolation.js`

Defence-in-depth layer that verifies the school in the URL/body matches the
token's `schoolId` claim, preventing a correctly-authenticated user from acting
on a resource belonging to a different school.

```js
const { assertTenantScope } = require('../middleware/tenantIsolation');

router.get('/students', requireSchoolAuth(), assertTenantScope, handler);
```

Returns `403 TENANT_ISOLATION_VIOLATION` on a cross-tenant attempt.

---

## Cross-Tenant Isolation

Cross-tenant data access is prevented at three levels:

1. **Token level** (`requireSchoolAuth`): JWT `schoolId` must match the
   `X-School-ID` header.  Mismatch → `403 TENANT_MISMATCH`.
2. **Resource level** (`assertTenantScope`): schoolId in URL params / body must
   match the token claim.  Mismatch → `403 TENANT_ISOLATION_VIOLATION`.
3. **Query level** (controllers): every database query includes `schoolId`
   from `req.schoolId` (set from the token, not the request) as an equality
   filter.  This is enforced by the `tenantScope` Mongoose plugin and
   documented in the ownership-check column of the matrix above.

All three layers must be satisfied for a request to succeed.

---

## Testing the Authorization Matrix

The `flattenMatrix()` function exported from `authorizationMatrix.js` returns a
flat list of every endpoint with its auth config.  Use it in test suites to
enumerate all endpoints and assert that the correct middleware is registered:

```js
const { flattenMatrix } = require('../src/middleware/authorizationMatrix');

test('all SUPER_ADMIN endpoints are protected', () => {
  const endpoints = flattenMatrix().filter(e => e.authLevel === 'SUPER_ADMIN');
  // For each endpoint, verify the route stack in the Express app includes requireAdminAuth
  for (const ep of endpoints) {
    // ... assert middleware presence
  }
});
```

The `validateMatrix()` function checks the matrix for structural correctness
(all required fields present, valid auth levels, valid HTTP methods):

```js
const { validateMatrix } = require('../src/middleware/authorizationMatrix');
test('authorization matrix is valid', () => {
  expect(validateMatrix()).toBe(true);
});
```

---

## Updated Error Response Contract

| Scenario | HTTP Status | Code |
|----------|------------|------|
| No token provided | `401` | `MISSING_AUTH_TOKEN` |
| Token expired | `401` | `TOKEN_EXPIRED` |
| Invalid / malformed token | `401` | `INVALID_AUTH_TOKEN` |
| IP temporarily blocked | `429` | `IP_BLOCKED` |
| Insufficient role (`requireRole`) | `403` | `INSUFFICIENT_ROLE` |
| Token not scoped to a school | `403` | `MISSING_TENANT_CLAIM` |
| Token schoolId ≠ X-School-ID | `403` | `TENANT_MISMATCH` |
| Cross-tenant resource access | `403` | `TENANT_ISOLATION_VIOLATION` |
| MFA setup required | `403` | `MFA_SETUP_REQUIRED` |
