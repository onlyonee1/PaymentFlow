/**
 * reportFilterPresets — Issue #1034
 *
 * Pure, storage-agnostic helpers for the "saved report filter presets"
 * feature on the Reports page.
 *
 * A preset is a named, sanitised snapshot of the report filter state:
 *
 *   {
 *     id:        string   — stable identifier (used as the <option> value)
 *     name:      string   — user-supplied, trimmed, non-empty, unique (case-insensitive)
 *     filters:   object   — { startDate, endDate, className, studentId, paymentStatus }
 *     createdAt: string   — ISO timestamp
 *     updatedAt: string   — ISO timestamp
 *   }
 *
 * Everything here is side-effect free except the two localStorage helpers
 * (`loadReportFilterPresets` / `persistReportFilterPresets`), which never
 * throw: a missing or corrupted store degrades to "no presets" instead of
 * breaking the Reports page.
 */

// ─── Constants ───────────────────────────────────────────────────────────────

/** localStorage key holding the serialised preset list. */
export const REPORT_FILTER_PRESET_STORAGE_KEY = "reportFilterPresets";

/** localStorage key holding the id of the most recently applied preset. */
export const REPORT_FILTER_PRESET_LAST_APPLIED_KEY = "reportFilterPresetLastApplied";

/** Upper bound on stored presets — keeps localStorage bounded. */
export const REPORT_FILTER_PRESET_LIMIT = 20;

/** Maximum length of a preset name. */
export const REPORT_FILTER_PRESET_NAME_MAX_LENGTH = 60;

/** Maximum length of a free-text filter value (class name, student id). */
const FILTER_TEXT_MAX_LENGTH = 120;

/** The report filter keys a preset can carry. Anything else is dropped. */
export const REPORT_FILTER_KEYS = [
  "startDate",
  "endDate",
  "className",
  "studentId",
  "paymentStatus",
];

/** Blank filter state — every key present, every value empty. */
export const EMPTY_REPORT_FILTERS = REPORT_FILTER_KEYS.reduce((acc, key) => {
  acc[key] = "";
  return acc;
}, {});

/** ISO 8601 date-only pattern (YYYY-MM-DD), shared with useAuditFilters. */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Values accepted for the payment-status filter ("" means "all"). */
const PAYMENT_STATUS_VALUES = new Set([
  "",
  "valid",
  "overpaid",
  "underpaid",
  "confirmed",
  "pending",
]);

// ─── Storage resolution ──────────────────────────────────────────────────────

/**
 * Resolve the default persistence target without assuming a browser.
 * Returns null in Node / SSR / blocked-storage environments.
 */
export function resolveReportPresetStorage(explicit) {
  if (explicit) return explicit;
  try {
    if (typeof localStorage !== "undefined" && localStorage) return localStorage;
  } catch {
    /* blocked or unavailable — callers degrade gracefully */
  }
  return null;
}

/** True when presets can be persisted at all. */
export function reportPresetStorageAvailable(explicit) {
  return resolveReportPresetStorage(explicit) !== null;
}

// ─── Filter sanitising ──────────────────────────────────────────────────────

/**
 * Sanitise a single report filter value.
 *
 * Dates must match YYYY-MM-DD, the payment status must be one of the select's
 * known values, and free-text fields are trimmed and length-capped. Invalid
 * input collapses to "" (i.e. "no filter") so a corrupt preset can never push a
 * malformed query parameter at the API.
 *
 * @param {string} key - one of REPORT_FILTER_KEYS
 * @param {*} raw
 * @returns {string}
 */
export function sanitizeReportFilterValue(key, raw) {
  if (raw === null || raw === undefined) return "";
  const value = String(raw).trim();
  if (!value) return "";

  switch (key) {
    case "startDate":
    case "endDate":
      return DATE_RE.test(value) ? value : "";
    case "paymentStatus":
      return PAYMENT_STATUS_VALUES.has(value) ? value : "";
    case "className":
    case "studentId":
      return value.slice(0, FILTER_TEXT_MAX_LENGTH);
    default:
      return "";
  }
}

/**
 * Sanitise a whole filter object: known keys only, values validated, missing
 * keys filled with "".
 *
 * @param {object} raw
 * @returns {object} a fresh { ...EMPTY_REPORT_FILTERS }-shaped object
 */
export function sanitizeReportFilters(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const filters = {};
  for (const key of REPORT_FILTER_KEYS) {
    filters[key] = sanitizeReportFilterValue(key, source[key]);
  }
  return filters;
}

/** True when at least one filter has a non-empty value. */
export function hasActiveReportFilters(filters) {
  const clean = sanitizeReportFilters(filters);
  return REPORT_FILTER_KEYS.some((key) => clean[key] !== "");
}

/**
 * Human-readable summary of a filter set, used in the preset list and the
 * saved-preset hint under the filter form.
 *
 * @param {object} filters
 * @param {string} [noneLabel="None"] - label shown when nothing is filtered
 * @returns {string}
 */
export function describeReportFilters(filters, noneLabel = "None") {
  const clean = sanitizeReportFilters(filters);
  const parts = REPORT_FILTER_KEYS
    .filter((key) => clean[key] !== "")
    .map((key) => `${key}: ${clean[key]}`);
  return parts.length > 0 ? parts.join(", ") : noneLabel;
}

/** Build the API query params for the current filters (empty keys omitted). */
export function reportFiltersToParams(filters) {
  const clean = sanitizeReportFilters(filters);
  const params = {};
  for (const key of REPORT_FILTER_KEYS) {
    if (clean[key]) params[key] = clean[key];
  }
  return params;
}

// ─── Preset construction / decoding ──────────────────────────────────────────

/** Trim and length-cap a candidate preset name. Returns "" when unusable. */
export function normalizeReportPresetName(raw) {
  if (raw === null || raw === undefined) return "";
  const name = String(raw).replace(/\s+/g, " ").trim();
  return name.slice(0, REPORT_FILTER_PRESET_NAME_MAX_LENGTH);
}

function makePresetId() {
  return `report-preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Build a fresh preset record from a name and a raw filter object.
 * Both inputs are sanitised; an unusable name yields null.
 *
 * @returns {object|null}
 */
export function createReportFilterPreset({ name, filters } = {}) {
  const normalizedName = normalizeReportPresetName(name);
  if (!normalizedName) return null;
  const now = new Date().toISOString();
  return {
    id: makePresetId(),
    name: normalizedName,
    filters: sanitizeReportFilters(filters),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Decode one untrusted preset record (localStorage contents, older schema).
 * Accepts `filters` or the legacy `params` field. Returns null when the
 * record is not a usable preset so corrupt entries are silently dropped.
 *
 * @param {*} raw
 * @returns {object|null}
 */
export function decodeReportFilterPreset(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const name = normalizeReportPresetName(raw.name ?? raw.label);
  if (!name) return null;
  const filters = sanitizeReportFilters(raw.filters ?? raw.params);
  const id = typeof raw.id === "string" && raw.id ? raw.id : makePresetId();
  const createdAt = typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString();
  const updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : createdAt;
  return { id, name, filters, createdAt, updatedAt };
}

/**
 * Decode a whole stored payload. Non-arrays, invalid JSON and corrupt entries
 * all collapse to a clean preset list (possibly empty) — never an exception.
 *
 * @param {*} raw
 * @returns {object[]}
 */
export function decodeReportFilterPresetList(raw) {
  if (typeof raw === "string") {
    try {
      return decodeReportFilterPresetList(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const presets = [];
  const seenIds = new Set();
  const seenNames = new Set();
  for (const entry of raw) {
    const preset = decodeReportFilterPreset(entry);
    if (!preset) continue;
    const nameKey = preset.name.toLowerCase();
    if (seenIds.has(preset.id) || seenNames.has(nameKey)) continue;
    seenIds.add(preset.id);
    seenNames.add(nameKey);
    presets.push(preset);
  }
  return presets;
}

// ─── localStorage read / write ────────────────────────────────────────────────

/**
 * Load presets from storage. Returns [] when storage is missing, throws on
 * read, or holds unusable data.
 *
 * @param {Storage} [storage] - injectable for tests
 * @returns {object[]}
 */
export function loadReportFilterPresets(storage) {
  const target = resolveReportPresetStorage(storage);
  if (!target || typeof target.getItem !== "function") return [];
  try {
    return decodeReportFilterPresetList(target.getItem(REPORT_FILTER_PRESET_STORAGE_KEY));
  } catch {
    return [];
  }
}

/**
 * Persist presets. Returns false (and never throws) when the write fails —
 * e.g. quota exceeded or storage disabled — so callers can surface a soft
 * "presets unavailable" state instead of crashing.
 *
 * @param {object[]} presets
 * @param {Storage} [storage]
 * @returns {boolean}
 */
export function persistReportFilterPresets(presets, storage) {
  const target = resolveReportPresetStorage(storage);
  if (!target || typeof target.setItem !== "function") return false;
  try {
    target.setItem(
      REPORT_FILTER_PRESET_STORAGE_KEY,
      JSON.stringify(decodeReportFilterPresetList(presets))
    );
    return true;
  } catch {
    return false;
  }
}

/** Remember the id of the most recently applied preset (best effort). */
export function saveLastAppliedReportPresetId(id, storage) {
  const target = resolveReportPresetStorage(storage);
  if (!target || typeof target.setItem !== "function") return;
  try {
    if (id) target.setItem(REPORT_FILTER_PRESET_LAST_APPLIED_KEY, id);
    else target.removeItem(REPORT_FILTER_PRESET_LAST_APPLIED_KEY);
  } catch {
    /* best effort */
  }
}

/** Read the remembered "last applied" preset id, if any. */
export function loadLastAppliedReportPresetId(storage) {
  const target = resolveReportPresetStorage(storage);
  if (!target || typeof target.getItem !== "function") return null;
  try {
    return target.getItem(REPORT_FILTER_PRESET_LAST_APPLIED_KEY) || null;
  } catch {
    return null;
  }
}

// ─── List operations (pure) ──────────────────────────────────────────────────

/**
 * Find a preset by id first, then by (case-insensitive) name.
 * Returns null when nothing matches.
 */
export function findReportFilterPreset(presets, idOrName) {
  const list = Array.isArray(presets) ? presets : [];
  if (idOrName === null || idOrName === undefined || idOrName === "") return null;
  const key = String(idOrName);
  const byId = list.find((preset) => preset && preset.id === key);
  if (byId) return byId;
  const lowered = key.toLowerCase();
  return list.find(
    (preset) => preset && normalizeReportPresetName(preset.name).toLowerCase() === lowered
  ) || null;
}

/** True when the filter state is exactly the state stored in the preset. */
export function reportFiltersMatchPreset(filters, preset) {
  if (!preset || !preset.filters) return false;
  const a = sanitizeReportFilters(filters);
  const b = sanitizeReportFilters(preset.filters);
  return REPORT_FILTER_KEYS.every((key) => a[key] === b[key]);
}

/**
 * Create a preset, or — when a preset with the same name already exists —
 * overwrite that preset's filters in place (save acts as "save or update").
 *
 * Returns { presets, preset, limitReached } with `preset` null when the name
 * is unusable. When the list is full a new preset evicts the oldest entry.
 */
export function upsertReportFilterPreset(presets, { name, filters } = {}) {
  const list = decodeReportFilterPresetList(presets);
  const existing = findReportFilterPreset(list, normalizeReportPresetName(name));
  if (existing) {
    const updatedAt = new Date().toISOString();
    const updated = { ...existing, filters: sanitizeReportFilters(filters), updatedAt };
    return {
      presets: list.map((preset) => (preset.id === existing.id ? updated : preset)),
      preset: updated,
      limitReached: false,
    };
  }

  const created = createReportFilterPreset({ name, filters });
  if (!created) return { presets: list, preset: null, limitReached: false };

  const limit = Math.max(1, REPORT_FILTER_PRESET_LIMIT);
  const appended = [created, ...list];
  return {
    presets: appended.length > limit ? appended.slice(0, limit) : appended,
    preset: created,
    limitReached: appended.length > limit,
  };
}

/**
 * Overwrite the filters of the preset with the given id.
 * Returns { presets, preset } with `preset` null when the id is unknown.
 */
export function updateReportFilterPreset(presets, id, filters) {
  const list = decodeReportFilterPresetList(presets);
  const target = findReportFilterPreset(list, id);
  if (!target) return { presets: list, preset: null };
  const updated = {
    ...target,
    filters: sanitizeReportFilters(filters),
    updatedAt: new Date().toISOString(),
  };
  return {
    presets: list.map((preset) => (preset.id === target.id ? updated : preset)),
    preset: updated,
  };
}

/** Remove the preset with the given id (unknown ids are a no-op). */
export function deleteReportFilterPreset(presets, id) {
  const list = decodeReportFilterPresetList(presets);
  const target = findReportFilterPreset(list, id);
  if (!target) return list;
  return list.filter((preset) => preset.id !== target.id);
}
