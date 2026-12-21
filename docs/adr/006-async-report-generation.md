# ADR-006: Async Report Generation Model

| Field | Value |
|-------|-------|
| **Status** | Accepted |
| **Date** | 2026-02-14 (recorded retroactively from issue #621 and its merged PR) |
| **Review date** | 2026-08-14 |
| **Deciders** | Payments & Reporting Team (issue #621 reviewers); Platform on-call lead |
| **Code references** | `backend/src/queue/reportQueue.js`, `backend/src/services/reportQueueService.js`, `backend/src/models/reportJobModel.js`, `backend/src/services/reportService.js`, `backend/src/routes/reportRoutes.js` |

## Context

Full-year financial reports covering 10k+ students aggregate tens of thousands of
payment documents. Generated synchronously inside an HTTP request handler, those
aggregations regularly exceeded the request lifecycle budget and timed out
(> 30 s), surfacing as `504 GATEWAY_TIMEOUT` / dropped connections to school
administrators. The report surface needed to:

1. Return a response to the caller immediately, regardless of report size.
2. Survive worker restarts without losing or duplicating a report job.
3. Bound MongoDB aggregation cost so a slow pipeline cannot pin a pool
   connection indefinitely.
4. Keep small reports (daily/weekly views) on the existing fast synchronous
   path, so the dashboard does not pay a polling round trip for cheap queries.
5. Reuse the queue infrastructure already required for transaction processing
   (see [ADR-005](005-transaction-queue-and-retry-backend.md)) rather than
   introducing a second job substrate.

## Alternatives considered

| Option | Durability | Latency to first response | Extra dependency | Verdict |
|--------|-----------|---------------------------|------------------|---------|
| **BullMQ report queue + job polling (chosen)** | Yes (Redis-backed queue, retries) | `202 Accepted` immediately | Redis (already deployed for ADR-005) | **Chosen** |
| Keep synchronous path, raise HTTP/proxy timeouts | No | Still 30 s+ before any bytes | None | Rejected: moves the failure to the proxy and holds pool connections for the full aggregation |
| Client-driven chunked pagination (per-month fetches) | N/A | Fast per chunk | None | Rejected: pushes correctness burden to every caller and cannot produce a single consistent CSV artifact |
| MongoDB change streams / tailable cursors as a "job" channel | No (cursor breaks on repl-set stepdown) | Immediate | None | Rejected: not a durable job queue; replay semantics unclear |
| Separate report microservice with its own worker pool | Yes | Immediate | New service, registry, deploy target | Rejected: operationally too heavy for the current single-process topology |
| Cron-scheduled pre-generation of all reports | Yes | Immediate for cached range | Cron infra | Rejected: unbounded fan-out of mostly-unread artifacts; schools pick arbitrary date ranges |

## Decision

Large reports are generated **asynchronously through the BullMQ
`report-generation` queue**, while reports below the size threshold stay on the
synchronous path:

- `POST /api/reports?async=true` enqueues a job and returns `202 Accepted` with
  `{ jobId, statusUrl }`. The async path is honoured when the requested date range
  spans at least `LARGE_REPORT_THRESHOLD_DAYS` (default 30) days.
- A BullMQ worker (`reportQueueService`) executes `generate-report` jobs (2
  attempts, 5 s exponential backoff base) and persists progress into a
  `ReportJob` document.
- Callers poll `GET /api/reports/jobs/:jobId` and download the artifact from
  `GET /api/reports/jobs/:jobId/download`; connected dashboard clients also
  receive the completion over the SSE stream (ADR-007).
- Completed artifacts expire via a TTL index on `ReportJob.expiresAt`
  (default 6 hours) instead of accumulating unbounded result payloads.
- Every report aggregation passes MongoDB `maxTimeMS`
  (`DB_REPORT_AGGREGATION_MAX_TIME_MS`, default 15 000 ms) so slow pipelines
  abort server-side rather than pinning a pool connection for the request
  lifetime.

## Consequences

**Positive**

- No report request can time out at the HTTP layer: every large report returns
  a job handle immediately.
- Job state survives worker restarts, and retries absorb transient aggregation
  failures without caller intervention.
- Aggregation time budgets protect the shared connection pool from
  report-shaped denial of service.
- The queue reuses the Redis dependency already justified by ADR-005, so no new
  runtime substrate was introduced.

**Negative / accepted risks**

- Callers must implement poll-or-subscribe handling for `202` responses; the
  synchronous/synchronous threshold switch means two response shapes exist on
  one endpoint (`async=true` honoured only for large ranges).
- Artifacts are ephemeral (6 h TTL) — callers must download promptly; there is
  no durable object store for historical exports.
- Redis degradation degrades async reports even though the data itself lives
  in MongoDB; the queue has no MongoDB fallback equivalent to the transaction
  retry path.

## Review criteria

Revisit this decision if: an object store is introduced for durable exports;
report volume makes the 2-worker concurrency cap (`REPORT_QUEUE_CONCURRENCY`) a
bottleneck; a MongoDB-backed queue fallback is added for ADR-005; or the SSE
completion channel (ADR-007) is replaced by a different push mechanism.

## References

- Async report behaviour doc: [`docs/async-report-generation.md`](../async-report-generation.md)
- Queue durability summary: [`docs/architecture.md`](../architecture.md) — "Queue Durability"
- Related decisions: [ADR-005](005-transaction-queue-and-retry-backend.md), [ADR-007](007-sse-stream-authentication.md)
