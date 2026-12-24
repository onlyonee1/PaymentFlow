'use strict';

/**
 * Migration 030 — Add aggregateSeq to outbox events and seed sequence counters.
 *
 * Issue #897: outbox publications for a single payment could be observed out
 * of order by consumers. The fix introduces a monotonic per-aggregate sequence
 * number (aggregateSeq) on every outbox document. New documents receive it at
 * write time via nextOutboxSeq() (see models/outboxSequenceModel.js).
 *
 * This migration:
 *   1. Backfills aggregateSeq on all existing outbox documents that lack it,
 *      assigning values in createdAt order within each aggregate (1-based).
 *   2. Creates (or updates) the corresponding outboxsequences counter
 *      documents so the sequence continues from the right value for new writes.
 *   3. Creates the { aggregateId: 1, aggregateSeq: 1 } compound index used by
 *      the dispatcher query.
 *
 * Idempotent: documents that already have aggregateSeq are skipped.
 *
 * Rollback (down):
 *   Removes the aggregateSeq field from all outbox documents and drops the
 *   outboxsequences collection. This is safe only if no events written after
 *   the migration are still being relied on for ordering.
 */

const VERSION = '030_add_outbox_aggregate_seq';

async function up() {
  const mongoose = require('mongoose');
  const outbox = mongoose.connection.collection('outboxes');
  const sequences = mongoose.connection.collection('outboxsequences');

  // ── 1. Gather all aggregateIds that have at least one un-sequenced event ──
  const unsequenced = await outbox
    .find({ aggregateSeq: { $exists: false } })
    .sort({ aggregateId: 1, createdAt: 1 })
    .toArray();

  if (unsequenced.length === 0) {
    console.log('[Migration 030] No unsequenced outbox events found — skipping backfill.');
  } else {
    // Group by aggregateId and assign 1-based sequence numbers in createdAt order.
    const groups = new Map();
    for (const doc of unsequenced) {
      const key = doc.aggregateId;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(doc);
    }

    let updated = 0;
    for (const [aggregateId, docs] of groups) {
      // Find the highest seq already assigned for this aggregate (from earlier
      // partial runs or from live writes that raced this migration).
      const existing = await sequences.findOne({ aggregateId });
      let nextSeq = (existing && existing.seq) ? existing.seq + 1 : 1;

      for (const doc of docs) {
        await outbox.updateOne(
          { _id: doc._id, aggregateSeq: { $exists: false } },
          { $set: { aggregateSeq: nextSeq } },
        );
        nextSeq++;
        updated++;
      }

      // Upsert the sequence counter to the highest value we just assigned.
      await sequences.updateOne(
        { aggregateId },
        { $set: { seq: nextSeq - 1 } },
        { upsert: true },
      );
    }

    console.log(`[Migration 030] Backfilled aggregateSeq on ${updated} outbox event(s) across ${groups.size} aggregate(s).`);
  }

  // ── 2. Ensure the compound index exists ───────────────────────────────────
  await outbox.createIndex(
    { aggregateId: 1, aggregateSeq: 1 },
    { name: 'aggregateId_aggregateSeq', background: true },
  );

  console.log('[Migration 030] Index aggregateId_aggregateSeq ensured.');
}

async function down() {
  const mongoose = require('mongoose');
  const outbox = mongoose.connection.collection('outboxes');
  const sequences = mongoose.connection.collection('outboxsequences');

  await outbox.updateMany({}, { $unset: { aggregateSeq: '' } });
  await sequences.drop().catch(() => {
    // Collection may not exist if up() was never fully run — that is fine.
  });

  try {
    await outbox.dropIndex('aggregateId_aggregateSeq');
  } catch (_) {
    // Index may not exist.
  }

  console.log('[Migration 030] Rolled back: aggregateSeq removed, outboxsequences dropped.');
}

module.exports = { version: VERSION, up, down };
