import { useCallback, useEffect, useRef, useState } from "react";
import { getReport } from "../services/api";
import { getReportCsvUrl } from "../services/api";
import { getErrorMessage } from "../utils/errorMessages";
import { isRetryable } from "../utils/retryClassification";
import {
  IconCalendar, IconDownload, IconBarChart, IconAlertTriangle,
  IconCheck, IconTrendingUp, IconClock,
} from "./Icons";
import PageHero, { StatCard } from "./PageHero";
import DateRangePicker from "./DateRangePicker";
import EmptyState, { StandaloneEmptyState } from "./EmptyState";
import { useTranslation } from "react-i18next";
import { useReportExport } from "../hooks/useReportExport";
import { REPORT_PRESET_STATUS, useReportFilterPresets } from "../hooks/useReportFilterPresets";
import {
  EMPTY_REPORT_FILTERS,
  REPORT_FILTER_KEYS,
  describeReportFilters,
  reportFiltersToParams,
} from "../utils/reportFilterPresets";
import { SkeletonDetailCard } from "./Skeleton";
import { formatTimestamp, DISPLAY_MODE } from "../utils/dateTime";
import useGridCellNavigation from "../hooks/useGridCellNavigation";

/** Large date ranges are exported through the async report queue. */
const LARGE_REPORT_THRESHOLD_DAYS = 30;

/** Preset status kinds → translated message keys. */
const PRESET_STATUS_KEYS = {
  [REPORT_PRESET_STATUS.SAVED]: "reports.presetSaved",
  [REPORT_PRESET_STATUS.UPDATED]: "reports.presetUpdated",
  [REPORT_PRESET_STATUS.DELETED]: "reports.presetDeleted",
  [REPORT_PRESET_STATUS.APPLIED]: "reports.presetApplied",
  [REPORT_PRESET_STATUS.NAME_REQUIRED]: "reports.presetNameRequired",
  [REPORT_PRESET_STATUS.SELECT_REQUIRED]: "reports.presetSelectRequired",
  [REPORT_PRESET_STATUS.UNAVAILABLE]: "reports.presetUnavailable",
  [REPORT_PRESET_STATUS.STORAGE_UNAVAILABLE]: "reports.presetsUnavailable",
  [REPORT_PRESET_STATUS.STORAGE_WRITE_FAILED]: "reports.presetSaveFailed",
};

/**
 * Render a preset feedback message. `t()` interpolates {{name}} in the real
 * i18n setup; test stubs return the bare key, so the preset name is appended
 * separately in that case to keep the status readable.
 */
function presetStatusText(status, t) {
  const key = PRESET_STATUS_KEYS[status?.type];
  if (!key) return "";
  const template = t(key);
  const substituted = template.replace("{{name}}", status.presetName || "").trim();
  if (status.presetName && substituted === template) {
    return `${template} ${status.presetName}`.trim();
  }
  return substituted;
}

function formatUtc(isoString) {
  const result = formatTimestamp(isoString, { mode: DISPLAY_MODE.UTC });
  return result.label ? `${result.formatted} ${result.label}` : result.formatted;
}

export default function ReportDownload() {
  const { t } = useTranslation();
  const { addJob, completeJob, failJob } = useReportExport();

  // ── Report filters ───────────────────────────────────────────────────────
  const [filters, setFilters] = useState(EMPTY_REPORT_FILTERS);
  const { startDate, endDate, className, studentId, paymentStatus } = filters;

  const setFilter = useCallback((key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }, []);

  const setAllFilters = useCallback((nextFilters) => {
    setFilters({ ...EMPTY_REPORT_FILTERS, ...nextFilters });
  }, []);

  const clearFilters = useCallback(() => {
    setFilters({ ...EMPTY_REPORT_FILTERS });
  }, []);

  const hasActiveFilters = REPORT_FILTER_KEYS.some((key) => filters[key]);

  // ── Report state ─────────────────────────────────────────────────────────
  const [report, setReport]       = useState(null);
  const [error, setError]         = useState("");
  const [errorRetryable, setErrorRetryable] = useState(false);
  const [errorOperation, setErrorOperation] = useState(null);
  const [loading, setLoading]     = useState(false);
  const [csvLoading, setCsvLoading] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState("");
  const [reportHistory, setReportHistory] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const downloadAbortRef = useRef(null);

  // ── Saved filter presets (issue #1034) ───────────────────────────────────
  const [presetName, setPresetName] = useState("");
  const {
    presets,
    storageAvailable,
    selectedId,
    setSelectedId,
    selectedPreset,
    appliedPreset,
    appliedPresetModified,
    status: presetStatus,
    clearStatus: clearPresetStatus,
    savePreset,
    applyPreset,
    updateSelectedPreset,
    deleteSelectedPreset,
    clearAppliedPreset,
  } = useReportFilterPresets({
    filters,
    onApply: setAllFilters,
  });

  const presetStatusMessage = presetStatusText(presetStatus, t);

  useEffect(() => {
    loadReportHistory().finally(() => setHistoryLoaded(true));
    // Presets hydrate themselves from localStorage inside the hook, so they
    // survive navigation away from /reports and full page reloads.
  }, []);

  async function loadReportHistory() {
    try {
      const storedHistory = localStorage.getItem("reportHistory");
      if (storedHistory) {
        setReportHistory(JSON.parse(storedHistory));
      }
    } catch (err) {
      console.error("Failed to load report history:", err);
    }
  }

  function saveReportToHistory(reportData, params) {
    const newEntry = {
      id: Date.now(),
      timestamp: new Date().toISOString(),
      params,
      summary: {
        totalAmount: reportData.summary.totalAmount,
        paymentCount: reportData.summary.paymentCount,
      },
    };
    const updated = [newEntry, ...reportHistory.slice(0, 9)];
    setReportHistory(updated);
    try {
      localStorage.setItem("reportHistory", JSON.stringify(updated));
    } catch (err) {
      console.error("Failed to persist report history:", err);
    }
  }

  async function handleGenerate(e) {
    e?.preventDefault();
    setError(""); setReport(null); setLoading(true);
    setErrorRetryable(false);
    setErrorOperation(null);
    try {
      const params = reportFiltersToParams(filters);
      const { data } = await getReport(params);
      setReport(data);
      saveReportToHistory(data, params);
    } catch (err) {
      setErrorRetryable(isRetryable(err));
      setErrorOperation("report");
      setError(
        getErrorMessage(err.response?.data?.code, err.response?.data?.error) ||
        t("reports.failedGenerate")
      );
    } finally {
      setLoading(false);
    }
  }

  function buildCsvArtifact() {
    const params = reportFiltersToParams(filters);
    const csvParams = { ...params, format: "csv" };
    const label = startDate && endDate
      ? `Report ${startDate} → ${endDate}`
      : className
      ? `Report — ${className}`
      : "Report export";
    const filename = startDate && endDate
      ? `report-${startDate}_to_${endDate}.csv`
      : "report-all-time.csv";
    return {
      reportUrl: getReportCsvUrl(csvParams),
      fallbackFilename: filename,
      label,
      days: startDate && endDate
        ? Math.ceil((new Date(endDate) - new Date(startDate)) / 86400000) + 1
        : Number.POSITIVE_INFINITY,
    };
  }

  async function handleCsv() {
    const { reportUrl, fallbackFilename, label, days } = buildCsvArtifact();
    const jobId = addJob({ label });

    setCsvLoading(true);
    setDownloadStatus(t("reports.preparingCsv"));
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    try {
      // Ranges at or beyond the async threshold are exported through the
      // report queue; smaller ones stream straight from the reports route.
      const requestUrl = days >= LARGE_REPORT_THRESHOLD_DAYS
        ? `${reportUrl}&async=true`
        : reportUrl;
      const response = await fetch(requestUrl, {
        credentials: "include",
        signal: controller.signal,
      });
      if (!response.ok) {
        throw Object.assign(new Error(t("reports.downloadError")), {
          response: { status: response.status },
        });
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);

      // Notify the persistent export tray that the file is ready.
      completeJob({ id: jobId, blobUrl, filename: fallbackFilename });

      // Trigger the download immediately for users already on this page.
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fallbackFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      setDownloadStatus("");
    } catch (err) {
      failJob({ id: jobId, error: err.message || t("reports.failedCsvUnknown") });
      setError(t("reports.failedCsvPrefix") + (err.message || t("reports.failedCsvUnknown")));
      setDownloadStatus("");
    } finally {
      downloadAbortRef.current = null;
      setCsvLoading(false);
    }
  }

  function cancelCsvDownload() {
    downloadAbortRef.current?.abort();
  }

  // ── Preset handlers ──────────────────────────────────────────────────────
  function handleSavePreset() {
    const saved = savePreset(presetName, filters);
    if (saved) setPresetName("");
  }

  function handlePresetSelect(event) {
    const nextId = event.target.value;
    setSelectedId(nextId);
    // Selecting a preset restores its filters immediately; the explicit
    // "Apply" button re-applies the same preset on demand.
    if (nextId) applyPreset(nextId);
    else clearPresetStatus();
  }

  function handleClearAll() {
    clearFilters();
    setPresetName("");
    clearAppliedPreset();
    setReport(null);
    clearPresetStatus();
  }

  const TABLE_COLS = [
    { key: "date",               label: "reports.colDate" },
    { key: "totalAmount",        label: "reports.colAmountXlm" },
    { key: "paymentCount",       label: "reports.colPayments" },
    { key: "validCount",         label: "status.validation.valid", color: "var(--success-text)" },
    { key: "overpaidCount",      label: "status.validation.overpaid", color: "var(--warning-text)" },
    { key: "underpaidCount",     label: "status.validation.underpaid", color: "var(--danger-text)" },
    { key: "uniqueStudentCount", label: "reports.colStudents" },
  ];

  const historyGridProps = useGridCellNavigation();
  const classGridProps = useGridCellNavigation();
  const dailyGridProps = useGridCellNavigation();

  const renderHistoryTable = (spreadProps) => (
    <div className="card" style={{ marginBottom: "1.5rem" }}>
      <div className="card-header">
        <div className="card-title">{t("reports.historyTitle")}</div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table
          {...spreadProps}
          role="grid"
          aria-label={t("reports.historyTitle")}
          aria-colcount={5}
          aria-rowcount={reportHistory.length + 1}
          className="data-table"
          style={{ fontSize: "0.875rem" }}
        >
          <thead>
            <tr role="row">
              <th role="columnheader" data-grid-cell>{t("reports.colGenerated")}</th>
              <th role="columnheader" data-grid-cell>{t("reports.colTotal")}</th>
              <th role="columnheader" data-grid-cell>{t("reports.colPayments")}</th>
              <th role="columnheader" data-grid-cell>{t("reports.colFilters")}</th>
              <th role="columnheader" data-grid-cell></th>
            </tr>
          </thead>
          <tbody>
            {reportHistory.map(entry => (
              <tr key={entry.id} role="row">
                <td role="gridcell" data-grid-cell style={{ whiteSpace: "nowrap" }}>
                  {formatUtc(entry.timestamp)}
                </td>
                <td role="gridcell" data-grid-cell>{entry.summary.totalAmount} XLM</td>
                <td role="gridcell" data-grid-cell>{entry.summary.paymentCount}</td>
                <td role="gridcell" data-grid-cell style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                  {describeReportFilters(entry.params, t("reports.none"))}
                </td>
                <td role="gridcell" data-grid-cell>
                  <button
                    onClick={() => setAllFilters(entry.params)}
                    className="btn btn-ghost btn-sm"
                    style={{ padding: "0.25rem 0.5rem" }}
                  >
                    {t("reports.rerun")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="page-wrap">
      <PageHero
        eyebrow={t("reports.eyebrow")}
        title={t("reports.title")}
        subtitle={t("reports.subtitle")}
      />

      {/* Filter form */}
      <div className="card" id="report-filters" style={{ marginBottom: "1.5rem" }}>
        <div className="card-header">
          <div className="card-title" style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <IconCalendar size={16} /> {t("reports.filtersTitle")}
          </div>
        </div>
        <div className="card-body">
          {/*
           * Date filters — rendered by the shared <DateRangePicker>:
           *   Start Date → a type="date" input bound to filters.startDate
           *   End Date   → a type="date" input bound to filters.endDate
           * The picker also owns the timezone selector and quick range presets.
           */}
          <form onSubmit={handleGenerate} style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="form-group" style={{ marginBottom: 0, minWidth: "340px", flex: "1 1 340px" }}>
              <DateRangePicker
                startDate={startDate}
                endDate={endDate}
                onChange={({ startDate: start, endDate: end }) => {
                  setFilters((prev) => ({ ...prev, startDate: start, endDate: end }));
                }}
              />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="report-filter-class">{t("reports.classOptional")}</label>
              <input
                id="report-filter-class"
                type="text"
                className="form-input"
                style={{ width: "auto" }}
                placeholder={t("reports.classPlaceholder")}
                value={className}
                onChange={e => setFilter("className", e.target.value)}
              />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="report-filter-student">{t("reports.studentIdOptional")}</label>
              <input
                id="report-filter-student"
                type="text"
                className="form-input"
                style={{ width: "auto" }}
                placeholder={t("reports.studentIdPlaceholder")}
                value={studentId}
                onChange={e => setFilter("studentId", e.target.value)}
              />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="report-filter-status">{t("reports.paymentStatusOptional")}</label>
              <select
                id="report-filter-status"
                className="form-input"
                style={{ width: "auto" }}
                value={paymentStatus}
                onChange={e => setFilter("paymentStatus", e.target.value)}
              >
                <option value="">{t("reports.all")}</option>
                <option value="valid">{t("status.validation.valid")}</option>
                <option value="overpaid">{t("status.validation.overpaid")}</option>
                <option value="underpaid">{t("status.validation.underpaid")}</option>
                <option value="confirmed">{t("status.payment.CONFIRMED")}</option>
                <option value="pending">{t("status.payment.PENDING")}</option>
              </select>
            </div>
            <button type="submit" disabled={loading} className="btn btn-primary" style={{ alignSelf: "flex-end" }}>
              {loading ? t("reports.generating") || "Generating…" : t("reports.generateReport")}
            </button>
            {hasActiveFilters && !loading && (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ alignSelf: "flex-end" }}
                onClick={handleClearAll}
              >
                {t("reports.clearAll")}
              </button>
            )}
          </form>

          {/* Saved filter presets — issue #1034 */}
          <div
            className="report-preset-row"
            style={{
              marginTop: "1.25rem",
              paddingTop: "1.25rem",
              borderTop: "1px solid var(--border)",
              display: "flex",
              gap: "0.75rem",
              flexWrap: "wrap",
              alignItems: "flex-end",
            }}
          >
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="report-preset-name">{t("reports.presetNameLabel")}</label>
              <input
                id="report-preset-name"
                data-testid="report-preset-name"
                type="text"
                className="form-input"
                style={{ width: "220px" }}
                placeholder={t("reports.presetNamePlaceholder")}
                value={presetName}
                onChange={e => setPresetName(e.target.value)}
              />
            </div>
            <button
              type="button"
              data-testid="report-preset-save"
              className="btn btn-primary btn-sm"
              onClick={handleSavePreset}
            >
              {t("reports.savePreset")}
            </button>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="report-preset-select">{t("reports.savedPresetsLabel")}</label>
              <select
                id="report-preset-select"
                data-testid="report-preset-select"
                className="form-input"
                style={{ width: "220px" }}
                value={selectedId}
                onChange={handlePresetSelect}
                aria-label={t("reports.savedPresetsLabel")}
              >
                <option value="">
                  {presets.length > 0 ? t("reports.selectPreset") : t("reports.noPresets")}
                </option>
                {presets.map(preset => (
                  <option key={preset.id} value={preset.id}>{preset.name}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              data-testid="report-preset-apply"
              className="btn btn-ghost btn-sm"
              disabled={!selectedPreset}
              onClick={() => applyPreset(selectedId)}
            >
              {t("reports.applyPreset")}
            </button>
            <button
              type="button"
              data-testid="report-preset-update"
              className="btn btn-ghost btn-sm"
              disabled={!selectedPreset}
              onClick={() => updateSelectedPreset(filters)}
            >
              {t("reports.updatePreset")}
            </button>
            <button
              type="button"
              data-testid="report-preset-delete"
              className="btn btn-ghost btn-sm"
              disabled={!selectedPreset}
              onClick={deleteSelectedPreset}
            >
              {t("reports.deletePreset")}
            </button>
          </div>

          {/* Preset feedback — announced to screen-reader users */}
          {(presetStatusMessage || appliedPreset || !storageAvailable) && (
            <div
              role="status"
              aria-live="polite"
              data-testid="report-preset-status"
              style={{
                marginTop: "0.75rem",
                display: "flex",
                gap: "0.75rem",
                alignItems: "center",
                flexWrap: "wrap",
                fontSize: "0.8125rem",
                color: "var(--text-muted)",
              }}
            >
              {presetStatusMessage && <span>{presetStatusMessage}</span>}
              {appliedPreset && (
                <span
                  data-testid="report-applied-preset"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                    padding: "0.15rem 0.55rem",
                    borderRadius: "999px",
                    border: "1px solid var(--border)",
                    color: "var(--success-text)",
                  }}
                >
                  <IconCheck size={12} />
                  {t("reports.appliedPresetLabel")}: {appliedPreset.name}
                  {appliedPresetModified ? ` (${t("reports.presetModified")})` : ""}
                </span>
              )}
              {!storageAvailable && (
                <span style={{ color: "var(--warning-text)" }}>{t("reports.presetsUnavailable")}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {error && (
        <div
          className="alert alert-danger"
          role="alert"
          style={{ marginBottom: "1.5rem", display: "flex", alignItems: "center", gap: "0.625rem", flexWrap: "wrap" }}
        >
          <IconAlertTriangle size={16} aria-hidden="true" />
          <span style={{ flex: 1, minWidth: 0 }}>{error}</span>
          {errorRetryable && (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => (errorOperation === "csv" ? handleCsv() : handleGenerate())}
            >
              {t("actions.retry")}
            </button>
          )}
        </div>
      )}

      {loading && !report && (
        <div role="status" aria-live="polite" aria-busy="true" aria-label="Loading..." style={{ marginBottom: "1.5rem" }}>
          <div className="stat-grid" style={{ marginBottom: "1rem" }}>
            {[0, 1, 2, 3].map((index) => <StatCard key={index} label=" " value=" " />)}
          </div>
          <SkeletonDetailCard rows={5} />
        </div>
      )}

      {!report && !error && !loading && historyLoaded && reportHistory.length === 0 && (
        <div className="card">
          <StandaloneEmptyState
            variant="reports"
            title={t("reports.emptyTitle")}
            description={t("reports.emptyDescription")}
            action={{
              label: t("reports.generateReport"),
              onClick: () => handleGenerate(),
            }}
          />
        </div>
      )}

      {reportHistory.length > 0 && (showHistory || !report) && !loading && (
        renderHistoryTable(historyGridProps)
      )}

      {report && (
        <>
          {/* Period info */}
          <div style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "1rem",
            flexWrap: "wrap",
            gap: "0.5rem",
          }}>
            <p style={{ fontSize: "0.8125rem", color: "var(--text-muted)" }}>
              {t("reports.period")} <strong>{report.period.startDate || t("reports.allTime")}</strong>
              {" → "}
              <strong>{report.period.endDate || t("reports.allTime")}</strong>
              &nbsp;·&nbsp;{t("reports.generatedAt", { date: formatUtc(report.generatedAt) })}
            </p>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
              <button
                onClick={handleCsv}
                disabled={csvLoading}
                className="btn btn-ghost btn-sm"
                style={{ display: "flex", alignItems: "center", gap: "0.375rem" }}
              >
                {csvLoading ? (
                  <>
                    <div style={{
                      width: "14px",
                      height: "14px",
                      border: "2px solid var(--text-muted)",
                      borderTop: "2px solid var(--text-default)",
                      borderRadius: "50%",
                      animation: "reportSpin 0.8s linear infinite",
                    }} />
                    <span>{t("reports.downloading")}</span>
                  </>
                ) : (
                  <>
                    <IconDownload size={14} /> {t("reports.downloadCsv") || "Download CSV"}
                  </>
                )}
              </button>
              {csvLoading && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={cancelCsvDownload}>
                  {t("actions.cancel")}
                </button>
              )}
              {reportHistory.length > 0 && (
                <button
                  onClick={() => setShowHistory(!showHistory)}
                  className="btn btn-ghost btn-sm"
                  style={{ display: "flex", alignItems: "center", gap: "0.375rem" }}
                >
                  <IconClock size={14} /> {t("reports.history", { count: reportHistory.length })}
                </button>
              )}
            </div>
          </div>

          {downloadStatus && (
            <p role="status" aria-live="polite" aria-busy={csvLoading} style={{ marginTop: "-0.75rem", marginBottom: "1rem", color: "var(--text-muted)", fontSize: "0.8125rem" }}>
              {downloadStatus}
            </p>
          )}

          {showHistory && reportHistory.length > 0 && (
            renderHistoryTable(historyGridProps)
          )}

          <style>{`
            @keyframes reportSpin {
              to { transform: rotate(360deg); }
            }
          `}</style>

          {/* Summary stats */}
          <div className="stat-grid" style={{ marginBottom: "1.5rem" }}>
            <StatCard label={t("reports.statTotalCollected")} value={report.summary.totalAmount} sub="XLM" Icon={IconTrendingUp} color="violet" />
            <StatCard label={t("reports.statTotalPayments")}  value={report.summary.paymentCount}                            Icon={IconBarChart}  color="cyan" />
            <StatCard label={t("status.validation.valid")}    value={report.summary.validCount}                              Icon={IconCheck}     color="green" />
            <StatCard label={t("status.validation.overpaid")} value={report.summary.overpaidCount}                           Icon={IconAlertTriangle} color="amber" />
            <StatCard label={t("status.validation.underpaid")} value={report.summary.underpaidCount}                        Icon={IconAlertTriangle} color="rose" />
            <StatCard label={t("reports.statPaidStudents")}   value={report.summary.fullyPaidStudentCount}                   Icon={IconCheck}     color="indigo" />
          </div>

          {/* By-class breakdown (if available) */}
          {report.byClass && report.byClass.length > 0 && (
            <div className="card" style={{ marginBottom: "1.5rem" }}>
              <div className="card-header">
                <div className="card-title">{t("reports.byClass")}</div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table {...classGridProps} role="grid" aria-label={t("reports.byClass")} aria-colcount={7} aria-rowcount={report.byClass.length + 1} className="data-table" style={{ fontSize: "0.875rem" }}>
                  <thead>
                    <tr role="row">
                      <th role="columnheader" data-grid-cell>{t("reports.colClass")}</th>
                      <th role="columnheader" data-grid-cell>{t("reports.colTotalXlm")}</th>
                      <th role="columnheader" data-grid-cell>{t("reports.colPayments")}</th>
                      <th role="columnheader" data-grid-cell>{t("status.validation.valid")}</th>
                      <th role="columnheader" data-grid-cell>{t("status.validation.overpaid")}</th>
                      <th role="columnheader" data-grid-cell>{t("status.validation.underpaid")}</th>
                      <th role="columnheader" data-grid-cell>{t("reports.colStudents")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byClass.map(row => (
                      <tr key={row.className} role="row">
                        <td role="gridcell" data-grid-cell style={{ fontWeight: 500 }}>{row.className}</td>
                        <td role="gridcell" data-grid-cell style={{ fontVariantNumeric: "tabular-nums" }}>{row.totalAmount}</td>
                        <td role="gridcell" data-grid-cell>{row.paymentCount}</td>
                        <td role="gridcell" data-grid-cell style={{ color: "var(--success-text)", fontWeight: 600 }}>{row.validCount}</td>
                        <td role="gridcell" data-grid-cell style={{ color: "var(--warning-text)", fontWeight: 600 }}>{row.overpaidCount}</td>
                        <td role="gridcell" data-grid-cell style={{ color: "var(--danger-text)", fontWeight: 600 }}>{row.underpaidCount}</td>
                        <td role="gridcell" data-grid-cell>{row.uniqueStudentCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Daily breakdown table */}
          {report.byDate && report.byDate.length > 0 ? (
            <div className="card">
              <div className="card-header">
                <div className="card-title">{t("reports.dailyBreakdown")}</div>
                <span style={{ fontSize: "0.8125rem", color: "var(--text-muted)" }}>
                  {t("reports.days", { count: report.byDate.length })}
                </span>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table {...dailyGridProps} role="grid" aria-label={t("reports.dailyBreakdown")} aria-colcount={TABLE_COLS.length} aria-rowcount={report.byDate.length + 1} className="data-table">
                  <thead>
                    <tr role="row">
                      {TABLE_COLS.map(col => (
                        <th key={col.key} role="columnheader" data-grid-cell scope="col">{t(col.label)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.byDate.map(row => (
                      <tr key={row.date} role="row">
                        <td role="gridcell" data-grid-cell style={{ whiteSpace: "nowrap", fontWeight: 500 }}>{row.date}</td>
                        <td role="gridcell" data-grid-cell style={{ fontVariantNumeric: "tabular-nums" }}>{row.totalAmount}</td>
                        <td role="gridcell" data-grid-cell>{row.paymentCount}</td>
                        <td role="gridcell" data-grid-cell style={{ color: "var(--success-text)", fontWeight: 600 }}>{row.validCount}</td>
                        <td role="gridcell" data-grid-cell style={{ color: "var(--warning-text)", fontWeight: 600 }}>{row.overpaidCount}</td>
                        <td role="gridcell" data-grid-cell style={{ color: "var(--danger-text)", fontWeight: 600 }}>{row.underpaidCount}</td>
                        <td role="gridcell" data-grid-cell>{row.uniqueStudentCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="card">
              <StandaloneEmptyState
                variant={hasActiveFilters ? "filtered" : "empty"}
                title={hasActiveFilters
                  ? t("reports.noPaymentsInPeriod")
                  : t("reports.noPaymentsYet", "No payments recorded yet")}
                description={hasActiveFilters
                  ? t("reports.tryAdjustingFilters", "Try adjusting your date range or clearing filters.")
                  : t("reports.noPaymentsYetDesc", "Payment data will appear here once transactions are recorded.")}
                action={hasActiveFilters ? { label: t("reports.clearAll"), onClick: handleClearAll } : undefined}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Re-export the preset helpers alongside the component so callers (and tests)
 * can exercise the exact save/apply/update/delete logic the Reports page uses.
 */
export {
  EMPTY_REPORT_FILTERS,
  REPORT_FILTER_KEYS,
  describeReportFilters,
  reportFiltersToParams,
};
