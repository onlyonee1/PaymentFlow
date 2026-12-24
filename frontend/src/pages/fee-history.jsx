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

// ── Pure helpers (also used/tested by issue-981 test) ────────────────────────

export function serializeFiltersToParams({ fromDate, toDate, statusFilter, assetFilter }) {
  const q = {};
  if (fromDate) q.from = fromDate;
  if (toDate) q.to = toDate;
  if (statusFilter && statusFilter !== "all") q.status = statusFilter;
  if (assetFilter && assetFilter !== "all") q.asset = assetFilter;
  return q;
}

export function deserializeFiltersFromParams(params = {}) {
  return {
    fromDate: params.from || "",
    toDate: params.to || "",
    statusFilter: params.status || "all",
    assetFilter: params.asset || "all",
  };
}

export function buildPaymentFilterChips({ fromDate, toDate, statusFilter, assetFilter }) {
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

// ── Saved-view helpers ────────────────────────────────────────────────────────

function loadSavedViews() {
  try {
    return JSON.parse(localStorage.getItem(SAVED_VIEWS_KEY) || "[]");
  } catch {
    return [];
  }
}

function persistSavedViews(views) {
  localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(views));
}

// ── Misc formatters ───────────────────────────────────────────────────────────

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

// ── Saved-views panel ─────────────────────────────────────────────────────────

function SavedViewsPanel({ savedViews, onApply, onDelete, onSave, currentFilters }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  function handleSave(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    onSave(name.trim());
    setName("");
    setSaving(false);
  }

  return (
    <div
      style={{
        background: "var(--bg-subtle)",
        border: "1px solid var(--border)",
        borderRadius: "8px",
        padding: "1rem",
        marginBottom: "1rem",
      }}
      aria-label="Saved filter views"
    >
      <div style={{ fontWeight: 700, fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "0.75rem", textTransform: "uppercase", letterSpacing: "0.06em" }}>
        Saved Views
      </div>

      {savedViews.length === 0 ? (
        <p style={{ fontSize: "0.8rem", color: "var(--text-subtle)", marginBottom: "0.75rem" }}>
          No saved views yet. Apply filters and save them for quick access.
        </p>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: "0 0 0.75rem 0", display: "flex", flexWrap: "wrap", gap: "0.5rem" }} role="list" aria-label="Saved filter views list">
          {savedViews.map((view) => (
            <li key={view.id} style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ fontSize: "0.78rem" }}
                onClick={() => onApply(view.filters)}
                aria-label={`Apply saved view: ${view.name}`}
              >
                {view.name}
              </button>
              <button
                type="button"
                onClick={() => onDelete(view.id)}
                style={{
                  background: "none", border: "none", cursor: "pointer",
                  color: "var(--text-subtle)", fontSize: "0.75rem", padding: "2px 4px", lineHeight: 1,
                }}
                aria-label={`Delete saved view: ${view.name}`}
                title={`Delete "${view.name}"`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleSave} style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name this view…"
          maxLength={40}
          aria-label="Saved view name"
          style={{
            flex: 1, padding: "0.35rem 0.6rem", borderRadius: "6px",
            border: "1px solid var(--border)", background: "var(--bg)",
            color: "var(--text)", fontSize: "0.8rem",
          }}
        />
        <button
          type="submit"
          disabled={!name.trim() || saving}
          className="btn btn-sm btn-primary"
          style={{ whiteSpace: "nowrap" }}
        >
          Save view
        </button>
      </form>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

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
  const [showSavedViews, setShowSavedViews] = useState(false);
  const [savedViews, setSavedViews] = useState([]);

  // Load saved views from localStorage on mount
  useEffect(() => {
    setSavedViews(loadSavedViews());
  }, []);

  // Sync state from URL on mount/query change
  useEffect(() => {
    if (!router.isReady) return;
    const deserialized = deserializeFiltersFromParams({
      from,
      to,
      status: statusParam,
      asset: assetParam,
    });
    setFromDate(deserialized.fromDate);
    setToDate(deserialized.toDate);
    setStatusFilter(deserialized.statusFilter);
    setAssetFilter(deserialized.assetFilter);
    setPage(Number(pageParam) || 1);
    setLimit(Number(limitParam) || DEFAULT_LIMIT);
  }, [router.isReady, from, to, statusParam, assetParam, pageParam, limitParam]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchHistory = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setError(null);
    try {
      const params = { page, limit, ...serializeFiltersToParams({ fromDate, toDate, statusFilter, assetFilter }) };
      const { data } = await getFeeHistory(studentId, params);
      let rows = data.history || [];
      rows = [...rows].sort((a, b) => {
        const da = new Date(a.archivedAt), db = new Date(b.archivedAt);
        return sortOrder === "desc" ? db - da : da - db;
      });
      setHistory(rows);
      setPagination(data.pagination);
    } catch {
      setError("Failed to load fee history. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [studentId, page, limit, fromDate, toDate, statusFilter, assetFilter, sortOrder]);

  useEffect(() => { fetchHistory(); }, [fetchHistory]);

  // Push new filter state into URL (makes the link shareable)
  function pushFiltersToUrl(newFilters, newPage = 1) {
    const q = { studentId, page: newPage, limit };
    const serialized = serializeFiltersToParams(newFilters);
    Object.assign(q, serialized);
    router.push({ pathname: router.pathname, query: q }, undefined, { shallow: true });
  }

  function handleFilterChange(key, value) {
    const updates = { fromDate, toDate, statusFilter, assetFilter, [key]: value };
    if (key === "fromDate") setFromDate(value);
    if (key === "toDate") setToDate(value);
    if (key === "statusFilter") setStatusFilter(value);
    if (key === "assetFilter") setAssetFilter(value);
    setPage(1);
    pushFiltersToUrl(updates, 1);
  }

  // Chip removal: reset a single filter and reflect in URL
  function handleChipRemove(key) {
    const resets = {
      status: () => handleFilterChange("statusFilter", "all"),
      asset:  () => handleFilterChange("assetFilter", "all"),
      from:   () => handleFilterChange("fromDate", ""),
      to:     () => handleFilterChange("toDate", ""),
    };
    if (resets[key]) resets[key]();
  }

  // Clear all active filters
  function handleClearAll() {
    const defaults = { fromDate: "", toDate: "", statusFilter: "all", assetFilter: "all" };
    setFromDate("");
    setToDate("");
    setStatusFilter("all");
    setAssetFilter("all");
    setPage(1);
    pushFiltersToUrl(defaults, 1);
  }

  function handlePageChange(newPage) {
    setPage(newPage);
    router.push({ pathname: router.pathname, query: { ...router.query, page: newPage } }, undefined, { shallow: true });
  }

  function handleLimitChange(newLimit) {
    setLimit(newLimit);
    setPage(1);
    router.push({ pathname: router.pathname, query: { ...router.query, limit: newLimit, page: 1 } }, undefined, { shallow: true });
  }

  // Saved views
  function handleSaveView(name) {
    const filters = { fromDate, toDate, statusFilter, assetFilter };
    const id = `sv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const updated = [...savedViews, { id, name, filters }];
    setSavedViews(updated);
    persistSavedViews(updated);
  }

  function handleDeleteView(id) {
    const updated = savedViews.filter((v) => v.id !== id);
    setSavedViews(updated);
    persistSavedViews(updated);
  }

  function handleApplyView(filters) {
    setFromDate(filters.fromDate);
    setToDate(filters.toDate);
    setStatusFilter(filters.statusFilter);
    setAssetFilter(filters.assetFilter);
    setPage(1);
    pushFiltersToUrl(filters, 1);
    setShowSavedViews(false);
  }

  // Build active chips for display
  const activeChips = buildPaymentFilterChips({ fromDate, toDate, statusFilter, assetFilter });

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
          margin-bottom: 0.75rem;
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
          background: var(--success-bg); color: var(--success-text);
        }
        .status-badge-unpaid {
          display: inline-flex; align-items: center; padding: 0.2rem 0.5rem;
          border-radius: 20px; font-size: 0.75rem; font-weight: 600;
          background: var(--danger-bg); color: var(--danger-text);
        }
        .saved-views-btn {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          padding: 0.3rem 0.75rem;
          border-radius: 6px;
          border: 1px solid var(--border);
          background: var(--bg);
          color: var(--text-muted);
          font-size: 0.8rem;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.12s;
        }
        .saved-views-btn:hover,
        .saved-views-btn[aria-expanded="true"] {
          border-color: var(--accent-ring);
          color: var(--accent);
          background: var(--accent-subtle);
        }
        .toolbar-divider {
          flex-basis: 100%;
          height: 0;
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
                <option value="all">All statuses</option>
                <option value="paid">Paid</option>
                <option value="unpaid">Unpaid</option>
                <option value="confirmed">Confirmed</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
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

            {/* Saved views toggle */}
            <div style={{ display: "flex", alignItems: "flex-end" }}>
              <button
                type="button"
                className="saved-views-btn"
                aria-expanded={showSavedViews}
                aria-controls="saved-views-panel"
                onClick={() => setShowSavedViews((v) => !v)}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                </svg>
                Saved views
                {savedViews.length > 0 && (
                  <span style={{ background: "var(--accent)", color: "#fff", borderRadius: "99px", fontSize: "0.68rem", fontWeight: 700, padding: "0 5px", lineHeight: "16px" }}>
                    {savedViews.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Active filter chips */}
          <FilterChips
            filters={activeChips}
            onRemove={handleChipRemove}
            onClearAll={handleClearAll}
          />

          {/* Saved views panel */}
          {showSavedViews && (
            <div id="saved-views-panel">
              <SavedViewsPanel
                savedViews={savedViews}
                onApply={handleApplyView}
                onDelete={handleDeleteView}
                onSave={handleSaveView}
                currentFilters={{ fromDate, toDate, statusFilter, assetFilter }}
              />
            </div>
          )}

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
                {activeChips.length > 0
                  ? "No records match the current filters. Try adjusting or clearing filters."
                  : "This student has no archived fee history yet."}
              </p>
              {activeChips.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={handleClearAll}
                  style={{ marginTop: "0.75rem" }}
                >
                  Clear all filters
                </button>
              )}
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="data-table" aria-label="Fee history">
                <thead>
                  <tr>
                    <th>
                      Date
                      <button
                        className="sort-btn"
                        onClick={() => setSortOrder((o) => (o === "desc" ? "asc" : "desc"))}
                        aria-label={`Sort by date ${sortOrder === "desc" ? "ascending" : "descending"}`}
                      >
                        {sortOrder === "desc" ? " ↓" : " ↑"}
                      </button>
                    </th>
                    <th>Category</th>
                    <th>Amount</th>
                    <th>Asset</th>
                    <th>Paid</th>
                    <th>Total Paid</th>
                    <th>Remaining</th>
                    <th>Status</th>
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
                      <td style={{ fontFamily: "monospace", fontSize: "0.8rem" }}>{row.asset || "—"}</td>
                      <td>{row.paid ? "✓" : "✗"}</td>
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

          {/* Pagination */}
          {pagination && pagination.totalPages > 1 && (
            <div className="pagination-row">
              <div className="pagination-controls">
                <button
                  onClick={() => handlePageChange(page - 1)}
                  disabled={!pagination.hasPrev}
                  aria-label="Previous page"
                >
                  ← Prev
                </button>
                <span style={{ fontSize: "0.875rem" }}>
                  Page {page} of {pagination.totalPages}
                </span>
                <button
                  onClick={() => handlePageChange(page + 1)}
                  disabled={!pagination.hasNext}
                  aria-label="Next page"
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
