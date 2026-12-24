import { useState, useEffect, useCallback, useId } from "react";
import { useTranslation } from "react-i18next";
import PageHero from "../components/PageHero";
import RequireAdmin from "../components/RequireAdmin";
import {
  IconAlertTriangle,
  IconDownload,
  IconPrinter,
  IconCalendar,
} from "../components/Icons";
import { LineChart } from "../components/LineChart";
import { DonutChart } from "../components/DonutChart";
import { BarChart } from "../components/BarChart";
import {
  transformVolumeTrend,
  transformCategorySplit,
  transformClassComparison,
  formatChartCsv,
} from "../utils/chartTransforms";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api";

export default function AnalyticsPage() {
  const { t } = useTranslation();
  const [summary, setSummary] = useState(null);
  const [volumeTrendRaw, setVolumeTrendRaw] = useState([]);
  const [classCompletionRaw, setClassCompletionRaw] = useState([]);
  const [categorySplitRaw, setCategorySplitRaw] = useState([]);
  const [period, setPeriod] = useState("daily");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [fiatRate, setFiatRate] = useState(0.12);
  const [fiatCurrency] = useState("USD");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activePoint, setActivePoint] = useState(null);

  const lineChartId = useId();
  const pieChartId = useId();
  const barChartId = useId();

  // Preset Date Filter Helpers
  const handlePreset = useCallback((days) => {
    if (days === 0) {
      setStartDate("");
      setEndDate("");
      return;
    }
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - days);
    setStartDate(start.toISOString().slice(0, 10));
    setEndDate(end.toISOString().slice(0, 10));
  }, []);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      const queryStr = params.toString() ? `?${params.toString()}` : "";

      const [summaryRes, trendRes, classRes, catRes, rateRes] = await Promise.allSettled([
        fetch(`${API_BASE}/analytics/summary${queryStr}`).then((r) => r.json()),
        fetch(`${API_BASE}/analytics/volume-trend?period=${period}${startDate ? `&startDate=${startDate}` : ""}${endDate ? `&endDate=${endDate}` : ""}`).then((r) => r.json()),
        fetch(`${API_BASE}/analytics/class-completion${queryStr}`).then((r) => r.json()),
        fetch(`${API_BASE}/analytics/category-split${queryStr}`).then((r) => r.json()),
        fetch(`${API_BASE}/payments/rates`).then((r) => r.json()),
      ]);

      if (summaryRes.status === "fulfilled" && summaryRes.value?.summary) {
        setSummary(summaryRes.value.summary);
      }
      if (trendRes.status === "fulfilled" && trendRes.value?.data) {
        setVolumeTrendRaw(trendRes.value.data);
      }
      if (classRes.status === "fulfilled" && classRes.value?.data) {
        setClassCompletionRaw(classRes.value.data);
      }
      if (catRes.status === "fulfilled" && catRes.value?.data) {
        setCategorySplitRaw(catRes.value.data);
      } else {
        // Fallback default category distribution if empty
        setCategorySplitRaw([
          { category: "Tuition", totalAmount: summary?.totalProcessed ? summary.totalProcessed * 0.7 : 0 },
          { category: "Development", totalAmount: summary?.totalProcessed ? summary.totalProcessed * 0.15 : 0 },
          { category: "Transport", totalAmount: summary?.totalProcessed ? summary.totalProcessed * 0.1 : 0 },
          { category: "Lab & Library", totalAmount: summary?.totalProcessed ? summary.totalProcessed * 0.05 : 0 },
        ]);
      }

      if (rateRes.status === "fulfilled") {
        const rate = rateRes.value?.rates?.USD || rateRes.value?.USD || 0.12;
        setFiatRate(rate);
      }
    } catch (err) {
      setError(err.message || "Failed to load financial analytics");
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate, summary?.totalProcessed]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Transformed Chart Data
  const volumeData = transformVolumeTrend(volumeTrendRaw, fiatRate, 640, 260, 45);
  const categoryData = transformCategorySplit(categorySplitRaw, 130, 130, 95, 55);
  const classData = transformClassComparison(classCompletionRaw);

  // CSV Export Handler
  function handleExportCsv() {
    const csvContent = formatChartCsv({
      volumeData: volumeData.items,
      categoryData: categoryData.items,
      classData: classData.items,
      startDate,
      endDate,
      fiatCurrency,
    });

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `school-finance-analytics-${startDate || "all"}-to-${endDate || "present"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Print PDF Handler
  function handlePrintPdf() {
    if (typeof window !== "undefined") {
      window.print();
    }
  }

  return (
    <RequireAdmin>
      <div className="analytics-container">
        <style jsx>{`
          .analytics-container {
            max-width: 1200px;
            margin: 0 auto;
            padding: 1.5rem 1rem 3rem;
          }
          .toolbar-card {
            background: var(--bg-surface, #ffffff);
            border: 1px solid var(--border, #e5e7eb);
            border-radius: var(--radius-md, 12px);
            padding: 1rem 1.25rem;
            margin-bottom: 1.5rem;
            display: flex;
            flex-wrap: wrap;
            gap: 1rem;
            justify-content: space-between;
            align-items: center;
          }
          .filter-group {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 0.5rem;
          }
          .preset-btn {
            padding: 0.35rem 0.75rem;
            border-radius: 6px;
            font-size: 0.8125rem;
            font-weight: 500;
            cursor: pointer;
            border: 1px solid var(--border, #d1d5db);
            background: var(--bg-surface, #ffffff);
            color: var(--text, #111827);
            transition: all 0.15s ease;
          }
          .preset-btn:hover {
            background: var(--bg-subtle, #f3f4f6);
          }
          .preset-btn.active {
            background: var(--color-primary, #4f46e5);
            color: #ffffff;
            border-color: var(--color-primary, #4f46e5);
          }
          .action-group {
            display: flex;
            align-items: center;
            gap: 0.5rem;
          }
          .kpi-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 1rem;
            margin-bottom: 1.5rem;
          }
          .kpi-card {
            background: var(--bg-surface, #ffffff);
            border: 1px solid var(--border, #e5e7eb);
            border-radius: var(--radius-md, 12px);
            padding: 1.25rem;
          }
          .kpi-label {
            font-size: 0.8125rem;
            color: var(--text-muted, #6b7280);
            margin-bottom: 0.35rem;
            font-weight: 500;
          }
          .kpi-value {
            font-size: 1.75rem;
            font-weight: 700;
            color: var(--text, #111827);
          }
          .charts-main-grid {
            display: grid;
            grid-template-columns: 2fr 1.2fr;
            gap: 1.5rem;
            margin-bottom: 1.5rem;
          }
          @media (max-width: 900px) {
            .charts-main-grid {
              grid-template-columns: 1fr;
            }
          }
          .chart-panel {
            background: var(--bg-surface, #ffffff);
            border: 1px solid var(--border, #e5e7eb);
            border-radius: var(--radius-md, 12px);
            padding: 1.25rem;
            display: flex;
            flex-direction: column;
          }
          .chart-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 1rem;
          }
          .chart-title {
            font-size: 1rem;
            font-weight: 600;
            color: var(--text, #111827);
            display: flex;
            align-items: center;
            gap: 0.5rem;
          }
          .legend {
            display: flex;
            flex-wrap: wrap;
            gap: 0.75rem;
            font-size: 0.75rem;
            color: var(--text-muted, #4b5563);
          }
          .legend-item {
            display: flex;
            align-items: center;
            gap: 0.35rem;
          }
          .legend-dot {
            width: 10px;
            height: 10px;
            border-radius: 50%;
          }
          .empty-chart-state {
            height: 220px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            color: var(--text-muted, #9ca3af);
            font-size: 0.875rem;
            gap: 0.5rem;
          }
          .sr-only {
            position: absolute;
            width: 1px;
            height: 1px;
            padding: 0;
            margin: -1px;
            overflow: hidden;
            clip: rect(0, 0, 0, 0);
            white-space: nowrap;
            border-width: 0;
          }
          @media print {
            .toolbar-card, .btn {
              display: none !important;
            }
            .chart-panel {
              break-inside: avoid;
              border: 1px solid #ccc !important;
              margin-bottom: 2rem;
            }
          }
        `}</style>

        <PageHero
          eyebrow={t("analytics.eyebrow", "Finance Overview")}
          title={t("analytics.title", "School Finance Analytics")}
          subtitle={t("analytics.subtitle", "Interactive visual trends, revenue breakdowns, and collection rates")}
        />

        {error && (
          <div role="alert" className="alert alert-danger" style={{ marginBottom: "1.5rem" }}>
            <IconAlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* ── Toolbar: Date Range Filter & Exports ──────────────────────────── */}
        <div className="toolbar-card" role="region" aria-label="Analytics Filters and Controls">
          <div className="filter-group">
            <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-muted)" }}>
              <IconCalendar size={14} style={{ display: "inline", marginRight: "4px" }} />
              {t("dateRangePicker.dateRange", "Date Range:")}
            </span>
            <button
              className={`preset-btn ${!startDate && !endDate ? "active" : ""}`}
              onClick={() => handlePreset(0)}
            >
              All time
            </button>
            <button
              className="preset-btn"
              onClick={() => handlePreset(7)}
            >
              Last 7 d
            </button>
            <button
              className="preset-btn"
              onClick={() => handlePreset(30)}
            >
              Last 30 d
            </button>
            <input
              type="date"
              aria-label="Start date"
              className="form-control"
              style={{ fontSize: "0.8125rem", padding: "0.25rem 0.5rem" }}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            <span style={{ color: "var(--text-muted)" }}>–</span>
            <input
              type="date"
              aria-label="End date"
              className="form-control"
              style={{ fontSize: "0.8125rem", padding: "0.25rem 0.5rem" }}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          <div className="action-group">
            <button
              className="btn btn-sm btn-ghost"
              onClick={handleExportCsv}
              aria-label="Export chart data to CSV"
            >
              <IconDownload size={14} />
              CSV Export
            </button>
            <button
              className="btn btn-sm btn-primary"
              onClick={handlePrintPdf}
              aria-label="Print or save PDF report"
            >
              <IconPrinter size={14} />
              Print / PDF
            </button>
          </div>
        </div>

        {/* ── Top-level Metric Cards ────────────────────────────────────────── */}
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">{t("analytics.totalProcessed", "Total Revenue Collected")}</div>
            <div className="kpi-value" style={{ color: "var(--color-primary, #4f46e5)" }}>
              {(summary?.totalProcessed || 0).toLocaleString()} <span style={{ fontSize: "1rem" }}>XLM</span>
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "4px" }}>
              ≈ ${((summary?.totalProcessed || 0) * fiatRate).toFixed(2)} USD
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">{t("analytics.totalOutstanding", "Total Outstanding Balance")}</div>
            <div className="kpi-value" style={{ color: "var(--danger, #ef4444)" }}>
              {(summary?.totalOutstanding || 0).toLocaleString()} <span style={{ fontSize: "1rem" }}>XLM</span>
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "4px" }}>
              Uncollected across all grades
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">{t("analytics.completionRate", "Collection Rate")}</div>
            <div className="kpi-value" style={{ color: "var(--success, #10b981)" }}>
              {(summary?.completionRate || 0).toFixed(1)}%
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "4px" }}>
              {summary?.paidStudents || 0} of {summary?.totalStudents || 0} students fully paid
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">{t("analytics.txCount", "Verified Payments")}</div>
            <div className="kpi-value">
              {summary?.transactionCount || 0}
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "4px" }}>
              Avg: {(summary?.averagePayment || 0).toFixed(1)} XLM / payment
            </div>
          </div>
        </div>

        {/* ── Main Chart Section: Line Chart & Donut Chart ──────────────────── */}
        <div className="charts-main-grid">
          {/* 1. Line Chart: Volume Trend (XLM & Fiat) */}
          <div className="chart-panel" role="region" aria-labelledby={lineChartId}>
            <div className="chart-header">
              <h2 id={lineChartId} className="chart-title">
                Payment Volume Over Time
              </h2>
            </div>
            <LineChart
              volumeData={volumeData}
              fiatCurrency={fiatCurrency}
              period={period}
              onSetPeriod={setPeriod}
              activePoint={activePoint}
              onSetActivePoint={setActivePoint}
              titleId={lineChartId}
            />
          </div>

          {/* 2. Donut/Pie Chart: Revenue Split by Fee Category */}
          <div className="chart-panel" role="region" aria-labelledby={pieChartId}>
            <div className="chart-header">
              <h2 id={pieChartId} className="chart-title">
                Revenue by Fee Category
              </h2>
            </div>
            <DonutChart categoryData={categoryData} titleId={pieChartId} />
          </div>
        </div>

        {/* ── Bar Chart: Outstanding vs Collected per Class / Grade ─────────── */}
        <div className="chart-panel" role="region" aria-labelledby={barChartId}>
          <div className="chart-header">
            <h2 id={barChartId} className="chart-title">
              Collected vs Outstanding by Grade / Class
            </h2>
          </div>
          <BarChart classData={classData} titleId={barChartId} />
        </div>
      </div>
    </RequireAdmin>
  );
}

export default RequireAdmin(Analytics);

const API_BASE = process.env.REACT_APP_API_BASE || '/api';

function Analytics() {
  const { t } = useTranslation();
  const [summary, setSummary] = useState(null);
  const [volumeTrend, setVolumeTrend] = useState([]);
  const [classCompletion, setClassCompletion] = useState([]);
  const [unpaidCohorts, setUnpaidCohorts] = useState([]);
  const [period, setPeriod] = useState('daily');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Issue #254 — abort in-flight analytics fetch calls when the component
  // unmounts to prevent stale responses from landing after navigation.
  const { signal } = useAbortController();

  const loadAnalyticsData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [summaryRes, trendRes, classRes, cohortRes] = await Promise.allSettled([
        fetch(`${API_BASE}/analytics/summary`, { signal }).then(r => r.json()),
        fetch(`${API_BASE}/analytics/volume-trend?period=${period}`, { signal }).then(r => r.json()),
        fetch(`${API_BASE}/analytics/class-completion`, { signal }).then(r => r.json()),
        fetch(`${API_BASE}/analytics/unpaid-cohorts`, { signal }).then(r => r.json()),
      ]);

      if (summaryRes.status === 'fulfilled') setSummary(summaryRes.value.summary);
      if (trendRes.status === 'fulfilled') setVolumeTrend(trendRes.value.data || []);
      if (classRes.status === 'fulfilled') setClassCompletion(classRes.value.data || []);
      if (cohortRes.status === 'fulfilled') setUnpaidCohorts(cohortRes.value.data || []);
    } catch (err) {
      // Silently ignore requests cancelled on unmount or navigation.
      if (err?.name === 'AbortError') return;
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [period, signal]);

  useEffect(() => {
    loadAnalyticsData();
  }, [loadAnalyticsData]);

  if (loading) {
    return (
      <>
        <PageHero eyebrow={t("analytics.eyebrow")} title={t("analytics.title")} subtitle={t("analytics.subtitle")} />
        <div className="page-wrap" role="status" aria-live="polite" aria-busy="true" aria-label="Loading...">
          <div className="stat-grid" aria-hidden="true">{[0, 1, 2, 3].map((index) => <SkeletonStatCard key={index} />)}</div>
          <SkeletonDetailCard rows={4} />
          <SkeletonDetailCard rows={3} />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHero
        eyebrow={t("analytics.eyebrow")}
        title={t("analytics.title")}
        subtitle={t("analytics.subtitle")}
      />

      <div className="page-wrap">
        {error && (
          <div role="alert" className="alert alert-danger" style={{ marginBottom: "1rem" }}>
            <IconAlertTriangle size={15} />
            <span>{error}</span>
          </div>
        )}

        {/* ── Summary Stats ─────────────────────────────────────────────── */}
        {summary && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem", marginBottom: "2rem" }}>
            <div className="card">
              <div className="card-body" style={{ textAlign: "center" }}>
                <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: "0.5rem" }}>
                  {t("analytics.totalStudents")}
                </div>
                <div style={{ fontSize: "2rem", fontWeight: "bold" }}>{summary.totalStudents}</div>
              </div>
            </div>
            <div className="card">
              <div className="card-body" style={{ textAlign: "center" }}>
                <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: "0.5rem" }}>
                  {t("analytics.paidStudents")}
                </div>
                <div style={{ fontSize: "2rem", fontWeight: "bold", color: "var(--success)" }}>
                  {summary.paidStudents}
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                  ({summary.completionRate?.toFixed(1)}%)
                </div>
              </div>
            </div>
            <div className="card">
              <div className="card-body" style={{ textAlign: "center" }}>
                <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: "0.5rem" }}>
                  {t("analytics.totalOutstanding")}
                </div>
                <div style={{ fontSize: "2rem", fontWeight: "bold", color: "var(--danger)" }}>
                  {summary.totalOutstanding?.toFixed(2)} XLM
                </div>
              </div>
            </div>
            <div className="card">
              <div className="card-body" style={{ textAlign: "center" }}>
                <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: "0.5rem" }}>
                  {t("analytics.avgPayment")}
                </div>
                <div style={{ fontSize: "2rem", fontWeight: "bold" }}>
                  {summary.averagePayment?.toFixed(2)} XLM
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Volume Trend ──────────────────────────────────────────────── */}
        <div className="card" style={{ marginBottom: "2rem" }}>
          <div className="card-header">
            <div className="card-title">{t("analytics.volumeTrend")}</div>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              {['daily', 'weekly', 'monthly'].map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={period === p ? "btn btn-sm btn-primary" : "btn btn-sm btn-ghost"}
                  style={{ fontSize: "0.75rem" }}
                >
                  {t(`analytics.period.${p}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="card-body">
            {volumeTrend.length > 0 ? (
              <div style={{ overflowX: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">{t("analytics.date")}</th>
                      <th scope="col">{t("analytics.totalAmount")}</th>
                      <th scope="col">{t("analytics.transactionCount")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {volumeTrend.map((row) => (
                      <tr key={row.date}>
                        <td>{row.date}</td>
                        <td>{row.totalAmount?.toFixed(2)} XLM</td>
                        <td>{row.paymentCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState variant="payments" title={t("analytics.noData")} />
            )}
          </div>
        </div>

        {/* ── Class Payment Completion ──────────────────────────────────── */}
        <div className="card" style={{ marginBottom: "2rem" }}>
          <div className="card-header">
            <div className="card-title">{t("analytics.classCompletion")}</div>
          </div>
          <div className="card-body">
            {classCompletion.length > 0 ? (
              <div style={{ overflowX: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">{t("analytics.class")}</th>
                      <th scope="col">{t("analytics.total")}</th>
                      <th scope="col">{t("analytics.paid")}</th>
                      <th scope="col">{t("analytics.unpaid")}</th>
                      <th scope="col">{t("analytics.completionRate")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classCompletion.map((row) => (
                      <tr key={row.class}>
                        <td>{row.class}</td>
                        <td>{row.total}</td>
                        <td style={{ color: "var(--success)" }}>{row.paid}</td>
                        <td style={{ color: "var(--danger)" }}>{row.unpaid}</td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                            <div style={{ flex: 1, height: "8px", background: "var(--border)", borderRadius: "4px", overflow: "hidden" }}>
                              <div style={{
                                height: "100%",
                                width: `${row.completionRate || 0}%`,
                                background: row.completionRate > 75 ? "var(--success)" : row.completionRate > 50 ? "var(--warning)" : "var(--danger)",
                              }} />
                            </div>
                            <span style={{ fontSize: "0.875rem", minWidth: "3rem" }}>
                              {row.completionRate?.toFixed(0)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState variant="payments" title={t("analytics.noData")} />
            )}
          </div>
        </div>

        {/* ── Top Unpaid Cohorts ────────────────────────────────────────── */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t("analytics.topUnpaidCohorts")}</div>
          </div>
          <div className="card-body">
            {unpaidCohorts.length > 0 ? (
              <div style={{ overflowX: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">{t("analytics.class")}</th>
                      <th scope="col">{t("analytics.unpaidCount")}</th>
                      <th scope="col">{t("analytics.totalOutstandingAmount")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unpaidCohorts.map((row) => (
                      <tr key={row.class}>
                        <td>{row.class}</td>
                        <td>{row.unpaidCount}</td>
                        <td>{row.totalOutstanding?.toFixed(2)} XLM</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState variant="payments" title={t("analytics.noUnpaid")} />
            )}
          </div>
        </div>
      </div>
    </>
  );
}

export default RequireAdmin(Analytics);
