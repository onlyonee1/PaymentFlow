'use strict';

const Outbox = require('../models/outboxModel');
const paymentEvents = require('../events/paymentEvents');
const logger = require('../utils/logger').child('OutboxDispatcher');

const BATCH_SIZE = 100;
const MAX_RETRIES = parseInt(process.env.OUTBOX_MAX_RETRIES, 10) || 5;
const DISPATCH_INTERVAL_MS = parseInt(process.env.OUTBOX_DISPATCH_INTERVAL_MS, 10) || 5000;
/**
 * How long (ms) a dispatcher worker holds the dispatch lock on an event.
 * Must exceed the expected processing time for a single event.
 * If the worker crashes the lock expires automatically so another worker
 * can reclaim the event after LOCK_TTL_MS.
 */
const LOCK_TTL_MS = parseInt(process.env.OUTBOX_LOCK_TTL_MS, 10) || 30000;

let _dispatchTimer = null;

// Exponential back-off delays in milliseconds: 1s, 2s, 4s, 8s, then 8s for
// all subsequent attempts (capped). Index is (attemptNumber - 1).
const BACKOFF_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];

function getOutboxBackoffMs(attemptNumber) {
  const idx = Math.max(0, attemptNumber - 1);
  return BACKOFF_DELAYS_MS[Math.min(idx, BACKOFF_DELAYS_MS.length - 1)];
}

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
    lockedUntil: null,
  });
}

/**
 * Try to atomically claim an outbox event for dispatch by setting its
 * lockedUntil to now + LOCK_TTL_MS.
 *
 * The findOneAndUpdate filter requires that the event is still unclaimed
 * (lockedUntil is null or already expired). This prevents two concurrent
 * dispatcher instances from double-delivering the same event.
 *
 * @param {object} event Mongoose outbox document.
 * @returns {Promise<boolean>} true if the lock was acquired, false otherwise
 */
async function tryClaimEvent(event) {
  const now = new Date();
  const lockExpiry = new Date(now.getTime() + LOCK_TTL_MS);

  const claimed = await Outbox.findOneAndUpdate(
    {
      _id: event._id,
      processed: false,
      deadLettered: { $ne: true },
      // Only claim if not currently locked by another worker.
      $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
    },
    { $set: { lockedUntil: lockExpiry } },
    { new: false },
  );

  return claimed !== null;
}

/**
 * Dispatches outbox events through outboxDispatcher.
 * @returns {Promise<void>} Completes without a return value.
 */
async function dispatchOutboxEvents() {
  const now = new Date();

  try {
    // Fetch candidate events:
    //   - not yet processed
    //   - not dead-lettered
    //   - lock expired or absent (so the batch query is safe)
    //   - scheduledAfter in the past or absent
    const batch = await Outbox.find({
      processed: false,
      deadLettered: { $ne: true },
      $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
      $or: [{ scheduledAfter: null }, { scheduledAfter: { $lte: now } }], // eslint-disable-line no-dupe-keys
    })
      .limit(BATCH_SIZE)
      .sort({ createdAt: 1 });

    for (const event of batch) {
      // Idempotency guard: if the event was processed between the batch fetch
      // and now (e.g. by another dispatcher pod), skip it.
      if (event.processed && event.processedAt) {
        logger.debug('Outbox event already processed; skipping', { eventId: event.eventId });
        continue;
      }

      // Honour scheduledAfter (could have been set to a future date on a
      // previous retry attempt via the batch query we use the index, but
      // double-check in-memory to be safe).
      if (event.scheduledAfter && event.scheduledAfter > now) {
        logger.debug('Outbox event scheduled for future; skipping', {
          eventId: event.eventId,
          scheduledAfter: event.scheduledAfter,
        });
        continue;
      }

      // Attempt to acquire the dispatch lock.  If another worker beat us to
      // it, skip this event — it will be processed by that worker.
      const locked = await tryClaimEvent(event);
      if (!locked) {
        logger.debug('Outbox event already locked by another worker; skipping', { eventId: event.eventId });
        continue;
      }

      try {
        if ((event.retryCount || 0) >= MAX_RETRIES) {
          await deadLetterOutboxEvent(event, event.retryCount || 0, event.lastError || 'Retry budget exhausted');
          continue;
        }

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

        await Outbox.findByIdAndUpdate(event._id, {
          processed: true,
          processedAt: new Date(),
          lockedUntil: null,
        });
      } catch (err) {
        const retryCount = (event.retryCount || 0) + 1;

        if (retryCount >= MAX_RETRIES) {
          await deadLetterOutboxEvent(event, retryCount, err.message);
        } else {
          // Exponential backoff: schedule the next retry attempt.
          const backoffMs = Math.min(1000 * Math.pow(2, retryCount), 60000);
          const scheduledAfter = new Date(now.getTime() + backoffMs);
          await Outbox.findByIdAndUpdate(event._id, {
            retryCount,
            lastError: err.message,
            lockedUntil: null,
            scheduledAfter,
          });
        }
      }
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

/**
 * Manages outbox dispatcher for outboxDispatcher.
 * @returns {void} Completes without a return value.
 */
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

/**
 * Manages outbox dispatcher for outboxDispatcher.
 * @returns {void} Completes without a return value.
 */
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
  // Exported for testing only:
  tryClaimEvent,
};
