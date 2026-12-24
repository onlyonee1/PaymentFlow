# ADR-007: Server-Sent Events Stream Authentication Scheme

| Field | Value |
|-------|-------|
| **Status** | Accepted |
| **Date** | 2026-03-02 (recorded retroactively from the SSE auth hardening work behind `tests/sse-query-param-auth.test.js`) |
| **Review date** | 2026-09-02 |
| **Deciders** | Security Team + Payments Platform Team (reviewers of the SSE auth change) |
| **Code references** | `backend/src/routes/sse.js`, `backend/src/middleware/auth.js` (`requireSchoolAuth`), `backend/src/controllers/paymentAdminController.js` (`streamPaymentEvents`), `backend/src/services/sseService.js`, `frontend/src/hooks/usePaymentStream.js` |

## Context

Payment status updates are pushed to school dashboards over Server-Sent Events.
The browser `EventSource` API cannot attach custom request headers, so the two
credentials every other API route relies on — the `Authorization: Bearer` JWT
header and the `X-School-ID` tenant header — are unavailable on the stream
connection. The stream had to remain subject to the same authentication and
tenant-isolation rules as the REST surface, without weakening them for every
other route, and without teaching the browser client a bespoke token scheme.

## Alternatives considered

| Option | Auth strength | Tenant isolation | Client cost | Verdict |
|--------|--------------|------------------|-------------|---------|
| **Session cookie (HTTP-only) for auth + `schoolId` query param for tenant scope (chosen)** | JWT-grade (same signed token, cookie transport) | Enforced server-side against token claims | None beyond `withCredentials: true` | **Chosen** |
| JWT in the query string (`?token=...`) | Same token | Same | None | Rejected: bearer tokens in URLs leak into proxies, browser history, and access logs |
| Short-lived single-purpose stream ticket issued by an authenticated REST call | Strong | Strong if ticket is school-bound | Extra round trip + new endpoint + expiry logic | Rejected: additional moving parts for no isolation gain over cookie auth |
| Unauthenticated stream, tenant filtering client-side | None | None | None | Rejected outright: leaks cross-tenant payment events |
| WebSockets instead of SSE (header-capable handshake) | Strong | Strong | New transport, proxy/upgrade configuration, heartbeat protocol | Rejected: heavier than the one-way event push the dashboard needs |

## Decision

SSE endpoints authenticate through the **existing school session cookie or
Bearer header, and carry tenant scope via the `schoolId` query parameter**:

- `requireSchoolAuth` resolves the credential from the HTTP-only
  `admin_token` cookie first, then the `Authorization: Bearer` header — the
  same verification path (`jsonwebtoken` verify + role/school claims) as every
  authenticated route. `EventSource` connects with `withCredentials: true`
  so the browser sends the cookie.
- Because `EventSource` cannot set `X-School-ID`, `requireSchoolAuth` accepts
  the requested school from the `schoolId` query parameter (and route params)
  as an alternative source of tenant scope, then rejects the request when the
  JWT's `schoolId` claim does not match it. The token claim remains the
  authoritative scope; the query parameter only names it.
- The stream handler itself applies the per-school connection cap and degraded
  Redis behaviour from `sseService`, keyed on the server-resolved `req.school`
  rather than any client-supplied value.

## Consequences

**Positive**

- The stream inherits the full JWT verification, session-revocation, and
  tenant-match checks of the REST surface; no parallel auth path exists to
  drift.
- No credential material ever appears in a URL.
- Browser clients need only `withCredentials: true`; no custom header shim or
  ticket endpoint.

**Negative / accepted risks**

- Query-string `schoolId` widens the surface for tenant-scope mistakes: any
  future middleware reading raw query params must continue to treat the token
  claim as authoritative. The mismatch rejection and
  `tests/sse-query-param-auth.test.js` pin this behaviour.
- Cookie transport couples the stream to cookie lifecycle (expiry mid-stream
  drops the connection until reconnect).
- SSE is unidirectional; any future client-to-server stream interaction needs
  a separate mechanism.

## Review criteria

Revisit this decision if: auth moves off JWT/cookie sessions (e.g. mTLS or
short-lived tickets), the stream begins carrying cross-school payloads, or a
WebSocket transport is introduced for bidirectional updates.

## References

- SSE behaviour tests: `tests/sse.test.js`, `tests/sse-query-param-auth.test.js`
- Stream consumption contract: `frontend/src/hooks/usePaymentStream.js`
- Related decisions: [ADR-003](ADR-003-webhook-ownership-hmac-signing.md) (other direction of event delivery), [ADR-006](006-async-report-generation.md) (SSE completion notification)
