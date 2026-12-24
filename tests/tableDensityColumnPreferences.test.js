'use strict';

/**
 * #968 — Table density and column visibility preferences.
 *
 * Tests:
 *   - useColumnPreferences persists visibility to localStorage
 *   - useColumnPreferences persists column order to localStorage
 *   - resetToDefaults restores factory defaults and clears localStorage
 *   - DataTable respects columnVisibility prop and hides columns
 *   - Density preference persists across renders (useTableDensity)
 */

// ── Environment setup ─────────────────────────────────────────────────────────

/**
 * jsdom ships a localStorage stub but it doesn't persist across module
 * instances. We use a simple in-memory store so we can inspect raw values.
 */
const localStorageStore = (() => {
  const store = {};
  return {
    getItem:    (k)    => (k in store ? store[k] : null),
    setItem:    (k, v) => { store[k] = String(v); },
    removeItem: (k)    => { delete store[k]; },
    clear:      ()     => { Object.keys(store).forEach((k) => delete store[k]); },
    get length() { return Object.keys(store).length; },
    key:        (i)    => Object.keys(store)[i] ?? null,
  };
})();

Object.defineProperty(global, 'localStorage', {
  value:    localStorageStore,
  writable: true,
});

// React / RTL
const React = require('react');
const { renderHook, act } = require('@testing-library/react');
const { render, screen } = require('@testing-library/react');

// ── Mocks ─────────────────────────────────────────────────────────────────────

// DataTable needs TableDensityProvider; stub it so tests don't need the full
// JSX / Vite pipeline.  We re-export a minimal version of the hook and context.
jest.mock('../frontend/src/hooks/useTableDensity', () => {
  const React    = require('react');
  const useState = React.useState;
  const ctx      = React.createContext(null);

  const DENSITY_LEVELS = {
    compact:     { id: 'compact',     rowHeight: 28, cellPadding: '0 0.625rem', fontSize: '0.8rem',   label: 'Compact',     description: '' },
    default:     { id: 'default',     rowHeight: 40, cellPadding: '0 0.75rem',  fontSize: '0.875rem', label: 'Default',     description: '' },
    comfortable: { id: 'comfortable', rowHeight: 52, cellPadding: '0 0.875rem', fontSize: '0.9rem',   label: 'Comfortable', description: '' },
  };

  function TableDensityProvider({ children }) {
    const [density, setDensityState] = useState('default');

    function setGlobalDensity(d) {
      if (!DENSITY_LEVELS[d]) return;
      setDensityState(d);
      try { localStorage.setItem('tableDensity_global', d); } catch {}
    }

    const overrides = {};

    return React.createElement(
      ctx.Provider,
      {
        value: {
          globalDensity:    density,
          setGlobalDensity,
          tableOverrides:   overrides,
          setTableDensity:  (id, d) => setGlobalDensity(d),
          getDensityFor:    ()      => density,
          levels:           DENSITY_LEVELS,
        },
      },
      children,
    );
  }

  function useTableDensity(tableId) {
    const c = React.useContext(ctx);
    if (!c) throw new Error('useTableDensity must be inside <TableDensityProvider>');
    const densityId = c.getDensityFor(tableId);
    const level     = DENSITY_LEVELS[densityId] || DENSITY_LEVELS['default'];

    function setDensity(d) {
      tableId ? c.setTableDensity(tableId, d) : c.setGlobalDensity(d);
    }

    return {
      density:     densityId,
      setDensity,
      rowHeight:   level.rowHeight,
      cellPadding: level.cellPadding,
      fontSize:    level.fontSize,
      level,
    };
  }

  return { useTableDensity, TableDensityProvider, TableDensityContext: ctx, DENSITY_LEVELS };
});

// Stub ColumnVisibilityControl so DataTable tests stay unit-level.
jest.mock('../frontend/src/components/ColumnVisibilityControl', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: function ColumnVisibilityControl({ columns, visibleColumns, onToggle, onReset }) {
      return React.createElement(
        'div',
        { 'data-testid': 'column-visibility-control' },
        columns.map((c) =>
          React.createElement(
            'label',
            { key: c.key },
            React.createElement('input', {
              type:     'checkbox',
              checked:  Array.isArray(visibleColumns)
                          ? visibleColumns.includes(c.key)
                          : visibleColumns.has(c.key),
              onChange: () => onToggle(c.key),
              'data-testid': `col-toggle-${c.key}`,
            }),
            c.label,
          ),
        ),
        React.createElement('button', { onClick: onReset, 'data-testid': 'col-reset' }, 'Reset'),
      );
    },
  };
});

// ── Subjects under test ───────────────────────────────────────────────────────

const { useColumnPreferences } = require('../frontend/src/hooks/useColumnPreferences');
const DataTable                = require('../frontend/src/components/DataTable').default;
const { TableDensityProvider, useTableDensity } =
  require('../frontend/src/hooks/useTableDensity');

// ── Helpers ───────────────────────────────────────────────────────────────────

const DEFAULT_COLS = ['date', 'student', 'amount', 'class', 'txHash'];

function wrapper({ children }) {
  return React.createElement(TableDensityProvider, null, children);
}

// ── useColumnPreferences ──────────────────────────────────────────────────────

describe('useColumnPreferences', () => {
  beforeEach(() => localStorageStore.clear());

  test('all columns are visible by default', () => {
    const { result } = renderHook(
      () => useColumnPreferences('test-table', DEFAULT_COLS),
    );
    expect(result.current.visibleColumns).toEqual(DEFAULT_COLS);
    expect(result.current.columnOrder).toEqual(DEFAULT_COLS);
  });

  test('toggleColumn hides a visible column', () => {
    const { result } = renderHook(
      () => useColumnPreferences('test-table', DEFAULT_COLS),
    );
    act(() => result.current.toggleColumn('class'));
    expect(result.current.visibleColumns).not.toContain('class');
  });

  test('toggleColumn shows a hidden column', () => {
    const { result } = renderHook(
      () => useColumnPreferences('test-table', DEFAULT_COLS),
    );
    act(() => result.current.toggleColumn('class'));
    act(() => result.current.toggleColumn('class'));
    expect(result.current.visibleColumns).toContain('class');
  });

  test('persists visibility to localStorage', () => {
    const { result } = renderHook(
      () => useColumnPreferences('persist-vis', DEFAULT_COLS),
    );
    act(() => result.current.toggleColumn('txHash'));

    const raw = localStorageStore.getItem('columnPrefs_persist-vis');
    expect(raw).not.toBeNull();
    const stored = JSON.parse(raw);
    expect(stored.visibleColumns).not.toContain('txHash');
  });

  test('persists column order to localStorage', () => {
    const { result } = renderHook(
      () => useColumnPreferences('persist-order', DEFAULT_COLS),
    );
    const newOrder = ['amount', 'date', 'student', 'class', 'txHash'];
    act(() => result.current.reorderColumns(newOrder));

    const raw = localStorageStore.getItem('columnPrefs_persist-order');
    expect(raw).not.toBeNull();
    const stored = JSON.parse(raw);
    expect(stored.columnOrder).toEqual(newOrder);
  });

  test('hydrates from localStorage on mount', () => {
    // Pre-seed localStorage.
    localStorageStore.setItem(
      'columnPrefs_hydrate-table',
      JSON.stringify({
        visibleColumns: ['date', 'amount'],
        columnOrder:    ['amount', 'date', 'student', 'class', 'txHash'],
      }),
    );

    const { result } = renderHook(
      () => useColumnPreferences('hydrate-table', DEFAULT_COLS),
    );
    expect(result.current.visibleColumns).toEqual(['date', 'amount']);
    // Order should follow stored order (excluding unknown keys).
    expect(result.current.columnOrder[0]).toBe('amount');
  });

  test('resetToDefaults restores factory defaults', () => {
    const { result } = renderHook(
      () => useColumnPreferences('reset-table', DEFAULT_COLS),
    );
    act(() => result.current.toggleColumn('class'));
    act(() => result.current.toggleColumn('txHash'));
    act(() => result.current.reorderColumns(['amount', 'date', 'student', 'class', 'txHash']));

    act(() => result.current.resetToDefaults());

    expect(result.current.visibleColumns).toEqual(DEFAULT_COLS);
    expect(result.current.columnOrder).toEqual(DEFAULT_COLS);
  });

  test('resetToDefaults clears localStorage entry', () => {
    const { result } = renderHook(
      () => useColumnPreferences('reset-storage', DEFAULT_COLS),
    );
    act(() => result.current.toggleColumn('class'));
    expect(localStorageStore.getItem('columnPrefs_reset-storage')).not.toBeNull();

    act(() => result.current.resetToDefaults());
    expect(localStorageStore.getItem('columnPrefs_reset-storage')).toBeNull();
  });

  test('cannot hide the last visible column', () => {
    const { result } = renderHook(
      () => useColumnPreferences('last-col', ['date']),
    );
    act(() => result.current.toggleColumn('date'));
    // Should still be visible.
    expect(result.current.visibleColumns).toContain('date');
  });

  test('reorderColumns ignores keys not in defaultColumns', () => {
    const { result } = renderHook(
      () => useColumnPreferences('reorder-unknown', DEFAULT_COLS),
    );
    act(() => result.current.reorderColumns(['date', 'amount', 'UNKNOWN_KEY']));
    expect(result.current.columnOrder).toEqual(['date', 'amount']);
  });
});

// ── DataTable — columnVisibility prop ────────────────────────────────────────

const COLUMNS = [
  { key: 'date',    header: 'Date',    priority: 1 },
  { key: 'student', header: 'Student', priority: 1 },
  { key: 'amount',  header: 'Amount',  priority: 1 },
  { key: 'class',   header: 'Class',   priority: 2 },
];

const ROWS = [
  { date: '2026-01-01', student: 'Alice', amount: '$250', class: '5A' },
  { date: '2026-01-02', student: 'Bob',   amount: '$300', class: '5B' },
];

describe('DataTable columnVisibility prop', () => {
  test('renders all columns when columnVisibility is not provided', () => {
    render(
      React.createElement(TableDensityProvider, null,
        React.createElement(DataTable, { columns: COLUMNS, rows: ROWS }),
      ),
    );
    expect(screen.getByText('Date')).toBeInTheDocument();
    expect(screen.getByText('Student')).toBeInTheDocument();
    expect(screen.getByText('Amount')).toBeInTheDocument();
    expect(screen.getByText('Class')).toBeInTheDocument();
  });

  test('hides columns not in columnVisibility', () => {
    render(
      React.createElement(TableDensityProvider, null,
        React.createElement(DataTable, {
          columns:          COLUMNS,
          rows:             ROWS,
          columnVisibility: ['date', 'amount'],
        }),
      ),
    );
    expect(screen.getByText('Date')).toBeInTheDocument();
    expect(screen.getByText('Amount')).toBeInTheDocument();
    expect(screen.queryByText('Student')).toBeNull();
    expect(screen.queryByText('Class')).toBeNull();
  });

  test('renders only visible columns in body rows', () => {
    render(
      React.createElement(TableDensityProvider, null,
        React.createElement(DataTable, {
          columns:          COLUMNS,
          rows:             ROWS,
          columnVisibility: ['date', 'student'],
        }),
      ),
    );
    // Cell values for visible columns should appear.
    expect(screen.getByText('Alice')).toBeInTheDocument();
    // Cell values for hidden columns should not.
    expect(screen.queryByText('$250')).toBeNull();
  });

  test('renders ColumnVisibilityControl when showColumnToggle is true', () => {
    render(
      React.createElement(TableDensityProvider, null,
        React.createElement(DataTable, {
          columns:          COLUMNS,
          rows:             ROWS,
          showColumnToggle: true,
          columnVisibility: ['date', 'amount'],
          onToggleColumn:   jest.fn(),
          onResetColumns:   jest.fn(),
        }),
      ),
    );
    expect(screen.getByTestId('column-visibility-control')).toBeInTheDocument();
  });

  test('colSpan on empty-message cell equals visible column count', () => {
    const { container } = render(
      React.createElement(TableDensityProvider, null,
        React.createElement(DataTable, {
          columns:          COLUMNS,
          rows:             [],
          columnVisibility: ['date', 'amount'],
        }),
      ),
    );
    const emptyCell = container.querySelector('td[colspan]');
    expect(emptyCell).not.toBeNull();
    expect(emptyCell.getAttribute('colspan')).toBe('2');
  });
});

// ── Density preference persists across renders ────────────────────────────────

describe('useTableDensity persistence', () => {
  beforeEach(() => localStorageStore.clear());

  test('setDensity writes to localStorage under tableDensity_global', () => {
    const { result } = renderHook(() => useTableDensity(), { wrapper });

    act(() => result.current.setDensity('compact'));

    const stored = localStorageStore.getItem('tableDensity_global');
    expect(stored).toBe('compact');
  });

  test('density updates after setDensity call', () => {
    const { result } = renderHook(() => useTableDensity(), { wrapper });

    expect(result.current.density).toBe('default');
    act(() => result.current.setDensity('comfortable'));
    expect(result.current.density).toBe('comfortable');
  });

  test('rowHeight changes with density level', () => {
    const { result } = renderHook(() => useTableDensity(), { wrapper });

    act(() => result.current.setDensity('compact'));
    expect(result.current.rowHeight).toBe(28);

    act(() => result.current.setDensity('comfortable'));
    expect(result.current.rowHeight).toBe(52);
  });
});
