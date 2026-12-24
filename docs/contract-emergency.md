# Emergency Pause Procedures

This document describes the emergency pause mechanism introduced in issue #907,
including the new **pauser role**, unpause rules, and the auditable events that
are emitted for every pause-state transition.

---

## Overview

Prior to #907 the emergency pause capability was held by the same key as the
general upgrade admin. That meant any operational responder who needed to
pause quickly also had to hold upgrade rights — an unnecessary privilege
escalation. Issue #907 separates these concerns:

| Capability | `pauser` role | `admin` role |
|------------|:-------------:|:------------:|
| pause      | ✅            | ✅           |
| unpause (after cooldown) | ✅ | ✅        |
| unpause (immediately)    | ❌ | ✅        |
| upgrade    | ❌            | ✅           |

---

## Roles

### `pauser` (`ROLE_PAUSER`)

Held by on-call operational responders. This role exists solely to trigger
and release emergency pauses.

**Can:**
- Call `pause()` immediately with no additional approval.
- Call `unpause()` after the cooldown period (5 minutes) has elapsed since
  the system was paused.

**Cannot:**
- Call `upgrade()`.
- Unpause before the cooldown has elapsed (error: `COOLDOWN_NOT_ELAPSED`).

### `admin` (`ROLE_ADMIN`)

Held by engineers with deployment authority. This role retains full control.

**Can:**
- Call `pause()` at any time.
- Call `unpause()` at any time (no cooldown restriction).
- Call `upgrade()`.

---

## Pause

Any holder of `ROLE_PAUSER` or `ROLE_ADMIN` can pause the system by calling:

```js
const { pause, ROLE_PAUSER } = require('./emergencyPauseService');
pause(performedBy, ROLE_PAUSER);
```

Where `performedBy` is a string identifier for the actor (user ID, key ID, or
service account name). The function throws `UNAUTHORISED_ROLE` if the supplied
role is not recognised.

---

## Unpause

### Pauser + cooldown

After a pause has been in effect for at least **5 minutes** (`UNPAUSE_COOLDOWN_MS`),
the holder of `ROLE_PAUSER` may release it:

```js
const { unpause, ROLE_PAUSER } = require('./emergencyPauseService');
unpause(performedBy, ROLE_PAUSER, pausedAt);
```

`pausedAt` is the `Date` (or ISO string) at which the pause was initiated. If
less than 5 minutes have elapsed the function throws `COOLDOWN_NOT_ELAPSED`
with the number of seconds remaining.

The cooldown prevents a faulty automatic process from pausing and immediately
unpausing in a tight loop without human review.

### Admin override

`ROLE_ADMIN` bypasses the cooldown entirely:

```js
unpause(performedBy, ROLE_ADMIN, pausedAt);
```

This is intended for false-positive pauses where waiting 5 minutes would
cause unnecessary downtime.

---

## Upgrade

Only `ROLE_ADMIN` can trigger upgrades:

```js
const { upgrade, ROLE_ADMIN } = require('./emergencyPauseService');
upgrade(performedBy, ROLE_ADMIN);
```

Calling `upgrade()` with `ROLE_PAUSER` throws `UNAUTHORISED_ROLE`.

---

## Auditable Events

All pause-state transitions emit events on the exported `pauseEvents`
EventEmitter. Downstream audit subscribers should attach listeners before any
pause operations begin.

| Event      | Emitted when                        | Payload fields                        |
|------------|-------------------------------------|---------------------------------------|
| `paused`   | `pause()` succeeds                  | `performedBy`, `role`, `timestamp`    |
| `unpaused` | `unpause()` succeeds                | `performedBy`, `role`, `timestamp`    |
| `upgraded` | `upgrade()` succeeds                | `performedBy`, `role`, `timestamp`    |

`timestamp` is an ISO 8601 UTC string generated at the moment the action
completes.

**Example audit subscriber:**

```js
const { pauseEvents } = require('./emergencyPauseService');
const { logAudit }    = require('./auditService');

for (const event of ['paused', 'unpaused', 'upgraded']) {
  pauseEvents.on(event, (payload) => {
    logAudit({
      action:     `SYSTEM_${event.toUpperCase()}`,
      actor:      payload.performedBy,
      targetType: 'system',
      details:    payload,
    }).catch((err) => logger.error('Audit write failed', { err }));
  });
}
```

Events are **not** emitted if the operation throws (e.g. `UNAUTHORISED_ROLE` or
`COOLDOWN_NOT_ELAPSED`), so the absence of an event reliably indicates the
operation did not complete.

---

## Error Reference

| Error code              | Thrown by          | Cause                                               |
|-------------------------|--------------------|-----------------------------------------------------|
| `UNAUTHORISED_ROLE`     | `pause`, `unpause`, `upgrade` | Supplied role is not permitted for the operation. |
| `COOLDOWN_NOT_ELAPSED`  | `unpause`          | `ROLE_PAUSER` attempted to unpause before the 5-minute cooldown. |

---

## Operational Runbook

1. **Trigger pause** — On-call responder calls `pause(actorId, ROLE_PAUSER)`.
   The `paused` event is logged to the audit trail automatically.
2. **Investigate** — Use the 5-minute cooldown window to assess the incident.
3. **Release pause (pauser)** — After 5 minutes, call
   `unpause(actorId, ROLE_PAUSER, pausedAt)`. The `unpaused` event is logged.
4. **Release pause (admin override)** — If the pause was a false positive and
   waiting is unacceptable, an admin calls `unpause(actorId, ROLE_ADMIN, pausedAt)`.
5. **Post-incident** — Review the audit log for `SYSTEM_PAUSED` and
   `SYSTEM_UNPAUSED` events. Verify no `SYSTEM_UPGRADED` events occurred during
   the pause unless explicitly authorised.

---

## Related Documents

- [`docs/key-rotation.md`](./key-rotation.md) — How to rotate the pauser and
  admin keys separately.
- [`docs/security.md`](./security.md) — Broader security model.
- [`docs/operator-runbooks.md`](./operator-runbooks.md) — General operator
  procedures.
