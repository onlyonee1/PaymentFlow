# Event Schema Changelog

This file records breaking and additive changes to the outbox event schema.
Consumers that parse outbox event payloads or the outbox document shape should
review this log when upgrading.

---

## [2024] Issue #897 — aggregateSeq field added to outbox documents

### What changed

Every outbox document now carries an `aggregateSeq` field: a positive integer
that is monotonically increasing within a single `aggregateId`. The sequence
starts at 1 for the first event written for each aggregate and increments by 1
for every subsequent event on that aggregate, regardless of event type.

The counter is managed by the `outboxsequences` collection (one document per
`aggregateId`) using an atomic `findOneAndUpdate` with `$inc` to prevent
concurrent writers from producing duplicate values.

### Schema diff

```diff
 {
   eventId:       String,   // unchanged – UUID, unique across all events
   eventType:     String,   // unchanged
   aggregateId:   String,   // unchanged – the payment txHash or equivalent key
   aggregateType: String,   // unchanged
+  aggregateSeq:  Number,   // NEW – monotonic per-aggregate sequence (1-based)
   payload:       Mixed,    // unchanged
   processed:     Boolean,  // unchanged
   ...
 }
```

### New index

```
{ aggregateId: 1, aggregateSeq: 1 }
```

Added to the `outboxes` collection. The dispatcher uses it to fetch and sort
pending events for each aggregate in order.

### Dispatcher behaviour change

The outbox dispatcher now groups pending events by `aggregateId` and processes
each group in ascending `aggregateSeq` order. If event N for a given aggregate
fails and is queued for retry, dispatch stops for that aggregate in the current
tick — event N+1 is not dispatched until N is either processed or
dead-lettered. Aggregates are still processed concurrently with each other.

### Consumer guidance

- **Deduplication**: use `eventId` (UUID) as the deduplication key. Do not
  assume that every sequence number will be delivered — a dead-lettered event
  leaves a permanent gap.
- **Gap tolerance**: if your consumer tracks the last-seen `aggregateSeq` per
  aggregate, treat any jump greater than 1 as a gap caused by a dead-lettered
  event rather than as an out-of-order delivery error.
- **Ordering assertions**: you may now assert that all delivered events for a
  given `aggregateId` arrive in strictly ascending `aggregateSeq` order.

### Migration

Run `030_add_outbox_aggregate_seq` to backfill `aggregateSeq` on existing
outbox documents and create the new index. The migration is idempotent.

---

## Prior history

No schema changes were recorded before this file was created. See
`CHANGELOG.md` for general release notes.
