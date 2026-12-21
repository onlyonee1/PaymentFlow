'use strict';

const mongoose = require('mongoose');

const outboxSchema = new mongoose.Schema(
  {
    eventId:        { type: String, required: true, unique: true, index: true },
    eventType:      { type: String, required: true, index: true },
    aggregateId:    { type: String, required: true, index: true },
    aggregateType:  { type: String, required: true },

    /**
     * Monotonically increasing sequence number scoped to (aggregateId).
     * Assigned at insert time by the writer via an atomic findOneAndUpdate
     * on the outbox_sequences collection (see outboxSequence model).
     * The dispatcher uses this field to enforce per-aggregate in-order
     * delivery: event N+1 for a given aggregate is never dispatched until
     * event N has been marked processed or dead-lettered.
     * Consumers may use it to detect and tolerate gaps (dead-lettered events
     * leave a gap in the sequence; consumers should deduplicate by eventId
     * rather than assuming contiguous delivery).
     */
    aggregateSeq:   { type: Number, required: true },

    payload:        { type: mongoose.Schema.Types.Mixed, required: true },

    processed:      { type: Boolean, default: false, index: true },
    processedAt:    { type: Date, default: null },

    retryCount:     { type: Number, default: 0 },
    lastError:      { type: String, default: null },

    deadLettered:       { type: Boolean, default: false, index: true },
    deadLetteredAt:     { type: Date, default: null },
    deadLetterReason:   { type: String, default: null },
  },
  {
    timestamps: true,
  }
);

outboxSchema.index({ processed: 1, deadLettered: 1, createdAt: 1 });
outboxSchema.index({ eventType: 1, processed: 1 });
// Composite index used by the dispatcher to fetch and sort pending events
// for a given aggregate in sequence order.
outboxSchema.index({ aggregateId: 1, aggregateSeq: 1 });

module.exports = mongoose.model('Outbox', outboxSchema);
