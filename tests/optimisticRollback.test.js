'use strict';

/**
 * Tests for issue #862 — optimistic update rollback on mutation failure.
 *
 * Covers the shared optimistic-mutation lifecycle end to end:
 *   - Snapshot is captured before the optimistic apply.
 *   - Fee-adjustment shaped mutations roll the snapshot back on rejection.
 *   - Dispute-transition shaped mutations roll the snapshot back on rejection.
 *   - Success paths reconcile the SERVER-returned entity, not the local echo.
 *   - Overlapping executions cannot destroy the first mutation's snapshot.
 *   - Screens whose mutations are disallowed for optimism (fee rules, dispute
 *     status) keep their server-confirmed flow in source.
 */

// ── Mock react exactly like frontend/src/hooks/__tests__/useOptimisticAction.test.js
// so the hook can be driven without a renderer.

let reducerState;

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useReducer: jest.fn((fn, initial) => {
      reducerState = initial;
      const dispatch = (action) => { reducerState = fn(reducerState, action); };
      return [reducerState, dispatch];
    }),
    useRef: jest.fn((init) => ({ current: init })),
    useCallback: jest.fn((fn) => fn),
  };
});

const { useOptimisticAction } = require('../frontend/src/hooks/useOptimisticAction');
const {
  pickServerEntity,
  snapshotFields,
  restoreFields,
  mergeServerEntity,
} = require('../frontend/src/utils/optimisticReconcile');

function buildHook(opts = {}) {
  reducerState = { status: 'idle', optimisticValue: undefined, error: null };
  return useOptimisticAction(opts);
}

// ── Shared fixtures ──────────────────────────────────────────────────────────

const FEE_RULE_FIELDS = ['name', 'value', 'priority', 'isActive'];
const DISPUTE_FIELDS = ['status', 'resolutionNote'];

const feeRules = () => ([
  { _id: 'rule-1', name: 'Early Payment', value: 10, priority: 1, isActive: true },
  { _id: 'rule-2', name: 'Late Penalty', value: 15, priority: 2, isActive: true },
]);

const disputes = () => ([
  { _id: 'dp-1', studentId: 'STU001', status: 'under_review', resolutionNote: null },
  { _id: 'dp-2', studentId: 'STU002', status: 'open', resolutionNote: null },
]);

// Mirrors the fee-adjustments / disputes list reducers in the pages.
function applyToList(list, id, patch) {
  return list.map((item) => (item._id === id ? { ...item, ...patch } : item));
}

function restoreFromSnapshot(list, snapshotEntry) {
  return list.map((item) => (
    item._id === snapshotEntry._id ? restoreFields(item, snapshotEntry.previous) : item
  ));
}

// ── Reconciliation helpers ───────────────────────────────────────────────────

describe('optimisticReconcile helpers', () => {
  test('pickServerEntity prefers the wrapped server entity over local echoes', () => {
    const response = { data: { rule: { _id: 'rule-1', name: 'Server Name', updatedAt: 't2' } } };
    expect(pickServerEntity(response)).toEqual({ _id: 'rule-1', name: 'Server Name', updatedAt: 't2' });
  });

  test('pickServerEntity falls back to a bare data payload', () => {
    const response = { data: { _id: 'dp-1', status: 'resolved' } };
    expect(pickServerEntity(response)._id).toBe('dp-1');
  });

  test('pickServerEntity tolerates empty payloads', () => {
    expect(pickServerEntity(null)).toBeNull();
    expect(pickServerEntity({ data: null })).toBeNull();
  });

  test('mergeServerEntity replaces the matching row with server fields', () => {
    const list = [
      { _id: 'rule-1', name: 'Local Draft', updatedAt: 't1', rowHighlight: true },
      { _id: 'rule-2', name: 'Late Penalty' },
    ];
    const merged = mergeServerEntity(list, { _id: 'rule-1', name: 'Server Name', updatedAt: 't2' });
    expect(merged[0].name).toBe('Server Name');
    expect(merged[0].updatedAt).toBe('t2');
    // Local-only UI fields survive the reconcile.
    expect(merged[0].rowHighlight).toBe(true);
    // Unrelated rows are untouched, including identity.
    expect(merged[1]).toBe(list[1]);
  });

  test('mergeServerEntity supports studentId keyed rows', () => {
    const list = [{ studentId: 'STU001', name: 'Old' }, { studentId: 'STU002', name: 'Bob' }];
    const merged = mergeServerEntity(list, { studentId: 'STU001', name: 'Server Name' }, 'studentId');
    expect(merged[0].name).toBe('Server Name');
    expect(merged[1].name).toBe('Bob');
  });

  test('snapshotFields captures only the requested fields', () => {
    const dispute = { _id: 'dp-1', status: 'open', resolutionNote: null, studentId: 'STU001' };
    const snapshot = snapshotFields(dispute, DISPUTE_FIELDS);
    expect(Object.keys(snapshot).sort()).toEqual(['resolutionNote', 'status']);
    expect(snapshot.status).toBe('open');
    expect(snapshot).not.toHaveProperty('_id');
  });
});

// ── Fee-adjustment rollback ──────────────────────────────────────────────────

describe('rollback for fee-adjustment shaped mutations', () => {
  test('restores the snapshotted rule fields when the mutation fails', async () => {
    let rules = feeRules();
    const rollbackPayloads = [];
    const hook = buildHook({
      getSnapshot: () => {
        const target = rules.find((r) => r._id === 'rule-1');
        return { _id: 'rule-1', previous: snapshotFields(target, FEE_RULE_FIELDS) };
      },
      onOptimisticApply: ({ id, patch }) => { rules = applyToList(rules, id, patch); },
      onRollback: (_value, snapshot) => {
        rollbackPayloads.push(snapshot);
        rules = restoreFromSnapshot(rules, snapshot);
      },
      onFulfilled: () => { throw new Error('fee adjustments must stay server-confirmed'); },
    });

    const before = JSON.stringify(rules);
    await expect(hook.execute(
      { id: 'rule-1', patch: { name: 'Renamed', value: 42, isActive: false } },
      () => Promise.reject(Object.assign(new Error('INVALID_TRANSITION'), { response: { data: { code: 'DUPLICATE_RULE' } } }))
    )).rejects.toThrow('INVALID_TRANSITION');

    expect(rollbackPayloads).toHaveLength(1);
    expect(rollbackPayloads[0].previous.name).toBe('Early Payment');
    // Full restoration, including financial fields, and unrelated rows intact.
    expect(JSON.stringify(rules)).toBe(before);
    expect(reducerState.status).toBe('rejected');
  });

  test('does not call rollback when the server confirms', async () => {
    const onRollback = jest.fn();
    const hook = buildHook({ onRollback, getSnapshot: () => ({ _id: 'rule-1', previous: {} }) });
    await hook.execute({ id: 'rule-1' }, () => Promise.resolve({ data: { rule: { _id: 'rule-1' } } }));
    expect(onRollback).not.toHaveBeenCalled();
    expect(reducerState.status).toBe('fulfilled');
  });
});

// ── Dispute-transition rollback ─────────────────────────────────────────────

describe('rollback for dispute-transition shaped mutations', () => {
  test('restores prior dispute status and note when resolution fails', async () => {
    let list = disputes();
    const hook = buildHook({
      getSnapshot: () => {
        const target = list.find((d) => d._id === 'dp-1');
        return { _id: 'dp-1', previous: snapshotFields(target, DISPUTE_FIELDS) };
      },
      onOptimisticApply: ({ id, patch }) => { list = applyToList(list, id, patch); },
      onRollback: (_value, snapshot) => { list = restoreFromSnapshot(list, snapshot); },
    });

    await expect(hook.execute(
      { id: 'dp-1', patch: { status: 'resolved', resolutionNote: 'Refunded manually' } },
      () => Promise.reject(new Error('INVALID_TRANSITION'))
    )).rejects.toThrow('INVALID_TRANSITION');

    const restored = list.find((d) => d._id === 'dp-1');
    expect(restored.status).toBe('under_review');
    expect(restored.resolutionNote).toBeNull();
    // Non-snapshotted fields (studentId) are never touched by the rollback.
    expect(restored.studentId).toBe('STU001');
    expect(list.find((d) => d._id === 'dp-2').status).toBe('open');
  });

  test('success path merges the server-returned dispute, not the local echo', async () => {
    let list = disputes();
    let fulfilledResult = null;
    const hook = buildHook({
      getSnapshot: () => ({ _id: 'dp-1', previous: snapshotFields(list[0], DISPUTE_FIELDS) }),
      onOptimisticApply: ({ id, patch }) => { list = applyToList(list, id, patch); },
      onFulfilled: (_value, result) => { fulfilledResult = result; },
    });

    const serverResponse = {
      data: {
        dispute: {
          _id: 'dp-1',
          status: 'resolved',
          resolutionNote: 'Server-persisted note',
          resolvedAt: '2026-12-22T00:00:00Z',
        },
      },
    };

    await hook.execute(
      { id: 'dp-1', patch: { status: 'resolved', resolutionNote: 'Local draft note' } },
      () => Promise.resolve(serverResponse)
    );

    // The page reconciles from the server payload the hook hands back.
    list = mergeServerEntity(list, pickServerEntity(fulfilledResult));
    const reconciled = list.find((d) => d._id === 'dp-1');
    expect(reconciled.resolutionNote).toBe('Server-persisted note');
    expect(reconciled.resolvedAt).toBe('2026-12-22T00:00:00Z');
    expect(reconciled.resolutionNote).not.toBe('Local draft note');
  });
});

// ── Shared-helper guarantees ─────────────────────────────────────────────────

describe('useOptimisticAction — shared helper guarantees (#862)', () => {
  test('captures the snapshot before applying the optimistic state', async () => {
    const order = [];
    const hook = buildHook({
      getSnapshot: () => { order.push('snapshot'); return { _id: 'x', previous: {} }; },
      onOptimisticApply: () => { order.push('apply'); },
    });
    await hook.execute('v', () => Promise.resolve({}));
    expect(order).toEqual(['snapshot', 'apply']);
  });

  test('surfaces the failure through onError alongside the rollback', async () => {
    const onError = jest.fn();
    const onRollback = jest.fn();
    const hook = buildHook({ onError, onRollback, getSnapshot: () => 'snap' });
    const failure = new Error('NETWORK_ERROR');
    await expect(hook.execute('v', () => Promise.reject(failure))).rejects.toThrow('NETWORK_ERROR');
    expect(onError).toHaveBeenCalledWith(failure);
    expect(onRollback).toHaveBeenCalledWith('v', 'snap');
    expect(reducerState.error).toBe(failure);
  });

  test('overlapping executions reuse the in-flight mutation and keep one snapshot', async () => {
    const getSnapshot = jest.fn(() => ({ _id: 'rule-1', previous: {} }));
    const onOptimisticApply = jest.fn();
    const hook = buildHook({ getSnapshot, onOptimisticApply });

    let resolveFirst;
    const first = hook.execute('first', () => new Promise((resolve) => { resolveFirst = resolve; }));
    const second = hook.execute('second', () => Promise.resolve('second-result'));
    const firstResult = { data: { rule: { _id: 'rule-1' } } };

    // The second trigger reuses the in-flight mutation instead of starting a
    // second one, so it settles with the first mutation's server result.
    await expect(second).resolves.toEqual(firstResult);
    expect(getSnapshot).toHaveBeenCalledTimes(1);
    expect(onOptimisticApply).toHaveBeenCalledTimes(1);
    expect(onOptimisticApply).toHaveBeenCalledWith('first');

    resolveFirst(firstResult);
    await expect(first).resolves.toEqual(firstResult);
  });
});

// ── Screen policy assertions ─────────────────────────────────────────────────

describe('screen-level optimistic policy (#862)', () => {
  const fs = require('fs');
  const path = require('path');
  const read = (rel) => fs.readFileSync(path.join(__dirname, rel), 'utf8');

  test('fee-adjustment edits are server-confirmed and reconcile server entities', () => {
    const source = read('../frontend/src/pages/fee-adjustments.jsx');
    expect(source).not.toContain('useOptimisticAction');
    expect(source).toContain('pickServerEntity');
    expect(source).toContain('mergeServerEntity');
  });

  test('dispute resolution reconciles the server-returned dispute', () => {
    const source = read('../frontend/src/pages/disputes.jsx');
    expect(source).toContain('pickServerEntity');
    expect(source).toContain('mergeServerEntity');
    expect(source).not.toContain('onOptimisticApply');
  });

  test('student profile edits route through the shared optimistic helper', () => {
    const source = read('../frontend/src/pages/dashboard.jsx');
    expect(source).toContain('useOptimisticAction');
    expect(source).toContain('snapshotFields');
    expect(source).toContain('restoreFields');
    expect(source).toContain('mergeServerEntity');
  });

  test('StudentForm delegates mutations to the shared helper when provided', () => {
    const source = read('../frontend/src/components/StudentForm.jsx');
    expect(source).toContain('onMutate');
  });

  test('notification read-state mutations use the shared helper', () => {
    const source = read('../frontend/src/components/NotificationCenter.jsx');
    expect(source).toContain('useOptimisticAction');
    expect(source).toContain('Retry');
  });

  test('policy doc documents the shared helper contract', () => {
    const doc = read('../docs/optimistic-update-policy.md');
    expect(doc).toContain('useOptimisticAction');
    expect(doc).toContain('optimisticReconcile');
  });
});
