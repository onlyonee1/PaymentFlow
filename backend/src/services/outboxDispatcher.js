'use strict';

const Outbox = require('../models/outboxModel');
const paymentEvents = require('../events/paymentEvents');
const logger = require('../utils/logger').child('OutboxDispatcher');

const BATCH_SIZE = 100;
const MAX_RETRIES = parseInt(process.env.OUTBOX_MAX_RETRIES, 10) || 3;
const DISPATCH_INTERVAL_MS = parseInt(process.env.OUTBOX_DISPATCH_INTERVAL_MS, 10) || 5000;
let _dispatchTimer = null;

async function deadLetterOutboxEvent(event, retryCount, errorMessage) {
  logger.error('Outbox event exceeded max retries', {
    eventId: event.eventId,
    eventType: event.eventType,
    error: errorMessage,
    retryCount,
    maxRetries: MAX_RETRIES,
  });

  await Outbox.findByIdAndUpdate(event._id, {
    retryCount,
    lastError: errorMessage,
    deadLettered: true,
    deadLetteredAt: new Date(),
    deadLetterReason: 'max_retries_exhausted',
  });
}

/**
 * Dispatch a single outbox event to its listeners.
 *
 * Returns true if the event was successfully processed (or dead-lettered and
 * should be considered "done" for ordering purposes), false if it was retried
 * and the aggregate drain should stop until the next tick.
 *
 * "Done" here means: the dispatcher has made a final decision for this event
 * and the next event in sequence may proceed. A dead-lettered event is
 * considered done — the gap it leaves is acceptable; consumers must deduplicate
 * by eventId rather than assuming a contiguous sequence.
 */
async function _dispatchOne(event) {
  try {
    if ((event.retryCount || 0) >= MAX_RETRIES) {
      await deadLetterOutboxEvent(event, event.retryCount || 0, event.lastError || 'Retry budget exhausted');
      // Dead-lettered — treat as done so the aggregate sequence can advance.
      return true;
    }

    const results = await paymentEvents.asyncEmit(event.eventType, event.payload);

    // If any listener failed (rejected), treat the whole dispatch as failed so
    // the event gets retried or dead-lettered rather than being permanently
    // marked processed with unprocessed side-effects.
    const rejected = results.filter((r) => r.status === 'rejected');
    if (rejected.length > 0) {
      const messages = rejected.map((r) => r.reason?.message || String(r.reason));
      throw new Error(`Listener(s) rejected: ${messages.join('; ')}`);
    }

    await Outbox.findByIdAndUpdate(event._id, {
      processed: true,
      processedAt: new Date(),
    });

    return true;
  } catch (err) {
    const retryCount = (event.retryCount || 0) + 1;

    if (retryCount >= MAX_RETRIES) {
      await deadLetterOutboxEvent(event, retryCount, err.message);
      // Final dead-letter — advance the sequence.
      return true;
    }

    await Outbox.findByIdAndUpdate(event._id, {
      retryCount,
      lastError: err.message,
    });

    // Will be retried on the next tick — do not advance past this event.
    return false;
  }
}

/**
 * Fetch a batch of pending outbox events and dispatch them in per-aggregate
 * sequence order.
 *
 * Ordering guarantee:
 *   For each aggregate, events are sorted ascending by aggregateSeq. If event
 *   N fails and is queued for retry, dispatch stops for that aggregate in this
 *   tick — event N+1 is not dispatched until N is either processed or
 *   dead-lettered. Aggregates are independent of each other and are processed
 *   concurrently within a tick.
 *
 * Gap tolerance for consumers:
 *   A dead-lettered event leaves a gap in the sequence. Consumers must
 *   deduplicate by eventId rather than relying on contiguous delivery.
 */
async function dispatchOutboxEvents() {
  try {
    // Fetch a broad batch sorted by aggregateId then aggregateSeq so related
    // events arrive pre-grouped. createdAt is a secondary sort for events that
    // pre-date the aggregateSeq field (aggregateSeq = 0 / undefined).
    const batch = await Outbox
      .find({ processed: false, deadLettered: { $ne: true } })
      .limit(BATCH_SIZE)
      .sort({ aggregateId: 1, aggregateSeq: 1, createdAt: 1 });

    if (batch.length === 0) return;

    // Group events by aggregateId. Within each group they are already sorted
    // by aggregateSeq (ascending) thanks to the sort above.
    const groups = new Map();
    for (const event of batch) {
      const key = event.aggregateId;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(event);
    }

    // Dispatch each aggregate group concurrently, but within each group
    // process events strictly in sequence: stop as soon as one is retried.
    await Promise.all(
      Array.from(groups.values()).map(async (events) => {
        for (const event of events) {
          const done = await _dispatchOne(event);
          if (!done) {
            // This event will be retried on the next tick. Do not dispatch
            // subsequent events for this aggregate out of order.
            break;
          }
        }
      })
    );

    logger.debug('Dispatched outbox events', { count: batch.length });
  } catch (err) {
    logger.error('Outbox dispatch error', { error: err.message });
  }
}

function startOutboxDispatcher() {
  if (_dispatchTimer) return;
  // dispatchOutboxEvents already catches everything it awaits internally, but
  // passing an async function straight to setInterval is a structural trap:
  // Node never observes the returned promise, so any *future* change that adds
  // an await outside its try/catch would silently become an unhandled
  // rejection — and, per docs/error-handling.md, that crashes the whole
  // multi-tenant process over a background job affecting a single school's
  // event. This terminal .catch() is the boundary that makes that impossible
  // regardless of what dispatchOutboxEvents does internally.
  _dispatchTimer = setInterval(() => {
    dispatchOutboxEvents().catch((err) => {
      logger.error('Outbox dispatch tick failed unexpectedly', { error: err.message, stack: err.stack });
    });
  }, DISPATCH_INTERVAL_MS);
  if (_dispatchTimer.unref) _dispatchTimer.unref();
  logger.info('Outbox dispatcher started');
}

function stopOutboxDispatcher() {
  if (_dispatchTimer) {
    clearInterval(_dispatchTimer);
    _dispatchTimer = null;
    logger.info('Outbox dispatcher stopped');
  }
}

module.exports = {
  dispatchOutboxEvents,
  startOutboxDispatcher,
  stopOutboxDispatcher,
};
