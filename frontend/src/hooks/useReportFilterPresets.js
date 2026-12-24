/**
 * useReportFilterPresets — Issue #1034
 *
 * Owns the saved report filter preset lifecycle for the Reports page:
 *
 *   - hydration  — presets are read from localStorage on mount, so they survive
 *                  navigation away and full page reloads
 *   - save       — persist the current filters under a (unique) name
 *   - apply      — push a stored preset's filters back into the page's filter
 *                  state through the caller-supplied onApply callback
 *   - update     — overwrite the selected preset with the current filters
 *   - delete     — remove the selected preset
 *   - feedback   — a small status object the page renders in an aria-live
 *                  region, so applied/updated/deleted/unavailable states are
 *                  communicated to screen-reader users too
 *
 * All persistence goes through the pure helpers in
 * `../utils/reportFilterPresets`, which never throw; a blocked or corrupted
 * store degrades to an empty preset list plus an "unavailable" status.
 *
 * Usage:
 *   const presets = useReportFilterPresets({
 *     filters,                       // current page filter state
 *     onApply: (filters) => setAllFilters(filters),
 *   });
 *   presets.savePreset(name, filters);
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EMPTY_REPORT_FILTERS,
  deleteReportFilterPreset as deletePresetFromList,
  findReportFilterPreset,
  loadLastAppliedReportPresetId,
  loadReportFilterPresets,
  persistReportFilterPresets,
  reportFiltersMatchPreset,
  reportPresetStorageAvailable,
  saveLastAppliedReportPresetId,
  upsertReportFilterPreset,
  updateReportFilterPreset as updatePresetInList,
} from "../utils/reportFilterPresets";

/** Status kinds the page maps to translated messages. */
export const REPORT_PRESET_STATUS = {
  SAVED: "saved",
  UPDATED: "updated",
  DELETED: "deleted",
  APPLIED: "applied",
  NAME_REQUIRED: "nameRequired",
  SELECT_REQUIRED: "selectRequired",
  UNAVAILABLE: "unavailable",
  STORAGE_UNAVAILABLE: "storageUnavailable",
  STORAGE_WRITE_FAILED: "storageWriteFailed",
};

const NO_STATUS = { type: null, presetName: "" };

export function useReportFilterPresets({ filters = EMPTY_REPORT_FILTERS, onApply } = {}) {
  const [presets, setPresets] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [appliedId, setAppliedId] = useState("");
  const [status, setStatus] = useState(NO_STATUS);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const onApplyRef = useRef(onApply);
  const hydratedRef = useRef(false);

  // Mirrors of state for stable callbacks (avoid stale closures without
  // re-creating the handlers on every keystroke in the filter form).
  const presetsRef = useRef(presets);
  const selectedIdRef = useRef(selectedId);
  const appliedIdRef = useRef(appliedId);

  useEffect(() => {
    onApplyRef.current = onApply;
  }, [onApply]);

  // Hydrate once on mount. localStorage may be unavailable (SSR, blocked
  // storage) or corrupted; both cases resolve to an empty, still-usable page.
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    const available = reportPresetStorageAvailable();
    setStorageAvailable(available);

    const stored = loadReportFilterPresets();
    setPresets(stored);

    const lastAppliedId = loadLastAppliedReportPresetId();
    const lastApplied = lastAppliedId ? findReportFilterPreset(stored, lastAppliedId) : null;
    if (lastApplied) {
      // Selection is restored so the user sees which preset they were on;
      // the filters themselves are only restored on an explicit apply.
      setSelectedId(lastApplied.id);
      setAppliedId(lastApplied.id);
    } else if (lastAppliedId) {
      // The remembered preset no longer exists (cleared storage, deleted on
      // another tab). Drop the stale pointer rather than failing silently.
      saveLastAppliedReportPresetId(null);
      setStatus({ type: REPORT_PRESET_STATUS.UNAVAILABLE, presetName: "" });
    }
  }, []);

  const persist = useCallback((nextPresets) => {
    setPresets(nextPresets);
    const persisted = persistReportFilterPresets(nextPresets);
    if (!persisted) {
      setStorageAvailable(false);
      setStatus({ type: REPORT_PRESET_STATUS.STORAGE_WRITE_FAILED, presetName: "" });
    }
    return persisted;
  }, []);

  /** Save (or, for a matching name, overwrite) the current filters. */
  const savePreset = useCallback((name, filtersToSave) => {
    const { presets: nextPresets, preset } = upsertReportFilterPreset(presetsRef.current, {
      name,
      filters: filtersToSave,
    });
    if (!preset) {
      setStatus({ type: REPORT_PRESET_STATUS.NAME_REQUIRED, presetName: "" });
      return null;
    }
    persist(nextPresets);
    setSelectedId(preset.id);
    setAppliedId(preset.id);
    saveLastAppliedReportPresetId(preset.id);
    setStatus({ type: REPORT_PRESET_STATUS.SAVED, presetName: preset.name });
    return preset;
  }, [persist]);

  /** Restore a stored preset's filters into the page filter state. */
  const applyPreset = useCallback((idOrPreset) => {
    const preset = typeof idOrPreset === "object" && idOrPreset !== null
      ? idOrPreset
      : findReportFilterPreset(presetsRef.current, idOrPreset);
    if (!preset) {
      setSelectedId("");
      setStatus({ type: REPORT_PRESET_STATUS.UNAVAILABLE, presetName: "" });
      return null;
    }
    setSelectedId(preset.id);
    setAppliedId(preset.id);
    saveLastAppliedReportPresetId(preset.id);
    if (typeof onApplyRef.current === "function") {
      onApplyRef.current({ ...EMPTY_REPORT_FILTERS, ...preset.filters });
    }
    setStatus({ type: REPORT_PRESET_STATUS.APPLIED, presetName: preset.name });
    return preset;
  }, []);

  /** Overwrite the selected preset with the current filters. */
  const updateSelectedPreset = useCallback((filtersToUpdate) => {
    const selected = findReportFilterPreset(presetsRef.current, selectedIdRef.current);
    if (!selected) {
      setStatus({ type: REPORT_PRESET_STATUS.SELECT_REQUIRED, presetName: "" });
      return null;
    }
    const { presets: nextPresets, preset } = updatePresetInList(
      presetsRef.current,
      selected.id,
      filtersToUpdate
    );
    persist(nextPresets);
    setStatus({ type: REPORT_PRESET_STATUS.UPDATED, presetName: preset.name });
    return preset;
  }, [persist]);

  /** Delete the selected preset. */
  const deleteSelectedPreset = useCallback(() => {
    const selected = findReportFilterPreset(presetsRef.current, selectedIdRef.current);
    if (!selected) {
      setStatus({ type: REPORT_PRESET_STATUS.SELECT_REQUIRED, presetName: "" });
      return null;
    }
    const nextPresets = deletePresetFromList(presetsRef.current, selected.id);
    persist(nextPresets);
    setSelectedId("");
    if (appliedIdRef.current === selected.id) {
      setAppliedId("");
      saveLastAppliedReportPresetId(null);
    }
    setStatus({ type: REPORT_PRESET_STATUS.DELETED, presetName: selected.name });
    return selected;
  }, [persist]);

  const clearStatus = useCallback(() => setStatus(NO_STATUS), []);

  /** Drop the "applied preset" marker (used by the page's Clear All button). */
  const clearAppliedPreset = useCallback(() => {
    setAppliedId("");
    saveLastAppliedReportPresetId(null);
  }, []);

  useEffect(() => { presetsRef.current = presets; }, [presets]);
  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);
  useEffect(() => { appliedIdRef.current = appliedId; }, [appliedId]);

  const selectedPreset = useMemo(
    () => findReportFilterPreset(presets, selectedId),
    [presets, selectedId]
  );
  const appliedPreset = useMemo(
    () => findReportFilterPreset(presets, appliedId),
    [presets, appliedId]
  );
  const appliedPresetModified = Boolean(
    appliedPreset && !reportFiltersMatchPreset(filters, appliedPreset)
  );

  return {
    /** Persisted presets, most recently saved first. */
    presets,
    /** Whether presets can be persisted in this browser at all. */
    storageAvailable,
    /** Currently selected preset record (or null). */
    selectedPreset,
    /** Currently selected preset id — the <select>'s value. */
    selectedId,
    /** Change the selection without applying it. */
    setSelectedId,
    /** Preset whose filters currently drive the page (or null). */
    appliedPreset,
    /** True when the filters drifted from the applied preset. */
    appliedPresetModified,
    /** Latest feedback for the aria-live status region. */
    status,
    /** Clear the feedback message. */
    clearStatus,
    savePreset,
    applyPreset,
    updateSelectedPreset,
    deleteSelectedPreset,
    clearAppliedPreset,
  };
}

export default useReportFilterPresets;
