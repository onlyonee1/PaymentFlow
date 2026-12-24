/**
 * ChartAccessibleSummary — issue #973
 *
 * Provides an accessible text summary and a "view as table" alternative
 * for SVG/canvas chart components. Renders:
 *  - A visually-styled summary panel showing headline figures as text
 *  - A toggle button to switch between chart and data table views
 *  - The data table itself (hidden unless toggled)
 *
 * Usage:
 *   <ChartAccessibleSummary
 *     title="Payment Volume Over Time"
 *     summary="Total volume: 1,250 XLM across 42 transactions"
 *     columns={["Date", "XLM Volume", "Transactions"]}
 *     rows={[["2024-01-01", "250 XLM", "8"], ...]}
 *   >
 *     <MySvgChart />
 *   </ChartAccessibleSummary>
 */
import { useState } from "react";

export default function ChartAccessibleSummary({
  title,
  summary,
  columns = [],
  rows = [],
  children,
}) {
  const [showTable, setShowTable] = useState(false);

  return (
    <div>
      {/* Accessible headline summary — always visible to all users */}
      {summary && (
        <p
          className="chart-a11y-summary"
          aria-live="polite"
          style={{
            fontSize: "0.8125rem",
            color: "var(--text-muted)",
            margin: "0 0 0.5rem",
            fontStyle: "italic",
          }}
        >
          {summary}
        </p>
      )}

      {/* Toggle button */}
      {columns.length > 0 && rows.length > 0 && (
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          aria-expanded={showTable}
          aria-controls={`chart-table-${title?.replace(/\s+/g, "-").toLowerCase()}`}
          className="btn btn-ghost btn-sm"
          style={{ marginBottom: "0.5rem", fontSize: "0.75rem" }}
        >
          {showTable ? "Show chart" : "View as table"}
        </button>
      )}

      {/* Chart (hidden when table view is active) */}
      <div aria-hidden={showTable} style={{ display: showTable ? "none" : undefined }}>
        {children}
      </div>

      {/* Data table (shown when toggled) */}
      {showTable && columns.length > 0 && rows.length > 0 && (
        <div
          id={`chart-table-${title?.replace(/\s+/g, "-").toLowerCase()}`}
          role="region"
          aria-label={`${title} data table`}
          style={{ overflowX: "auto" }}
        >
          <table className="data-table" style={{ width: "100%" }}>
            <caption
              style={{
                textAlign: "left",
                fontWeight: 600,
                marginBottom: "0.5rem",
                fontSize: "0.875rem",
                captionSide: "top",
              }}
            >
              {title}
            </caption>
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col} scope="col">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
