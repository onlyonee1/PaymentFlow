'use strict';

const mongoose = require('mongoose');

/**
 * Tracks the last-assigned aggregateSeq for each aggregate in the outbox.
 *
 * One document per aggregateId. The `seq` field is incremented atomically by
 * nextOutboxSeq(), which uses findOneAndUpdate with $inc so concurrent writers
 * never produce the same sequence number for the same aggregate.
 *
 * Documents in this collection are intentionally never deleted: once an
 * aggregate has outbox events the counter must keep growing to preserve
 * monotonicity even if all events for that aggregate are later processed or
 * dead-lettered.
 */
const outboxSequenceSchema = new mongoose.Schema(
  {
    aggregateId: { type: String, required: true, unique: true },
    seq:         { type: Number, default: 0 },
  },
  { _id: true, versionKey: false }
);

const OutboxSequence = mongoose.model('OutboxSequence', outboxSequenceSchema);

/**
 * Return the next monotonic sequence number for the given aggregateId.
 *
 * Uses findOneAndUpdate with upsert:true and $inc:1 so this operation is
 * atomic and safe for concurrent callers — no two callers for the same
 * aggregateId will receive the same value.
 *
 * @param {string} aggregateId
 * @param {object} [options]
 * @param {import('mongoose').ClientSession} [options.session] - Mongoose session for multi-document transactions.
 * @returns {Promise<number>} The next sequence number (1-based).
 */
async function nextOutboxSeq(aggregateId, { session } = {}) {
  const doc = await OutboxSequence.findOneAndUpdate(
    { aggregateId },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session: session || null },
  );
  return doc.seq;
}

module.exports = { OutboxSequence, nextOutboxSeq };
