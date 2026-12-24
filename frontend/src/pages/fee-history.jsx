import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/router";
import Head from "next/head";
import { useTranslation } from "react-i18next";
import { SkeletonTable } from "../components/Skeleton";
import { getFeeHistory } from "../services/api";
import FilterChips from "../components/FilterChips";

const PAGE_SIZES = [10, 25, 50];
const DEFAULT_LIMIT = 25;
const SAVED_VIEWS_KEY = "savedPaymentFilters";

// ── Saved views helpers ────────────────────────────────────────────────────────

function loadSavedViews() {
  try {
    return JSON.parse(localStorage.getItem(SAVED_VIEWS_KEY) || "[]");
  } catch {
    return [];
  }
}

function persistSavedViews(views) {
  try {
    localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(views));
  } catch {
    // localStorage unavailable — fail silently
  }
}

// ── URL ↔ filter state helpers ────────────────────────────────────────────────

function serializeFiltersToParams({ fromDate, toDate, statusFilter, assetFilter }) {
  const q = {};
  if (fromDate) q.from = fromDate;
  if (toDate) q.to = toDate;
  if (statusFilter && statusFilter !== "all") q.status = statusFilter;
  if (assetFilter && assetFilter !== "all") q.asset = assetFilter;
  return q;
}

function deserializeFiltersFromParams(params = {}) {
  return {
    fromDate: params.from || "",
    toDate: params.to || "",
    statusFilter: params.status || "all",
    assetFilter: params.asset || "all",
  };
}

// ── Active chips builder ───────────────────────────────────────────────────────

function buildPaymentFilterChips({ fromDate, toDate, statusFilter, assetFilter }) {
  const chips = [];
  if (statusFilter && statusFilter !== "all")
    chips.push({ key: "status", label: "Status", value: statusFilter });
  if (assetFilter && assetFilter !== "all")
    chips.push({ key: "asset", label: "Asset", value: assetFilter });
  if (fromDate)
    chips.push({ key: "from", label: "From", value: fromDate });
  if (toDate)
    chips.push({ key: "to", label: "To", value: toDate });
  return chips;
}

function formatDate(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString(undefined, {
    year: "numeric", month: "short", day: "numeric",
  });
}

function formatAmount(amount) {
  if (amount == null) return "—";
  return Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function downloadCSV(rows, studentId) {
  const headers = ["Date", "Category", "Amount", "Paid", "Total Paid", "Remaining Balance", "Status"];
  const lines = [
    headers.join(","),
    ...rows.map((r) => [
      formatDate(r.archivedAt),
      `"${(r.category || "").replace(/"/g, '""')}"`,
      r.amount,
      r.paid ? "Yes" : "No",
      r.totalPaid ?? "",
      r.remainingBalance ?? "",
      r.paid ? "Paid" : "Unpaid",
    ].join(",")),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `fee-history-${studentId}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function FeeHistoryPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const { studentId, from, to, status: statusParam, asset: assetParam, page: pageParam, limit: limitParam } = router.query;

  const [history, setHistory] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [fromDate, setFromDate] = useState(from || "");
  const [toDate, setToDate] = useState(to || "");
  const [statusFilter, setStatusFilter] = useState(statusParam || "all");
  const [assetFilter, setAssetFilter] = useState(assetParam || "all");
  const [page, setPage] = useState(Number(pageParam) || 1);
  const [limit, setLimit] = useState(Number(limitParam) || DEFAULT_LIMIT);
  const [sortOrder, setSortOrder] = useState("desc");

  // Saved views
  const [savedViews, setSavedViews] = useState([]);
  const [showSavedViews, setShowSavedViews] = useState(false);

  // Load saved views from localStorage on mount
  useEffect(() => {
    setSavedViews(loadSavedViews());
  }, []);

  // Sync state from URL on mount/query change
  useEffect(() => {
    if (!router.isReady) return;
    const filters = deserializeFiltersFromParams(router.query);
    setFromDate(filters.fromDate);
    setToDate(filters.toDate);
    setStatusFilter(filters.statusFilter);
    setAssetFilter(filters.assetFilter);
    setPage(Number(router.query.page) || 1);
    setLimit(Number(router.query.limit) || DEFAULT_LIMIT);
  }, [router.isReady, from, to, statusParam, assetParam, pageParam, limitParam]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchHistory = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setError(null);
    try {
      const params = { page, limit };
      if (fromDate) params.from = fromDate;
      if (toDate) params.to = toDate;
      if (statusFilter && statusFilter !== "all") params.status = statusFilter;
      if (assetFilter && assetFilter !== "all") params.asset = assetFilter;
      const { data } = await getFeeHistory(studentId, params);
      let rows = data.history || [];
      // Client-side sort by date
      rows = [...rows].sort((a, b) => {
        const da = new Date(a.archivedAt), db = new Date(b.archivedAt);
        return sortOrder === "desc" ? db - da : da - db;
      });
      setHistory(rows);
      setPagination(data.pagination);
    } catch (err) {
      setError("Failed to load fee history. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [studentId, page, limit, fromDate, toDate, statusFilter, assetFilter, sortOrder]);

  useEffect(() => { fetchHistory(); }, [fetchHistory]);

  function applyFilters(newFilters) {
    const q = { studentId, page: 1, limit };
    const serialized = serializeFiltersToParams(newFilters);
    Object.assign(q, serialized);
    router.replace({ pathname: router.pathname, query: q }, undefined, { shallow: true });
  }

  function handleFilterChange(key, value) {
    const updates = { fromDate, toDate, statusFilter, assetFilter, [key]: value };
    if (key === "fromDate") setFromDate(value);
    if (key === "toDate") setToDate(value);
    if (key === "statusFilter") setStatusFilter(value);
    if (key === "assetFilter") setAssetFilter(value);
    setPage(1);
    applyFilters(updates);
  }

  // ── Chip removal ─────────────────────────────────────────────────────────────
  function handleChipRemove(key) {
    const resets = {
      status: () => handleFilterChange("statusFilter", "all"),
      asset:  () => handleFilterChange("assetFilter", "all"),
      from:   () => handleFilterChange("fromDate", ""),
      to:     () => handleFilterChange("toDate", ""),
    };
    if (resets[key]) resets[key]();
  }

  function handleClearAll() {
    const cleared = { fromDate: "", toDate: "", statusFilter: "all", assetFilter: "all" };
    setFromDate("");
    setToDate("");
    setStatusFilter("all");
    setAssetFilter("all");
    setPage(1);
    applyFilters(cleared);
  }

  // ── Saved views ───────────────────────────────────────────────────────────────
  function handleSaveView() {
    const name = window.prompt("Name this filter view:");
    if (!name || !name.trim()) return;
    const view = {
      id: Date.now().toString(),
      name: name.trim(),
      filters: { fromDate, toDate, statusFilter, assetFilter },
    };
    const updated = [...savedViews, view];
    setSavedViews(updated);
    persistSavedViews(updated);
  }

  function handleApplySavedView(view) {
    const { fromDate: fd, toDate: td, statusFilter: sf, assetFilter: af } = view.filters;
    setFromDate(fd || "");
    setToDate(td || "");
    setStatusFilter(sf || "all");
    setAssetFilter(af || "all");
    setPage(1);
    applyFilters({ fromDate: fd || "", toDate: td || "", statusFilter: sf || "all", assetFilter: af || "all" });
    setShowSavedViews(false);
  }

  function handleDeleteSavedView(id) {
    const updated = savedViews.filter((v) => v.id !== id);
    setSavedViews(updated);
    persistSavedViews(updated);
  }

  // ── Active filter chips ───────────────────────────────────────────────────────
  const activeChips = buildPaymentFilterChips({ fromDate, toDate, statusFilter, assetFilter });

  function handlePageChange(newPage) {
    setPage(newPage);
    router.replace({ pathname: router.pathname, query: { ...router.query, page: newPage } }, undefined, { shallow: true });
  }

  function handleLimitChange(newLimit) {
    setLimit(newLimit);
    setPage(1);
    router.replace({ pathname: router.pathname, query: { ...router.query, limit: newLimit, page: 1 } }, undefined, { shallow: true });
  }

  if (!studentId && router.isReady) {
    return (
      <div className="page-wrap">
        <div className="card">
          <p>No student ID provided. <a href="/dashboard">Go to Dashboard</a></p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>Fee History {studentId ? `— ${studentId}` : ""} | StellarEduPay</title>
      </Head>

      <style>{`
        .fee-history-toolbar {
          display: flex;
          flex-wrap: wrap;
          gap: 0.75rem;
          align-items: flex-end;
          margin-bottom: 1.25rem;
        }
        .fee-history-toolbar label {
          display: flex;
          flex-direction: column;
          gap: 0.25rem;
          font-size: 0.8rem;
          font-weight: 600;
          color: var(--text-muted);
        }
        .fee-history-toolbar input,
        .fee-history-toolbar select {
          padding: 0.4rem 0.6rem;
          border-radius: 6px;
          border: 1px solid var(--border);
          background: var(--bg);
          color: var(--text);
          font-size: 0.875rem;
          min-height: 36px;
        }
        .fee-history-actions {
          display: flex;
          gap: 0.75rem;
          align-items: center;
          flex-wrap: wrap;
          margin-bottom: 1rem;
        }
        .saved-views-wrap {
          position: relative;
        }
        .saved-views-dropdown {
          position: absolute;
          top: calc(100% + 4px);
          right: 0;
          min-width: 220px;
          background: var(--card-bg);
          border: 1px solid var(--border);
          border-radius: 8px;
          box-shadow: 0 4px 16px rgba(0,0,0,0.12);
          z-index: 100;
          padding: 0.375rem 0;
        }
        .saved-view-item {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.4rem 0.75rem;
          font-size: 0.8125rem;
        }
        .saved-view-item:hover {
          background: var(--accent-subtle);
        }
        .saved-view-name {
          flex: 1;
          cursor: pointer;
          color: var(--text);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .saved-view-name:hover {
          color: var(--accent);
        }
        .saved-view-delete {
          background: none;
          border: none;
          cursor: pointer;
          color: var(--text-muted);
          font-size: 0.75rem;
          padding: 2px 4px;
          border-radius: 4px;
          flex-shrink: 0;
        }
        .saved-view-delete:hover {
          background: var(--danger-bg);
          color: var(--danger-text);
        }
        .saved-views-empty {
          padding: 0.5rem 0.75rem;
          font-size: 0.8rem;
          color: var(--text-muted);
        }
        .sort-btn {
          background: none;
          border: none;
          cursor: pointer;
          color: var(--text-muted);
          font-size: 0.75rem;
          padding: 0 0.25rem;
        }
        .sort-btn:hover { color: var(--accent); }
        .pagination-row {
          display: flex;
          align-items: center;
          gap: 1rem;
          flex-wrap: wrap;
          justify-content: space-between;
          margin-top: 1rem;
        }
        .pagination-controls {
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }
        .pagination-controls button {
          min-width: 44px;
          min-height: 44px;
          padding: 0 0.75rem;
          border-radius: 6px;
          border: 1px solid var(--border);
          background: var(--bg);
          color: var(--text);
          cursor: pointer;
          font-size: 0.875rem;
        }
        .pagination-controls button:disabled { opacity: 0.4; cursor: default; }
        .pagination-controls button:hover:not(:disabled) { background: var(--accent-subtle); }
        .empty-history {
          text-align: center;
          padding: 3rem 1rem;
          color: var(--text-muted);
        }
        .empty-history h3 { margin-bottom: 0.5rem; }
        .status-badge-paid {
          display: inline-flex; align-items: center; padding: 0.2rem 0.5rem;
          border-radius: 20px; font-size: 0.75rem; font-weight: 600;
          background: rgba(52,211,153,0.15); color: #34d399;
        }
        .status-badge-unpaid {
          display: inline-flex; align-items: center; padding: 0.2rem 0.5rem;
          border-radius: 20px; font-size: 0.75rem; font-weight: 600;
          background: rgba(239,68,68,0.15); color: #ef4444;
        }
      `}</style>

      <div className="page-wrap">
        <div className="page-header" style={{ marginBottom: "1.5rem" }}>
          <h1 className="page-title">
            Fee History
            {studentId && (
              <span style={{ fontFamily: "monospace", fontSize: "0.75em", marginLeft: "0.75rem", opacity: 0.6 }}>
                {studentId}
              </span>
            )}
          </h1>
          <p className="page-subtitle">Archived fee records for this student, newest first.</p>
        </div>

        <div className="card">
          {/* Filter toolbar */}
          <div className="fee-history-toolbar">
            <label>
              From date
              <input
                type="date"
                value={fromDate}
                onChange={(e) => handleFilterChange("fromDate", e.target.value)}
                aria-label="Filter from date"
              />
            </label>
            <label>
              To date
              <input
                type="date"
                value={toDate}
                onChange={(e) => handleFilterChange("toDate", e.target.value)}
                aria-label="Filter to date"
              />
            </label>
            <label>
              Status
              <select
                value={statusFilter}
                onChange={(e) => handleFilterChange("statusFilter", e.target.value)}
                aria-label="Filter by payment status"
              >
                <option value="all">All</option>
                <option value="paid">Paid</option>
                <option value="unpaid">Unpaid</option>
              </select>
            </label>
            <label>
              Asset
              <select
                value={assetFilter}
                onChange={(e) => handleFilterChange("assetFilter", e.target.value)}
                aria-label="Filter by asset"
              >
                <option value="all">All assets</option>
                <option value="XLM">XLM</option>
                <option value="USDC">USDC</option>
              </select>
            </label>
            <label>
              Per page
              <select
                value={limit}
                onChange={(e) => handleLimitChange(Number(e.target.value))}
                aria-label="Rows per page"
              >
                {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <div className="saved-views-wrap">
              <button
                type="button"
                className="btn btn-secondary"
                style={{ alignSelf: "flex-end" }}
                onClick={handleSaveView}
                aria-label="Save current filter view"
                title="Save current filters as a named view"
              >
                Save view
              </button>
            </div>
            <div className="saved-views-wrap">
              <button
                type="button"
                className="btn btn-secondary"
                style={{ alignSelf: "flex-end" }}
                onClick={() => setShowSavedViews((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={showSavedViews}
                aria-label="Show saved filter views"
              >
                Saved views {savedViews.length > 0 ? `(${savedViews.length})` : ""}
              </button>
              {showSavedViews && (
                <div
                  className="saved-views-dropdown"
                  role="listbox"
                  aria-label="Saved filter views"
                >
                  {savedViews.length === 0 ? (
                    <div className="saved-views-empty">No saved views yet</div>
                  ) : (
                    savedViews.map((view) => (
                      <div key={view.id} className="saved-view-item" role="option">
                        <span
                          className="saved-view-name"
                          onClick={() => handleApplySavedView(view)}
                          title={`Apply: ${view.name}`}
                        >
                          {view.name}
                        </span>
                        <button
                          type="button"
                          className="saved-view-delete"
                          onClick={() => handleDeleteSavedView(view.id)}
                          aria-label={`Delete saved view: ${view.name}`}
                          title="Delete this saved view"
                        >
                          ✕
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Active filter chips */}
          <FilterChips
            filters={activeChips}
            onRemove={handleChipRemove}
            onClearAll={handleClearAll}
          />

          <div className="fee-history-actions">
            <button
              className="btn btn-secondary"
              onClick={() => downloadCSV(history, studentId)}
              disabled={loading || history.length === 0}
              aria-label="Export fee history as CSV"
            >
              ⬇ Export CSV
            </button>
            {pagination && (
              <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                {pagination.total === 0
                  ? "No records"
                  : `${((page - 1) * limit) + 1}–${Math.min(page * limit, pagination.total)} of ${pagination.total} entries`}
              </span>
            )}
          </div>

          {error && (
            <div className="alert alert-danger" role="alert">{error}</div>
          )}

          {loading ? (
            <SkeletonTable
              columns={[80, 120, 80, 50, 80, 100, 70]}
              rows={limit > 10 ? 10 : limit}
            />
          ) : history.length === 0 ? (
            <div className="empty-history" role="status">
              <h3>No fee history found</h3>
              <p>
                {fromDate || toDate || statusFilter !== "all" || assetFilter !== "all"
                  ? "No records match the current filters. Try adjusting or clearing filters."
                  : "This student has no archived fee history yet."}
              </p>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="data-table" aria-label="Fee history">
                <thead>
                  <tr>
                    {/* aria-sort tells screen readers the current sort direction
                        and signals that this column is interactive/sortable.   */}
                    <th
                      scope="col"
                      aria-sort={sortOrder === "desc" ? "descending" : "ascending"}
                    >
                      <button
                        className="sort-btn"
                        onClick={() => setSortOrder((o) => (o === "desc" ? "asc" : "desc"))}
                        aria-label={`Sort by date, currently ${sortOrder === "desc" ? "descending" : "ascending"}. Activate to sort ${sortOrder === "desc" ? "ascending" : "descending"}.`}
                      >
                        Date
                        <span aria-hidden="true">{sortOrder === "desc" ? " ↓" : " ↑"}</span>
                      </button>
                    </th>
                    <th scope="col">Category</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Paid</th>
                    <th scope="col">Total Paid</th>
                    <th scope="col">Remaining</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((row, i) => (
                    <tr key={row._id || i}>
                      <td style={{ fontVariantNumeric: "tabular-nums", fontSize: "0.875rem" }}>
                        {formatDate(row.archivedAt)}
                      </td>
                      <td>{row.category || "—"}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{formatAmount(row.amount)}</td>
                      <td>{row.paid
                        ? <span aria-label="Yes"><span aria-hidden="true">✓</span></span>
                        : <span aria-label="No"><span aria-hidden="true">✗</span></span>
                      }</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {row.totalPaid != null ? formatAmount(row.totalPaid) : "—"}
                      </td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {row.remainingBalance != null ? formatAmount(row.remainingBalance) : "—"}
                      </td>
                      <td>
                        <span className={row.paid ? "status-badge-paid" : "status-badge-unpaid"}>
                          {row.paid ? "Paid" : "Unpaid"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination — aria-live region announces page changes to screen readers */}
          {pagination && pagination.totalPages > 1 && (
            <div className="pagination-row">
              {/* Hidden live region: announces current page to screen readers on change */}
              <span
                aria-live="polite"
                aria-atomic="true"
                className="sr-only"
              >
                {`Page ${page} of ${pagination.totalPages}`}
              </span>
              <div className="pagination-controls" role="navigation" aria-label="Fee history pagination">
                <button
                  type="button"
                  onClick={() => handlePageChange(page - 1)}
                  disabled={!pagination.hasPrev}
                  aria-label={`Previous page, go to page ${page - 1} of ${pagination.totalPages}`}
                >
                  ← Prev
                </button>
                <span
                  aria-current="page"
                  style={{ fontSize: "0.875rem" }}
                >
                  Page {page} of {pagination.totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => handlePageChange(page + 1)}
                  disabled={!pagination.hasNext}
                  aria-label={`Next page, go to page ${page + 1} of ${pagination.totalPages}`}
                >
                  Next →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
