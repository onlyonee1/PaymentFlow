/**
 * Optimistic-update reconciliation helpers — Issue #862
 *
 * Shared primitives used alongside `useOptimisticAction` so every optimistic
 * mutation follows the same lifecycle required by
 * `docs/optimistic-update-policy.md`:
 *
 *   1. Snapshot only the fields being changed (`snapshotFields`).
 *   2. Apply the optimistic update locally.
 *   3. On failure, restore the snapshot without touching unrelated or
 *      financial fields (`restoreFields`).
 *   4. On success, reconcile the entity the server returned — never the
 *      local optimistic echo (`pickServerEntity` + `mergeServerEntity`).
 */

/**
 * Response payload keys that commonly wrap a single mutated entity. The first
 * match wins; a bare object payload is used directly when no wrapper exists.
 */
const ENTITY_KEYS = ['rule', 'dispute', 'student', 'payment', 'receipt', 'notification'];

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Extract the server-returned entity from an API response.
 *
 * @param {*} response Axios-style response (`{ data: ... }`) or raw payload.
 * @returns {object|null} The server entity, or null when nothing usable exists.
 */
export function pickServerEntity(response) {
  const data = isPlainObject(response) && isPlainObject(response.data) ? response.data : null;
  if (data) {
    for (const key of ENTITY_KEYS) {
      if (isPlainObject(data[key])) return data[key];
    }
    return data;
  }
  return isPlainObject(response) ? response : null;
}

/**
 * Shallow-copy only the requested fields of an entity, for use as a rollback
 * snapshot. Financial/status fields are never captured unless explicitly
 * listed by the caller, so a rollback cannot clobber unrelated state.
 *
 * @param {object} entity
 * @param {string[]} fields
 * @returns {object}
 */
export function snapshotFields(entity, fields) {
  const snapshot = {};
  if (!isPlainObject(entity)) return snapshot;
  for (const field of fields) {
    snapshot[field] = entity[field];
  }
  return snapshot;
}

/**
 * Merge a snapshot back onto an entity, restoring prior field values.
 *
 * @param {object} entity
 * @param {object} snapshot Field values previously captured by `snapshotFields`.
 * @returns {object} New entity with the snapshot values restored.
 */
export function restoreFields(entity, snapshot) {
  if (!isPlainObject(entity) || !isPlainObject(snapshot)) return entity;
  return { ...entity, ...snapshot };
}

/**
 * Replace the matching list entry with the server-returned entity. Server
 * fields win; local-only fields are preserved so unrelated UI state survives
 * the reconcile. Returns the original list when nothing matched.
 *
 * @param {Array}  list
 * @param {object} entity Server entity to merge.
 * @param {string} [idField='_id']
 * @returns {Array}
 */
export function mergeServerEntity(list, entity, idField = '_id') {
  if (!Array.isArray(list) || !isPlainObject(entity)) return list;
  const id = entity[idField];
  if (id === undefined || id === null) return list;
  let matched = false;
  const next = list.map((item) => {
    if (!isPlainObject(item) || item[idField] !== id) return item;
    matched = true;
    return { ...item, ...entity };
  });
  return matched ? next : list;
}
