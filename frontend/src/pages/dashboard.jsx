import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import SyncButton from "../components/SyncButton";
import ErrorBoundary, { WidgetErrorBoundary } from "../components/ErrorBoundary";
import StudentForm from "../components/StudentForm";
import PageHero, { StatCard } from "../components/PageHero";
import SseDegradedBanner from "../components/SseDegradedBanner";
import RequireAdmin from "../components/RequireAdmin";
import EmptyState, { StandaloneEmptyState } from "../components/EmptyState";
import BlockchainStatusBadge from "../components/BlockchainStatusBadge";
import { TableDensityControl, useTableDensity } from "../components/TableDensityControl";
import { SkeletonStatCard, SkeletonTableRow } from "../components/Skeleton";
import Pagination from "../components/Pagination";
import FilterChips from "../components/FilterChips";
import { getSchool, getStudent, registerStudent } from "../services/api";
import { usePaymentEvents } from "../hooks/usePaymentEvents";
import { usePaymentStream } from "../hooks/usePaymentStream";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import { useRouteChangeAbort } from "../hooks/useRouteChangeAbort";
import useGridCellNavigation from "../hooks/useGridCellNavigation";
import {
  IconUsers, IconCheck, IconAlertTriangle, IconDollarSign,
  IconSearch,
} from "../components/Icons";
import { DEFAULT_CLASS_OPTIONS, loadSchoolClassOptions } from "../utils/classOptions";
import { formatRelative } from "../utils/dateTime";
import { isRetryable } from "../utils/retryClassification";
import {
  invalidateDashboardData,
  loadDashboardStudents,
  loadDashboardSummary,
  loadDashboardSyncStatus,
} from "../hooks/useDashboardLoader";

const DEFAULT_PAGE_SIZE = 20;
const OPTIMISTIC_STUDENT_FIELDS = ["name", "class", "parentEmail", "parentPhone", "reminderOptOut"];

// Some test/embed environments mock PageHero without re-exporting StatCard.
// Resolve the real named export first, then the component property, and
// finally a layout-compatible fallback so the stat grid always renders.
function FallbackStatCard({ label, value, sub }) {
  return (
    <div className="stat-card" aria-label={label}>
      <div className="stat-card-inner">
        <strong>{label}</strong>
        <span>{value}</span>
        {sub ? <small>{sub}</small> : null}
      </div>
    </div>
  );
}

const StatCardComponent = StatCard || PageHero?.StatCard || FallbackStatCard;

function Dashboard() {
  const { t } = useTranslation();

  // Resolve translations with English fallbacks so the page stays legible in
  // environments where i18n is not initialised (unit tests, embeds).
  const tt = (key, fallback) => {
    const value = t(key, { defaultValue: fallback });
    return value === key ? fallback : value;
  };

  const studentGridProps = useGridCellNavigation();
  const { signal: routeSignal } = useRouteChangeAbort();
  const timeAgo = (iso) => formatRelative(iso, t);

  const STATUS_BADGE = {
    paid:    { cls: "badge badge-success", label: t("status.student.paid") },
    partial: { cls: "badge badge-warning", label: t("status.student.partial") },
    unpaid:  { cls: "badge badge-danger",  label: t("status.student.unpaid") },
  };

  const [lastSyncAt, setLastSyncAt]           = useState(null);
  const [syncMsg, setSyncMsg]                 = useState(null);
  const [summary, setSummary]                 = useState(null);
  const [summaryLoading, setSummaryLoading]   = useState(true);
  const [summaryError, setSummaryError]       = useState(null);
  const [summaryRetryable, setSummaryRetryable] = useState(false);
  const [students, setStudents]               = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(true);
  const [studentsError, setStudentsError]     = useState(null);
  const [studentsRetryable, setStudentsRetryable] = useState(false);
  const [cursor, setCursor]                   = useState(null);
  const [pagination, setPagination]           = useState({});
  const [pageSize, setPageSize]               = useState(DEFAULT_PAGE_SIZE);
  const [search, setSearch]                   = useState("");
  const [statusFilter, setStatusFilter]       = useState("all");
  const [classFilter, setClassFilter]         = useState("");
  const [classOptions, setClassOptions]       = useState(DEFAULT_CLASS_OPTIONS);
  const [error, setError]                     = useState(null);
  const [editingStudent, setEditingStudent]   = useState(null);
  const [editingStudentData, setEditingStudentData] = useState(null);
  const [mutationToast, setMutationToast] = useState("");

  // CSV import of students (dashboard onboarding path) — surfaces an inline
  // success/warning/error message instead of failing silently.
  const [importMessage, setImportMessage]     = useState(null);
  const [importingStudents, setImportingStudents] = useState(false);
  const importInputRef = useRef(null);

  // Table density (compact / default / comfortable) — Issue #113
  const { density, setDensity } = useTableDensity();
  // Set of student IDs whose detail row is currently expanded — Issue #113
  const [expandedRows, setExpandedRows] = useState(new Set());

  // Real-time SSE — surfaces degraded/reconnecting/failed state (Issues #1054, #1078).
  const { degraded, connectionStatus } = usePaymentEvents({
    onEvent: (type) => {
      // Refresh summary/students whenever a payment or dispute event arrives.
      if (type === 'payment' || type.startsWith('dispute')) {
        invalidateDashboardData();
        fetchSummary();
        fetchStudents(cursor, debouncedSearch, statusFilter, classFilter);
      }
    },
  });

  // Real-time live payment stream (Issue #553) — updates payment status badges without page reload and fires toast on confirmed.
  const { toast: paymentToast, dismissToast: dismissPaymentToast } = usePaymentStream({
    onPaymentUpdate: (updatedPayment) => {
      if (updatedPayment?.studentId) {
        setStudents((prev) =>
          prev.map((s) => {
            if (s.studentId === updatedPayment.studentId) {
              const paymentStatus = String(updatedPayment.status || '').toLowerCase();
              let newStatus = s.status;
              if (paymentStatus === 'confirmed' || paymentStatus === 'success') {
                newStatus = 'paid';
              } else if (paymentStatus === 'submitted' || paymentStatus === 'pending') {
                newStatus = 'partial';
              }
              return { ...s, status: newStatus };
            }
            return s;
          })
        );
      }
    },
    onConfirmed: () => {
      invalidateDashboardData();
      fetchSummary();
    },
  });

  // Offline / reconnection tracking (Issue #269).
  const { isOnline, justReconnected } = useOnlineStatus();
  const [wasOffline, setWasOffline] = useState(false);
  useEffect(() => {
    if (!isOnline) setWasOffline(true);
  }, [isOnline]);

  const searchDebounceRef = useRef(null);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  // Holds the AbortController for the most-recent fetchStudents call so
  // superseded (stale) requests can be cancelled before the next one starts.
  const studentsAbortRef = useRef(null);
  const optimisticStudentRef = useRef(null);

  useEffect(() => {
    clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(searchDebounceRef.current);
  }, [search]);

  const fetchSummary = useCallback(() => {
    setSummaryLoading(true);
    setSummaryError(null);
    setSummaryRetryable(false);
    // Pass the route-change signal so navigation cancels the in-flight request
    // without triggering an error toast (Issue #6).
    loadDashboardSummary({ signal: routeSignal })
      .then(({ data }) => setSummary(data))
      .catch((err) => {
        // Silently ignore requests cancelled by route change or AbortController.
        if (err?.name === "CanceledError" || err?.code === "ERR_CANCELED") return;
        setSummaryError(tt("dashboard.failedToLoadSummary", "Could not load payment summary."));
        setSummaryRetryable(isRetryable(err));
      })
      .finally(() => setSummaryLoading(false));
  }, [t, routeSignal]);

  const fetchStudents = useCallback((token, srch, st, cls) => {
    setCursor(token);
    // Cancel any in-flight student fetch before issuing a new one.
    studentsAbortRef.current?.abort();
    const controller = new AbortController();
    studentsAbortRef.current = controller;

    setStudentsLoading(true);
    setStudentsError(null);
    setStudentsRetryable(false);
    loadDashboardStudents(token, pageSize, { search: srch, status: st, className: cls }, { signal: controller.signal })
      .then(({ data }) => {
        if (studentsAbortRef.current !== controller) return;
        setStudents(data.students);
        setPagination(data.pagination || {});
      })
      .catch((err) => {
        // Silently ignore aborted (superseded) requests.
        if (err?.name === "CanceledError" || err?.code === "ERR_CANCELED") return;
        setStudentsError(tt("dashboard.failedToLoadStudents", "Could not load student list."));
        setStudentsRetryable(isRetryable(err));
      })
      .finally(() => {
        // Only clear loading when this controller is still the current one.
        if (studentsAbortRef.current === controller) {
          setStudentsLoading(false);
        }
      });
  }, [t, pageSize]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Pass routeSignal so navigation cancels these page-level requests without
    // triggering error toasts (Issue #6).
    loadDashboardSyncStatus({ signal: routeSignal })
      .then(({ data }) => setLastSyncAt(data.lastSyncAt))
      .catch((err) => {
        if (err?.name === "CanceledError" || err?.code === "ERR_CANCELED") return;
        setError(tt("dashboard.failedToLoadSyncStatus", "Could not load sync status."));
      });
    fetchSummary();
    loadSchoolClassOptions(getSchool, setClassOptions);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetchStudents(null, debouncedSearch, statusFilter, classFilter);
  }, [debouncedSearch, statusFilter, classFilter, pageSize]); // eslint-disable-line react-hooks/exhaustive-deps

  // Issue #269 — automatically refresh data when network connectivity is
  // restored after an offline period.
  useEffect(() => {
    if (justReconnected) {
      fetchSummary();
      fetchStudents(null, debouncedSearch, statusFilter, classFilter);
    }
  }, [justReconnected]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSyncComplete(data) {
    invalidateDashboardData();
    setLastSyncAt(new Date().toISOString());
    setSyncMsg(data?.message || t("dashboard.syncComplete"));
    setTimeout(() => setSyncMsg(null), 3500);
    fetchSummary();
    fetchStudents(null, debouncedSearch, statusFilter, classFilter);
  }

  async function handleEditStudent(student) {
    try {
      const { data } = await getStudent(student.studentId);
      setEditingStudentData(data);
      setEditingStudent(student.studentId);
    } catch {
      setError(tt("dashboard.failedToLoadStudentDetails", "Could not load student details."));
    }
  }

  function handleCloseForm() {
    setEditingStudent(null);
    setEditingStudentData(null);
  }

  function handleSaveStudent() {
    invalidateDashboardData();
    handleCloseForm();
    fetchStudents(cursor, debouncedSearch, statusFilter, classFilter);
  }

  // CSV student import — each row registers through the normal /students API
  // so backend validation (duplicates, tenant scoping) still applies. Results
  // surface inline instead of silently dropping rows.
  async function handleStudentImport(e) {
    const file = e.target?.files?.[0];
    e.target?.value && (e.target.value = "");
    if (!file) return;
    setImportingStudents(true);
    setImportMessage(null);
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) {
        setImportMessage({ type: "error", text: "The selected CSV file is empty." });
        return;
      }
      const delimiter = lines[0].includes(";") ? ";" : ",";
      const header = lines[0].toLowerCase().split(delimiter).map((h) => h.trim());
      const rows = lines.slice(1);
      let created = 0;
      const failures = [];
      for (const row of rows) {
        const cells = row.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ""));
        const record = {};
        header.forEach((key, idx) => { record[key] = cells[idx]; });
        const payload = {
          studentId: record.studentid || record.studentid || record.id,
          name: record.name,
          class: record.class || record.classname,
          parentEmail: record.parentemail,
          parentPhone: record.parentphone,
        };
        if (!payload.name) { failures.push(row); continue; }
        try {
          await registerStudent(payload);
          created += 1;
        } catch (err) {
          if (err?.response?.data?.code === "DUPLICATE_STUDENT") continue;
          failures.push(row);
        }
      }
      if (created > 0) {
        invalidateDashboardData();
        fetchSummary();
        fetchStudents(null, debouncedSearch, statusFilter, classFilter);
      }
      setImportMessage(
        created > 0
          ? { type: "success", text: `Imported ${created} student${created === 1 ? "" : "s"}.` }
          : { type: "warning", text: "No new students were imported from the selected file." }
      );
      if (failures.length > 0) {
        setImportMessage({ type: "error", text: `${failures.length} row(s) could not be imported.` });
      }
    } catch {
      setImportMessage({ type: "error", text: "Could not read the selected CSV file." });
    } finally {
      setImportingStudents(false);
    }
  }

  function handleOptimisticStudentUpdate(studentId, updates) {
    const current = students.find((student) => student.studentId === studentId);
    if (!current) return;
    const safeUpdates = Object.fromEntries(
      OPTIMISTIC_STUDENT_FIELDS
        .filter((field) => Object.prototype.hasOwnProperty.call(updates, field))
        .map((field) => [field, updates[field]])
    );
    optimisticStudentRef.current = {
      studentId,
      previous: Object.fromEntries(
        OPTIMISTIC_STUDENT_FIELDS.map((field) => [field, current[field]])
      ),
    };
    setStudents((previous) => previous.map((student) => (
      student.studentId === studentId ? { ...student, ...safeUpdates } : student
    )));
  }

  function handleOptimisticStudentRollback(reason) {
    const snapshot = optimisticStudentRef.current;
    optimisticStudentRef.current = null;
    if (snapshot) {
      setStudents((previous) => previous.map((student) => (
        student.studentId === snapshot.studentId
          ? { ...student, ...snapshot.previous }
          : student
      )));
    }
    setMutationToast(`Student update failed. Previous values restored. ${reason}`);
    setTimeout(() => setMutationToast(""), 5000);
  }

  // Toggle expanded detail row for a student — Issue #113
  function handleRowClick(studentId) {
    setExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  }

  const stats = [
    {
      label: tt("dashboard.statTotalStudents", "Total Students"),
      value: summary?.totalStudents ?? summary?.total ?? "—",
      Icon: IconUsers,
      color: "cyan",
    },
    {
      label: tt("status.student.paid", "Paid"),
      value: summary?.paidCount ?? summary?.counts?.paid ?? "—",
      Icon: IconCheck,
      color: "green",
    },
    {
      label: tt("dashboard.statPending", "Pending Payments"),
      value: summary ? ((summary.unpaidCount || 0) + (summary.counts?.partial || 0)) || "—" : "—",
      Icon: IconAlertTriangle,
      color: "amber",
    },
    {
      label: tt("dashboard.statXlmCollected", "XLM Collected"),
      value: summary
        ? (summary.totalXlmCollected || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })
        : "—",
      sub: tt("dashboard.statXlmTotalSub", "across confirmed payments"),
      Icon: IconDollarSign,
      color: "violet",
    },
  ];


  return (
    <>
      <SseDegradedBanner degraded={degraded} connectionStatus={connectionStatus} />
      <style>{`        @keyframes dashFadeUp {
          from { opacity: 0; transform: translateY(10px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .dash-wrap { animation: dashFadeUp 0.35s ease both; }
        .dash-stat-row { --stat-accent: var(--c); }

        /* Inline toolbar override for search */
        .dash-search {
          position: relative;
        }
        .dash-search-icon {
          position: absolute;
          left: 0.65rem;
          top: 50%;
          transform: translateY(-50%);
          color: var(--text-muted);
          pointer-events: none;
          display: flex;
        }
        .dash-search input {
          padding-left: 2.125rem !important;
        }

        .student-row-name { font-weight: 500; color: var(--text); }
        .student-row-id { font-family: monospace; font-size: 0.78rem; color: var(--text-muted); }
        .student-row-class { font-size: 0.8125rem; color: var(--text-muted); }
        .student-row-fee { font-variant-numeric: tabular-nums; font-size: 0.875rem; }

        .stat-card-inner {
          display: flex;
          flex-direction: column;
        }
        .stat-card-icon-wrap {
          width: 36px; height: 36px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          margin-bottom: 0.875rem;
          flex-shrink: 0;
        }

        /* Skeleton pulse styles live in globals.css (issue #13). */

        /* ── Table density — Issue #113 ──────────────────── */
        .data-table[data-density='compact'] td,
        .data-table[data-density='compact'] th {
          padding: 0.3rem 0.75rem;
          font-size: 0.8rem;
        }
        .data-table[data-density='comfortable'] td,
        .data-table[data-density='comfortable'] th {
          padding: 1rem 1.25rem;
          font-size: 0.9375rem;
        }

        /* ── Responsive column hiding — Issue #113 ───────── */
        @media (max-width: 640px) {
          .col-hide-sm { display: none; }
        }
        @media (max-width: 480px) {
          .col-hide-xs { display: none; }
        }

        /* ── Expandable row detail — Issue #113 ──────────── */
        .row-clickable {
          cursor: pointer;
          user-select: none;
        }
        .row-clickable:hover td {
          background: var(--accent-subtle);
        }
        .row-clickable:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: -2px;
        }
        .row-expanded td {
          background: var(--accent-subtle);
        }
        .row-detail td {
          padding: 0.75rem 1rem;
          background: var(--bg-subtle, var(--bg));
          border-top: 1px solid var(--border);
          border-bottom: 2px solid var(--accent-subtle);
        }
        .row-detail-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
          gap: 0.75rem 1.5rem;
        }
        .row-detail-item {
          display: flex;
          flex-direction: column;
          gap: 0.2rem;
        }
        .row-detail-label {
          font-size: 0.68rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.07em;
          color: var(--text-muted);
        }
        .row-detail-value {
          font-size: 0.875rem;
          color: var(--text);
        }
      `}</style>

      {/* Accessibility live regions */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {summaryLoading || studentsLoading ? t("dashboard.loadingAria") : t("dashboard.loadedAria")}
      </div>
      {(summaryError || studentsError) && (
        <div aria-live="assertive" aria-atomic="true" className="sr-only">
          {summaryError || studentsError}
        </div>
      )}
      {mutationToast && (
        <div role="alert" aria-live="assertive" className="alert alert-danger" style={{ position: "fixed", right: "1rem", bottom: "1rem", zIndex: 1100, maxWidth: "min(32rem, calc(100vw - 2rem))" }}>
          {mutationToast}
        </div>
      )}
      {paymentToast && paymentToast.visible && (
        <div
          role="status"
          aria-live="polite"
          className="alert alert-success"
          style={{
            position: "fixed",
            right: "1rem",
            top: "4.5rem",
            zIndex: 1100,
            maxWidth: "min(32rem, calc(100vw - 2rem))",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            boxShadow: "0 10px 30px rgba(0,0,0,0.3)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <IconCheck size={18} />
            <span>{paymentToast.message}</span>
          </div>
          <button
            onClick={dismissPaymentToast}
            style={{
              background: "none",
              border: "none",
              color: "inherit",
              cursor: "pointer",
              fontSize: "1rem",
              lineHeight: 1,
              padding: "0.2rem",
            }}
            aria-label="Dismiss notification"
          >
            ✕
          </button>
        </div>
      )}

      <div className="page-wrap dash-wrap">

        {/* ── Centered Hero Header ──────────────────── */}
        <PageHero
          eyebrow={t("dashboard.eyebrow")}
          title={t("dashboard.title")}
          subtitle={t("dashboard.subtitle")}
        >
          <SyncButton onSyncComplete={handleSyncComplete} lastSyncTime={lastSyncAt} />
          <span style={{ alignSelf: "center", fontSize: "0.82rem", color: "rgba(255,255,255,0.85)" }}>
            {t("actions.lastSync")} <strong style={{ color: "#fff" }}>{timeAgo(lastSyncAt)}</strong>
          </span>
        </PageHero>

        {/* ── Alerts ────────────────────────────────── */}
        {syncMsg && (
          <div role="status" className="alert alert-success" style={{ marginBottom: "1.25rem" }}>
            <IconCheck size={16} />
            <span>{syncMsg}</span>
          </div>
        )}
        {error && (
          <div role="alert" className="alert alert-danger" style={{ marginBottom: "1.25rem" }}>
            <IconAlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Offline / stale-data notice (Issue #269) */}
        {!isOnline && (
          <div role="alert" className="alert alert-warning" style={{ marginBottom: "1.25rem" }}>
            <IconAlertTriangle size={16} />
            <span>{tt("networkStatus.offlineDashboard", "You are offline. Data may be stale.")}</span>
          </div>
        )}
        {isOnline && wasOffline && (
          <div role="status" className="alert alert-warning" style={{ marginBottom: "1.25rem", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
            <span>{tt("networkStatus.staleDashboard", "Your connection was interrupted. Data may be stale.")}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setWasOffline(false);
                fetchSummary();
                fetchStudents(null, debouncedSearch, statusFilter, classFilter);
              }}
            >
              {tt("actions.retry", "Retry")}
            </button>
          </div>
        )}

        {summary?.studentQuota && (
          <section className="card" aria-label="Student quota" style={{ marginBottom: "1rem" }}>
            <strong>Student quota</strong>
            <p>{summary.studentQuota.used} students {summary.studentQuota.limit === null ? "· Unlimited" : `of ${summary.studentQuota.limit}`} · {summary.studentQuota.tier}</p>
            {summary.studentQuota.limit !== null && summary.studentQuota.used >= summary.studentQuota.limit && (
              <a href={summary.studentQuota.upgrade_url}>Upgrade student capacity</a>
            )}
          </section>
        )}

        {/* ── Stat Cards ────────────────────────────── */}
        <WidgetErrorBoundary label="payment summary">
          {summaryError ? (
            <div role="alert" className="alert alert-danger" style={{ marginBottom: "1.5rem" }}>
              <span style={{ flex: 1 }}>{summaryError}</span>
              {summaryRetryable && <button onClick={fetchSummary} className="btn btn-sm btn-ghost" style={{ color: "inherit", borderColor: "currentColor", opacity: 0.8 }}>{tt("actions.retry", "Retry")}</button>}
            </div>
          ) : (
            <div className="stat-grid" style={{ marginBottom: "1.75rem" }}>
              {summaryLoading
                ? Array.from({ length: 4 }).map((_, i) => (
                    <SkeletonStatCard key={i} />
                  ))
                : stats.map((s) => <StatCardComponent key={s.label} {...s} />)
              }
            </div>
          )}
        </WidgetErrorBoundary>

        {/* ── Student Table ─────────────────────────── */}
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">{t("dashboard.studentsTitle")}</div>

            </div>

            {/* Toolbar */}
            <div className="toolbar" role="search" aria-label={t("dashboard.filterStudentsAria")} style={{ margin: 0 }}>
              <div className="dash-search">
                <span className="dash-search-icon"><IconSearch size={14} /></span>
                <input
                  type="search"
                  placeholder={t("dashboard.searchPlaceholder")}
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  aria-label={t("dashboard.searchAria")}
                  style={{
                    padding: "0.4rem 0.7rem",
                    paddingLeft: "2.125rem",
                    border: "1.5px solid var(--border)",
                    borderRadius: "var(--radius-sm)",
                    fontSize: "0.8125rem",
                    fontFamily: "inherit",
                    color: "var(--text)",
                    background: "var(--card-bg)",
                    outline: "none",
                    width: 180,
                    transition: "border-color 0.15s, box-shadow 0.15s",
                  }}
                  onFocus={e => { e.target.style.borderColor = "var(--accent)"; e.target.style.boxShadow = "0 0 0 3px var(--accent-subtle)"; }}
                  onBlur={e  => { e.target.style.borderColor = "var(--border)"; e.target.style.boxShadow = "none"; }}
                />
              </div>
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                aria-label={t("dashboard.filterByStatusAria")}
                style={{
                  padding: "0.4rem 0.7rem",
                  border: "1.5px solid var(--border)",
                  borderRadius: "var(--radius-sm)",
                  fontSize: "0.8125rem",
                  fontFamily: "inherit",
                  color: "var(--text)",
                  background: "var(--card-bg)",
                  outline: "none",
                  cursor: "pointer",
                }}
              >
                <option value="all">{t("dashboard.allStatus")}</option>
                <option value="paid">{t("status.student.paid")}</option>
                <option value="partial">{t("status.student.partial")}</option>
                <option value="unpaid">{t("status.student.unpaid")}</option>
              </select>
              <select
                value={classFilter}
                onChange={e => setClassFilter(e.target.value)}
                aria-label={t("dashboard.filterByClassAria")}
                style={{
                  padding: "0.4rem 0.7rem",
                  border: "1.5px solid var(--border)",
                  borderRadius: "var(--radius-sm)",
                  fontSize: "0.8125rem",
                  fontFamily: "inherit",
                  color: "var(--text)",
                  background: "var(--card-bg)",
                  outline: "none",
                  cursor: "pointer",
                }}
              >
                <option value="">{t("dashboard.allClasses")}</option>
                {classOptions.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              {/* Density toggle — Issue #113 */}
              <TableDensityControl density={density} setDensity={setDensity} />
            </div>
          </div>
          {importMessage && (
            <div
              className={`alert alert-${importMessage.type === "success" ? "success" : importMessage.type === "warning" ? "warning" : "danger"}`}
              role={importMessage.type === "error" ? "alert" : "status"}
              style={{ margin: "1rem 1.25rem 0" }}
            >
              {importMessage.text}
            </div>
          )}
          <input
            ref={importInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleStudentImport}
            aria-label={t("dashboard.importStudents")}
            style={{ display: "none" }}
          />

          {/* Filter chip bar — Issue #355: show active filters as removable chips */}
          <div style={{ paddingLeft: "1.25rem", paddingRight: "1.25rem" }}>
            <FilterChips
              filters={[
                {
                  key: "search",
                  label: t("dashboard.searchLabel"),
                  value: debouncedSearch,
                  displayValue: debouncedSearch,
                },
                {
                  key: "status",
                  label: t("dashboard.statusLabel"),
                  value: statusFilter === "all" ? "" : statusFilter,
                  displayValue: statusFilter === "all" ? "" : t(`status.student.${statusFilter}`, { defaultValue: statusFilter }),
                },
                {
                  key: "class",
                  label: t("dashboard.classLabel"),
                  value: classFilter,
                  displayValue: classFilter,
                },
              ]}
              onRemove={(key) => {
                if (key === "search")  setSearch("");
                if (key === "status")  setStatusFilter("all");
                if (key === "class")   setClassFilter("");
              }}
              onClearAll={() => {
                setSearch("");
                setStatusFilter("all");
                setClassFilter("");
              }}
            />
          </div>

          {/* Table */}
          <WidgetErrorBoundary label="student table">
            {studentsError ? (
              <div className="card-body">
                <EmptyState
                    variant="error"
                  title={tt("dashboard.failedToLoadStudents", "Could not load student list")}
                    description={studentsRetryable ? "Check your connection and try again." : studentsError}
                  action={studentsRetryable ? { label: tt("actions.retry", "Retry"), onClick: () => fetchStudents(cursor, debouncedSearch, statusFilter, classFilter) } : undefined}
                />
              </div>
            ) : studentsLoading || students.length > 0 ? (
              <div style={{ overflowX: "auto" }} aria-busy={studentsLoading} aria-label={t("dashboard.studentTableAria")}>
                <table
                  {...studentGridProps}
                  role="grid"
                  aria-colcount={6}
                  aria-rowcount={students.length + 1}
                  className="data-table"
                  data-density={density}
                  aria-label={studentsLoading ? t("dashboard.studentsLoadingAria") : t("dashboard.studentTableAria")}
                >
                  <thead>
                    <tr role="row">
                      <th role="columnheader" data-grid-cell scope="col">{t("dashboard.colStudentId")}</th>
                      <th role="columnheader" data-grid-cell scope="col">{t("dashboard.colName")}</th>
                      <th role="columnheader" data-grid-cell scope="col" className="col-hide-sm">{t("dashboard.colClass")}</th>
                      <th role="columnheader" data-grid-cell scope="col" className="col-hide-sm">{t("dashboard.colFee")}</th>
                      <th role="columnheader" data-grid-cell scope="col" className="col-hide-xs">{t("dashboard.colStatus")}</th>
                      <th role="columnheader" data-grid-cell scope="col"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentsLoading ? (
                      Array.from({ length: 6 }).map((_, i) => (
                        <SkeletonTableRow key={i} index={i} />
                      ))
                    ) : students.length === 0 ? (
                      <tr>
                        <td colSpan="6" style={{ padding: 0 }}>
                          {(search || statusFilter !== "all" || classFilter) ? (
                            <EmptyState
                              variant="filtered"
                              title={t("dashboard.emptyFiltersTitle")}
                              description={t("dashboard.emptyFilters")}
                              action={{
                                label: t("dashboard.clearFilters"),
                                onClick: () => {
                                  setSearch("");
                                  setStatusFilter("all");
                                  setClassFilter("");
                                },
                              }}
                            />
                          ) : (
                            <EmptyState
                              variant="onboarding"
                              title={t("dashboard.emptyTitle")}
                              description={t("dashboard.emptyNone")}
                              action={{
                                label: t("dashboard.addFirstStudent"),
                                onClick: () => {},
                              }}
                              secondaryAction={{
                                label: t("dashboard.gettingStarted"),
                                href: "/fees",
                              }}
                            />
                          )}
                        </td>
                      </tr>
                    ) : students.map(s => {
                      const st = (s.status || "unpaid").toLowerCase();
                      const badge = STATUS_BADGE[st] || STATUS_BADGE.unpaid;
                      const isExpanded = expandedRows.has(s.studentId);
                      return (
                        <>
                          <tr
                            key={s.studentId}
                            role="row"
                            className={`row-clickable${isExpanded ? " row-expanded" : ""}`}
                            onClick={() => handleRowClick(s.studentId)}
                            aria-expanded={isExpanded}
                            aria-label={isExpanded ? t("dashboard.collapseRow") : t("dashboard.expandRow")}
                          >
                            <td role="gridcell" data-grid-cell className="col-mono">{s.studentId}</td>
                            <td role="gridcell" data-grid-cell className="student-row-name">{s.name}</td>
                            <td role="gridcell" data-grid-cell className="student-row-class col-hide-sm">{s.class}</td>
                            <td role="gridcell" data-grid-cell className="student-row-fee col-hide-sm">
                              <span style={{ fontVariantNumeric: "tabular-nums" }}>{s.feeAmount}</span>
                              <span style={{ marginLeft: "0.25rem", fontSize: "0.72rem", color: "var(--text-muted)", fontWeight: 600 }}>XLM</span>
                            </td>
                            <td role="gridcell" data-grid-cell className="col-hide-xs">
                              <span className={badge.cls}>{badge.label}</span>
                            </td>
                            <td role="gridcell" data-grid-cell>
                              <button
                                onClick={e => { e.stopPropagation(); handleEditStudent(s); }}
                                className="btn btn-sm btn-ghost"
                              >
                                {t("actions.edit")}
                              </button>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr key={`${s.studentId}-detail`} role="row" className="row-detail">
                              <td role="gridcell" data-grid-cell colSpan="6">
                                <div className="row-detail-grid" aria-label={t("dashboard.expandedDetails")}>
                                  <div className="row-detail-item">
                                    <span className="row-detail-label">{t("dashboard.colStudentId")}</span>
                                    <span className="row-detail-value col-mono">{s.studentId}</span>
                                  </div>
                                  <div className="row-detail-item">
                                    <span className="row-detail-label">{t("dashboard.colName")}</span>
                                    <span className="row-detail-value">{s.name}</span>
                                  </div>
                                  <div className="row-detail-item">
                                    <span className="row-detail-label">{t("dashboard.colClass")}</span>
                                    <span className="row-detail-value">{s.class}</span>
                                  </div>
                                  <div className="row-detail-item">
                                    <span className="row-detail-label">{t("dashboard.colFee")}</span>
                                    <span className="row-detail-value">{s.feeAmount} XLM</span>
                                  </div>
                                  <div className="row-detail-item">
                                    <span className="row-detail-label">{t("dashboard.colStatus")}</span>
                                    <span className="row-detail-value">
                                      <span className={badge.cls}>{badge.label}</span>
                                    </span>
                                  </div>
                                  {s.parentEmail && (
                                    <div className="row-detail-item">
                                      <span className="row-detail-label">{t("studentForm.parentEmail")}</span>
                                      <span className="row-detail-value">{s.parentEmail}</span>
                                    </div>
                                  )}
                                  {s.parentPhone && (
                                    <div className="row-detail-item">
                                      <span className="row-detail-label">{t("studentForm.parentPhone")}</span>
                                      <span className="row-detail-value">{s.parentPhone}</span>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                variant={(search || statusFilter !== "all" || classFilter) ? "filtered" : "onboarding"}
                title={(search || statusFilter !== "all" || classFilter)
                  ? tt("dashboard.emptyFiltersTitle", "No students match these filters")
                  : tt("dashboard.noStudentsYet", "No students yet")}
                description={(search || statusFilter !== "all" || classFilter)
                  ? tt("dashboard.emptyFilters", "Try clearing the filters to see all students.")
                  : tt("dashboard.importDescription", "Import your student list to get started.")}
                action={(search || statusFilter !== "all" || classFilter)
                  ? { label: tt("dashboard.clearFilters", "Clear filters"), onClick: () => { setSearch(""); setStatusFilter("all"); setClassFilter(""); } }
                  : {
                      label: importingStudents
                        ? tt("dashboard.importingStudents", "Importing students…")
                        : tt("dashboard.importStudents", "Import students (CSV)"),
                      onClick: () => importInputRef.current?.click(),
                    }}
              />
            )}
          </WidgetErrorBoundary>

          {/* Pagination */}
          {(pagination.prevCursor || pagination.nextCursor) && (
            <nav aria-label={t("dashboard.paginationAria")}>
              <button className="page-btn" disabled={studentsLoading || !pagination.prevCursor}
                onClick={() => fetchStudents(pagination.prevCursor, debouncedSearch, statusFilter, classFilter)}>
                {tt("actions.previousPage", "Previous page")}
              </button>
              <button className="page-btn" disabled={studentsLoading || !pagination.nextCursor}
                onClick={() => fetchStudents(pagination.nextCursor, debouncedSearch, statusFilter, classFilter)}>
                {tt("actions.nextPage", "Next page")}
              </button>
            </nav>
          )}
        </div>
      </div>

      {editingStudentData && (
        <StudentForm
          student={editingStudentData}
          onClose={handleCloseForm}
          onSave={handleSaveStudent}
          onOptimisticUpdate={handleOptimisticStudentUpdate}
          onRollback={handleOptimisticStudentRollback}
        />
      )}
    </>
  );
}

export default function DashboardPage() {
  return (
    <RequireAdmin>
      <Dashboard />
    </RequireAdmin>
  );
}
