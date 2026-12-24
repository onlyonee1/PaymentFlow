/**
 * StudentFeeHistory — virtualized archived fee-entry list (issue #879).
 *
 * Renders fee history rows through react-window's FixedSizeList so only
 * visible rows enter the DOM, keeping interaction fast for students with
 * hundreds of archived entries.
 *
 * Accessibility:
 *  - The virtual list uses role="grid" with row/gridcell roles so screen
 *    readers announce cell content in context.
 *  - Arrow-key navigation moves focus through rows; Home/End jump to the
 *    first/last row.
 *  - Live region announces page and filter changes.
 *  - Filters have explicit <label> associations.
 *
 * Scroll anchoring:
 *  - Changing filters resets the scroll position to the top via
 *    listRef.current.scrollToItem(0).
 *  - Page navigation also resets scroll.
 */

import { useState, useEffect, useRef, useCallback } from "react";
import { FixedSizeList } from "react-window";
import { getStudentFeeHistory } from "../services/api";

// Row height must be stable for FixedSizeList.
const ROW_HEIGHT = 52;
const LIST_HEIGHT = ROW_HEIGHT * 8; // show 8 rows before scrolling
const DEFAULT_LIMIT = 50;

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(value) {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(value));
  } catch {
    return String(value);
  }
}

function formatAmount(value) {
  if (value == null) return "—";
  return Number(value).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 7,
  });
}

// ── Filter bar ────────────────────────────────────────────────────────────────

function FilterBar({ filter, onChange, onReset, disabled }) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "0.75rem",
        alignItems: "flex-end",
        padding: "0.75rem 1rem",
        borderBottom: "1px solid var(--border)",
        background: "var(--bg-subtle)",
      }}
      role="search"
      aria-label="Filter fee history"
    >
      {/* Category filter */}
      <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
        <label
          htmlFor="sfh-filter-category"
          style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600 }}
        >
          Category
        </label>
        <input
          id="sfh-filter-category"
          type="text"
          value={filter.category}
          onChange={(e) => onChange({ ...filter, category: e.target.value })}
          disabled={disabled}
          placeholder="e.g. Tuition"
          aria-label="Filter by category"
          style={{
            fontSize: "0.875rem",
            padding: "0.3rem 0.6rem",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm, 6px)",
            background: "var(--card-bg)",
            color: "var(--text)",
            width: "140px",
          }}
        />
      </div>

      {/* Paid status filter */}
      <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
        <label
          htmlFor="sfh-filter-paid"
          style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600 }}
        >
          Status
        </label>
        <select
          id="sfh-filter-paid"
          value={filter.paid}
          onChange={(e) => onChange({ ...filter, paid: e.target.value })}
          disabled={disabled}
          aria-label="Filter by payment status"
          style={{
            fontSize: "0.875rem",
            padding: "0.3rem 0.6rem",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm, 6px)",
            background: "var(--card-bg)",
            color: "var(--text)",
            width: "120px",
          }}
        >
          <option value="">All</option>
          <option value="paid">Paid</option>
          <option value="unpaid">Unpaid</option>
        </select>
      </div>

      {/* Reset */}
      {(filter.category || filter.paid) && (
        <button
          onClick={onReset}
          disabled={disabled}
          aria-label="Clear all filters"
          style={{
            fontSize: "0.8rem",
            padding: "0.3rem 0.75rem",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm, 6px)",
            background: "transparent",
            color: "var(--text-muted)",
            cursor: "pointer",
            alignSelf: "flex-end",
          }}
        >
          Clear filters
        </button>
      )}
    </div>
  );
}

// ── Virtual row ───────────────────────────────────────────────────────────────

function FeeRow({ index, style, data }) {
  const { rows, focusedIndex, onRowFocus, onRowKeyDown } = data;
  const entry = rows[index];

  if (!entry) return null;

  const isFocused = index === focusedIndex;

  return (
    <div
      role="row"
      aria-rowindex={index + 2} // +2 because row 1 is the header
      style={{
        ...style,
        display: "flex",
        alignItems: "center",
        borderBottom: "1px solid var(--border)",
        background: isFocused
          ? "var(--accent-subtle, rgba(5,150,105,0.08))"
          : index % 2 === 0
          ? "var(--card-bg)"
          : "var(--bg-subtle)",
        outline: isFocused ? "2px solid var(--accent)" : "none",
        outlineOffset: "-2px",
        cursor: "default",
      }}
      tabIndex={isFocused ? 0 : -1}
      onFocus={() => onRowFocus(index)}
      onKeyDown={(e) => onRowKeyDown(e, index)}
      aria-selected={isFocused}
    >
      <div
        role="gridcell"
        style={{ flex: "1 1 120px", padding: "0 0.75rem", fontSize: "0.875rem", color: "var(--text-muted)" }}
        aria-label={`Category: ${entry.category}`}
      >
        {entry.category}
      </div>
      <div
        role="gridcell"
        style={{ flex: "1 1 100px", padding: "0 0.75rem", fontSize: "0.875rem", fontVariantNumeric: "tabular-nums" }}
        aria-label={`Amount: ${formatAmount(entry.amount)} XLM`}
      >
        {formatAmount(entry.amount)}{" "}
        <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600 }}>XLM</span>
      </div>
      <div
        role="gridcell"
        style={{ flex: "0 0 80px", padding: "0 0.75rem", fontSize: "0.8125rem" }}
        aria-label={`Status: ${entry.paid ? "Paid" : "Unpaid"}`}
      >
        <span
          style={{
            display: "inline-block",
            padding: "0.1rem 0.5rem",
            borderRadius: "9999px",
            fontSize: "0.75rem",
            fontWeight: 600,
            background: entry.paid ? "var(--success-bg)" : "var(--warning-bg)",
            color: entry.paid ? "var(--success-text)" : "var(--warning-text)",
          }}
        >
          {entry.paid ? "Paid" : "Unpaid"}
        </span>
      </div>
      <div
        role="gridcell"
        style={{ flex: "1 1 110px", padding: "0 0.75rem", fontSize: "0.8125rem", color: "var(--text-muted)" }}
        aria-label={`Archived: ${formatDate(entry.archivedAt)}`}
      >
        {formatDate(entry.archivedAt)}
      </div>
      <div
        role="gridcell"
        style={{ flex: "1 1 100px", padding: "0 0.75rem", fontSize: "0.8125rem", fontVariantNumeric: "tabular-nums", color: "var(--text-muted)" }}
        aria-label={`Remaining balance: ${formatAmount(entry.remainingBalance)}`}
      >
        {formatAmount(entry.remainingBalance)}
      </div>
    </div>
  );
}

// ── Pagination bar ────────────────────────────────────────────────────────────

function PaginationBar({ pagination, onPage, disabled }) {
  if (!pagination || pagination.totalPages <= 1) return null;

  return (
    <div
      style={{
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        gap: "0.75rem",
        padding: "0.75rem 1rem",
        borderTop: "1px solid var(--border)",
        fontSize: "0.875rem",
      }}
      role="navigation"
      aria-label="Fee history pagination"
    >
      <button
        onClick={() => onPage(pagination.page - 1)}
        disabled={!pagination.hasPrev || disabled}
        aria-label="Previous page"
        style={{
          padding: "0.3rem 0.75rem",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-sm, 6px)",
          background: "transparent",
          color: "var(--text)",
          cursor: pagination.hasPrev ? "pointer" : "not-allowed",
          opacity: pagination.hasPrev ? 1 : 0.4,
        }}
      >
        ‹ Prev
      </button>
      <span
        aria-live="polite"
        aria-atomic="true"
        style={{ color: "var(--text-muted)" }}
      >
        Page {pagination.page} of {pagination.totalPages}
      </span>
      <button
        onClick={() => onPage(pagination.page + 1)}
        disabled={!pagination.hasNext || disabled}
        aria-label="Next page"
        style={{
          padding: "0.3rem 0.75rem",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-sm, 6px)",
          background: "transparent",
          color: "var(--text)",
          cursor: pagination.hasNext ? "pointer" : "not-allowed",
          opacity: pagination.hasNext ? 1 : 0.4,
        }}
      >
        Next ›
      </button>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function StudentFeeHistory({ studentId }) {
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: DEFAULT_LIMIT,
    total: 0,
    totalPages: 0,
    hasNext: false,
    hasPrev: false,
  });
  const [filter, setFilter] = useState({ category: "", paid: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [focusedIndex, setFocusedIndex] = useState(0);

  const listRef = useRef(null);
  // Announce page/filter changes to screen readers without moving focus.
  const liveRef = useRef(null);

  // ── Data fetching ───────────────────────────────────────────────────────────

  const fetchPage = useCallback(
    async (page, currentFilter) => {
      if (!studentId) return;
      setLoading(true);
      setError(null);
      try {
        const params = { page, limit: DEFAULT_LIMIT };
        if (currentFilter.category) params.category = currentFilter.category;
        if (currentFilter.paid) params.paid = currentFilter.paid;

        const { data } = await getStudentFeeHistory(studentId, params);
        setRows(data.history || []);
        setPagination(data.pagination || {});

        // Scroll virtual list back to top on each page/filter change.
        listRef.current?.scrollToItem(0, "start");
        setFocusedIndex(0);

        // Announce to screen readers.
        if (liveRef.current) {
          const p = data.pagination || {};
          liveRef.current.textContent = `Page ${p.page} of ${p.totalPages}, ${p.total} entries total.`;
        }
      } catch (err) {
        setError(
          err?.response?.data?.error ||
            "Could not load fee history. Please try again."
        );
      } finally {
        setLoading(false);
      }
    },
    [studentId]
  );

  // Initial load and reload when studentId changes.
  useEffect(() => {
    setFilter({ category: "", paid: "" });
    fetchPage(1, { category: "", paid: "" });
  }, [studentId, fetchPage]);

  // ── Filter handlers ─────────────────────────────────────────────────────────

  // Debounce category text so we don't fire on every keystroke.
  const filterDebounceRef = useRef(null);

  function handleFilterChange(newFilter) {
    setFilter(newFilter);
    clearTimeout(filterDebounceRef.current);
    filterDebounceRef.current = setTimeout(() => {
      fetchPage(1, newFilter);
    }, 300);
  }

  function handleFilterReset() {
    const cleared = { category: "", paid: "" };
    setFilter(cleared);
    clearTimeout(filterDebounceRef.current);
    fetchPage(1, cleared);
  }

  // ── Pagination handler ──────────────────────────────────────────────────────

  function handlePage(newPage) {
    fetchPage(newPage, filter);
  }

  // ── Keyboard navigation inside the virtual list ─────────────────────────────

  function handleRowFocus(index) {
    setFocusedIndex(index);
  }

  function handleRowKeyDown(e, index) {
    const lastIndex = rows.length - 1;
    let next = index;

    if (e.key === "ArrowDown") {
      next = Math.min(index + 1, lastIndex);
    } else if (e.key === "ArrowUp") {
      next = Math.max(index - 1, 0);
    } else if (e.key === "Home") {
      next = 0;
    } else if (e.key === "End") {
      next = lastIndex;
    } else {
      return;
    }

    e.preventDefault();
    setFocusedIndex(next);
    listRef.current?.scrollToItem(next, "smart");

    // Move DOM focus to the newly focused row. The row is rendered by
    // react-window so we query it after the scroll settles.
    requestAnimationFrame(() => {
      const grid = listRef.current?._outerRef;
      if (!grid) return;
      const rowEl = grid.querySelector(`[aria-rowindex="${next + 2}"]`);
      rowEl?.focus();
    });
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  const itemData = { rows, focusedIndex, onRowFocus: handleRowFocus, onRowKeyDown: handleRowKeyDown };

  return (
    <section aria-label="Archived fee history" aria-busy={loading}>
      {/* Screen-reader live region — not visible. */}
      <span
        ref={liveRef}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clip: "rect(0 0 0 0)",
          whiteSpace: "nowrap",
        }}
      />

      <FilterBar
        filter={filter}
        onChange={handleFilterChange}
        onReset={handleFilterReset}
        disabled={loading}
      />

      {/* Error state */}
      {error && (
        <div
          role="alert"
          style={{
            padding: "0.75rem 1rem",
            background: "var(--danger-bg)",
            color: "var(--danger-text)",
            borderBottom: "1px solid var(--danger-border)",
            fontSize: "0.875rem",
          }}
        >
          {error}
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <div
          aria-live="polite"
          style={{
            padding: "1.5rem 1rem",
            textAlign: "center",
            color: "var(--text-muted)",
            fontSize: "0.875rem",
          }}
        >
          Loading fee history…
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && rows.length === 0 && (
        <div
          style={{
            padding: "1.5rem 1rem",
            textAlign: "center",
            color: "var(--text-muted)",
            fontSize: "0.875rem",
          }}
        >
          No archived fee entries found.
        </div>
      )}

      {/* Virtualized grid */}
      {!loading && rows.length > 0 && (
        <div
          role="grid"
          aria-label="Fee history entries"
          aria-rowcount={pagination.total}
          aria-colcount={5}
          style={{ position: "relative" }}
        >
          {/* Column header row */}
          <div
            role="row"
            aria-rowindex={1}
            style={{
              display: "flex",
              alignItems: "center",
              height: ROW_HEIGHT,
              borderBottom: "2px solid var(--border)",
              background: "var(--bg-subtle)",
              fontWeight: 600,
              fontSize: "0.8125rem",
              color: "var(--text-muted)",
              letterSpacing: "0.03em",
              textTransform: "uppercase",
            }}
          >
            <div role="columnheader" aria-sort="none" style={{ flex: "1 1 120px", padding: "0 0.75rem" }}>Category</div>
            <div role="columnheader" aria-sort="none" style={{ flex: "1 1 100px", padding: "0 0.75rem" }}>Amount</div>
            <div role="columnheader" aria-sort="none" style={{ flex: "0 0 80px", padding: "0 0.75rem" }}>Status</div>
            <div role="columnheader" aria-sort="descending" style={{ flex: "1 1 110px", padding: "0 0.75rem" }}>Archived</div>
            <div role="columnheader" aria-sort="none" style={{ flex: "1 1 100px", padding: "0 0.75rem" }}>Remaining</div>
          </div>

          <FixedSizeList
            ref={listRef}
            height={Math.min(LIST_HEIGHT, rows.length * ROW_HEIGHT)}
            itemCount={rows.length}
            itemSize={ROW_HEIGHT}
            width="100%"
            itemData={itemData}
            overscanCount={3}
            style={{ outline: "none" }}
          >
            {FeeRow}
          </FixedSizeList>
        </div>
      )}

      {/* Summary line */}
      {!loading && pagination.total > 0 && (
        <div
          style={{
            padding: "0.4rem 1rem",
            fontSize: "0.8rem",
            color: "var(--text-muted)",
            borderTop: rows.length > 0 ? "none" : "1px solid var(--border)",
          }}
          aria-live="polite"
        >
          {pagination.total} archived {pagination.total === 1 ? "entry" : "entries"}
          {pagination.totalPages > 1 && ` · page ${pagination.page} of ${pagination.totalPages}`}
        </div>
      )}

      <PaginationBar
        pagination={pagination}
        onPage={handlePage}
        disabled={loading}
      />
    </section>
  );
}
