# ADR-004 — Multi-tenancy isolation approach

| Field | Value |
|-------|-------|
| **Status** | Superseded by [ADR-001 — Shared-schema multi-tenancy](ADR-001-multi-tenancy.md) |
| **Date** | 2024-04-01 |
| **Review date** | 2026-04-01 (superseded) |
| **Deciders** | PaymentFlow Core Team |
| **Code references** | `backend/src/models/`, `backend/src/middleware/tenantIsolation.js` |

## Context

PaymentFlow serves many schools from one deployment. The original record
evaluated how to keep one school's students, payments, fees, and reports
invisible to every other school. Two isolation models were viable: a shared
collection set with a `schoolId` discriminator on every document and query, or
physically separate databases/collections per school.

## Alternatives considered

| Option | Isolation strength | Operational cost | Verdict |
|--------|-------------------|-------------------|---------|
| Database-per-school | Physical | High (migration fan-out, connection pools per tenant) | Rejected: unbounded operational cost as school count grows |
| Collection-per-school | Physical | Medium (index/schema sprawl) | Rejected: schema migrations multiply by tenant count |
| **Shared schema with `schoolId` scoping** | Logical (enforced by query plugin + request context) | Low | **Chosen here; refined and superseded by ADR-001** |

## Decision

Adopt a shared data model in which every tenant-owned document carries a
`schoolId`, and every query is scoped through the school request context. This
record was later superseded by
[ADR-001 — Shared-schema multi-tenancy](ADR-001-multi-tenancy.md), which keeps
the same decision and documents the enforcement mechanism (tenant query plugin,
request context, tenant-scoped indexes) in place of this implementation
description.

## Consequences

**Positive**

- One migration, one index set, one connection pool for all tenants.
- Cross-school operational features (super-admin views, reconciliation) remain
  expressible without cross-database joins.

**Negative / accepted risks**

- Isolation is only as strong as the query-layer discipline; every new model
  and query must carry the `schoolId` scope. The superseding record and the
  tenant-isolation tests pin this.

## Review criteria

Revisit only if a regulatory or contractual requirement demands physical
tenant separation; see the superseding ADR-001 for the active review criteria.
