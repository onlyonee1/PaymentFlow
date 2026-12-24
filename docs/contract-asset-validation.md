# Contract Asset Validation — Upgradeable Issuer Allowlists

## Overview

Asset issuers that the payment system trusts are managed through a governed
allowlist in `contracts/issuerAllowlist.js` rather than being baked into
deployment-time configuration.  This lets operators add new venues (e.g. an
additional USDC issuer) or revoke a compromised issuer without a full
redeployment.

## Entry Points

### `addIssuer(assetCode, issuer, actorId)`

Adds `issuer` to the allowlist for `assetCode`.  The caller identified by
`actorId` must have been registered as an admin via `registerAdmin`.  Returns
`{ assetCode, issuer, wasAlreadyPresent }`.

Adding an issuer that is already present is idempotent — the allowlist is
unchanged — but the `issuer:added` event still fires with
`wasAlreadyPresent: true` for auditability.

### `removeIssuer(assetCode, issuer, actorId, options?)`

Removes `issuer` from the allowlist for `assetCode`.  Throws with
`err.code === 'INFLIGHT_PAYMENTS'` if any in-flight payments are associated
with that issuer, unless `options.force === true` is passed.

## Admin Authorization

Only actors registered via `registerAdmin(actorId)` may call `addIssuer` or
`removeIssuer`.  Unauthorized attempts throw with `err.code === 'UNAUTHORIZED'`
and produce no event.

```js
const { registerAdmin, addIssuer } = require('./contracts/issuerAllowlist');

registerAdmin('ops-admin-01');
addIssuer('USDC', 'G...NEWISSUER', 'ops-admin-01');
```

## Events

Every successful mutation emits an event on the `events` emitter exported from
the module.  Both events include `previousIssuers`, `currentIssuers`,
`actorId`, and `timestamp` so subscribers can reconstruct the full history.

| Event | Trigger | Key Fields |
| --- | --- | --- |
| `issuer:added` | `addIssuer` succeeds | `assetCode`, `issuer`, `previousIssuers`, `currentIssuers`, `wasAlreadyPresent`, `actorId`, `timestamp` |
| `issuer:removed` | `removeIssuer` succeeds | `assetCode`, `issuer`, `previousIssuers`, `currentIssuers`, `forced`, `actorId`, `timestamp` |

```js
const { events } = require('./contracts/issuerAllowlist');

events.on('issuer:added', (payload) => {
  auditLog.write('issuer_allowlist_changed', payload);
});
```

## In-Flight Payment Protection

Before removing an issuer, callers should ensure no payments are in transit.
The module tracks this internally via `markInFlight(issuer)` and
`markSettled(issuer)`.  The payment submission path calls `markInFlight`
before broadcasting to Stellar; the confirmation path calls `markSettled`.

Attempting to remove an issuer with `inFlightCount > 0` without the force flag
produces:

```
Error: Cannot remove issuer "G...": 2 in-flight payment(s) pending.
       Pass { force: true } to override.
  code: 'INFLIGHT_PAYMENTS'
  inFlightCount: 2
```

The force flag is intended for emergency revocation of a compromised issuer and
should produce an audit event reviewed by a second operator.

## Querying the Allowlist

```js
const { isAllowed, getAllowlist } = require('./contracts/issuerAllowlist');

isAllowed('USDC', 'G...ISSUER');   // → true | false
getAllowlist('USDC');               // → ['G...AAA', 'G...BBB']
```

## Tests

`tests/contractAssetValidation.test.js` covers:

- Add / remove happy paths and event shapes.
- Unauthorized attempts.
- In-flight protection (blocked removal, settled removal, force override).
- Multi-asset isolation.
- Idempotent add.

Run with:

```bash
npx jest tests/contractAssetValidation.test.js
```
