/**
 * useColumnPreferences — Issue #968
 *
 * Persists per-table column visibility and order to localStorage.
 * Each table is scoped by a unique `tableId` so preferences don't
 * bleed across different tables.
 *
 * localStorage key: `columnPrefs_<tableId>`
 * Stored shape: { visibleColumns: string[], columnOrder: string[] }
 *
 * Usage:
 *   const { visibleColumns, columnOrder, toggleColumn, reorderColumns, resetToDefaults } =
 *     useColumnPreferences("payments-table", ["date", "student", "amount", "class"]);
 */
import { useCallback, useEffect, useState } from "react";

const STORAGE_PREFIX = "columnPrefs_";

/**
 * Read and parse stored preferences. Returns null if nothing is stored or the
 * value cannot be parsed (e.g. corrupted JSON).
 *
 * @param {string} key - Full localStorage key
 * @returns {{ visibleColumns: string[], columnOrder: string[] } | null}
 */
function readStoredPrefs(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed.visibleColumns) &&
      Array.isArray(parsed.columnOrder)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Write preferences to localStorage. Silently ignores write errors (e.g.
 * storage quota exceeded or SSR environment).
 *
 * @param {string} key
 * @param {{ visibleColumns: string[], columnOrder: string[] }} prefs
 */
function writeStoredPrefs(key, prefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    // Storage unavailable — degrade gracefully.
  }
}

/**
 * useColumnPreferences
 *
 * @param {string}   tableId        - Unique identifier for this table instance.
 * @param {string[]} defaultColumns - Column keys in their default display order.
 *                                    All columns are visible by default.
 * @returns {{
 *   visibleColumns: string[],
 *   columnOrder:    string[],
 *   toggleColumn:   (key: string) => void,
 *   reorderColumns: (newOrder: string[]) => void,
 *   resetToDefaults: () => void,
 * }}
 */
export function useColumnPreferences(tableId, defaultColumns) {
  const storageKey = `${STORAGE_PREFIX}${tableId}`;

  // Derive initial state synchronously from localStorage so the first render
  // already reflects stored preferences (avoids a flash of default columns).
  // The function passed to useState only runs once.
  const [state, setState] = useState(() => {
    const stored = readStoredPrefs(storageKey);
    if (stored) {
      // Merge: any column in defaultColumns but missing from stored order is
      // appended to the end so newly added columns are still shown.
      const knownKeys = new Set(stored.columnOrder);
      const merged = [
        ...stored.columnOrder.filter((k) => defaultColumns.includes(k)),
        ...defaultColumns.filter((k) => !knownKeys.has(k)),
      ];
      const visibleSet = new Set(stored.visibleColumns);
      return {
        visibleColumns: merged.filter((k) => visibleSet.has(k)),
        columnOrder: merged,
      };
    }
    return {
      visibleColumns: [...defaultColumns],
      columnOrder:    [...defaultColumns],
    };
  });

  // Persist whenever state changes (skip the initial mount write since the
  // state was already read from storage or intentionally set to defaults).
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (!mounted) {
      setMounted(true);
      return;
    }
    writeStoredPrefs(storageKey, state);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Show or hide a single column.
   * A column cannot be hidden if it is the only visible one.
   */
  const toggleColumn = useCallback((key) => {
    setState((prev) => {
      const isVisible = prev.visibleColumns.includes(key);
      if (isVisible && prev.visibleColumns.length === 1) {
        // Don't allow hiding the last visible column.
        return prev;
      }
      const visibleColumns = isVisible
        ? prev.visibleColumns.filter((k) => k !== key)
        : [...prev.visibleColumns, key];
      return { ...prev, visibleColumns };
    });
  }, []);

  /**
   * Save a new column order. Only keys that exist in defaultColumns are
   * retained; unknown keys are silently dropped.
   */
  const reorderColumns = useCallback(
    (newOrder) => {
      const valid = newOrder.filter((k) => defaultColumns.includes(k));
      setState((prev) => ({ ...prev, columnOrder: valid }));
    },
    [defaultColumns],
  );

  /**
   * Restore factory defaults: all columns visible in original order.
   * Also removes the localStorage entry for this table.
   */
  const resetToDefaults = useCallback(() => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // SSR / storage unavailable — ignore.
    }
    setState({
      visibleColumns: [...defaultColumns],
      columnOrder:    [...defaultColumns],
    });
  }, [defaultColumns, storageKey]);

  return {
    visibleColumns: state.visibleColumns,
    columnOrder:    state.columnOrder,
    toggleColumn,
    reorderColumns,
    resetToDefaults,
  };
}
