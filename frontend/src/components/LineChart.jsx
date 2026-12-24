/**
 * LineChart — issue #868 (reduced-motion compliance)
 *
 * Renders a polyline chart for payment volume over time.
 * When the user has `prefers-reduced-motion: reduce` set, all CSS transitions
 * and SVG animations are suppressed (handled by globals.css), and the
 * interactive hover tooltip is replaced by a static accessible data table so
 * the chart remains fully usable without motion.
 *
 * Props
 * ─────
 *  volumeData   — result of transformVolumeTrend()
 *  fiatCurrency — currency code string, e.g. "USD"
 *  period       — "daily" | "weekly" | "monthly"
 *  onSetPeriod  — (period: string) => void
 *  activePoint  — currently hovered data point (or null)
 *  onSetActivePoint — (point | null) => void
 *  titleId      — id attribute for the chart heading (aria-labelledby)
 */

import { useReducedMotion } from "../hooks/useReducedMotion";
import { IconTrendingUp } from "./Icons";

export function LineChart({
  volumeData,
  fiatCurrency = "USD",
  period,
  onSetPeriod,
  activePoint,
  onSetActivePoint,
  titleId,
}) {
  const reducedMotion = useReducedMotion();

  const emptyState = (
    <div className="empty-chart-state">
      <IconTrendingUp size={28} />
      <span>No payment volume data in selected range</span>
    </div>
  );

  if (volumeData.isEmpty) return emptyState;

  return (
    <div className="line-chart-wrap" data-testid="line-chart">
      {/* Period toggle */}
      <div style={{ display: "flex", gap: "0.35rem", marginBottom: "0.5rem" }}>
        {["daily", "weekly", "monthly"].map((p) => (
          <button
            key={p}
            onClick={() => onSetPeriod(p)}
            className={`btn btn-sm ${period === p ? "btn-primary" : "btn-ghost"}`}
            style={{ fontSize: "0.75rem", padding: "0.2rem 0.5rem" }}
          >
            {p.charAt(0).toUpperCase() + p.slice(1)}
          </button>
        ))}
      </div>

      {/* Legend */}
      <div className="legend" style={{ marginBottom: "0.5rem" }}>
        <div className="legend-item">
          <span className="legend-dot" style={{ background: "#4f46e5" }} />
          <span>Volume (XLM)</span>
        </div>
        <div className="legend-item">
          <span className="legend-dot" style={{ background: "#06b6d4" }} />
          <span>Fiat Eqv ({fiatCurrency})</span>
        </div>
      </div>

      {reducedMotion ? (
        /* Static table fallback — fully usable without hover/motion */
        <div className="chart-static-table" role="region" aria-label="Payment volume data table">
          <table style={{ width: "100%", fontSize: "0.8125rem", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left", paddingBottom: "0.4rem", color: "var(--text-muted)" }}>Date</th>
                <th style={{ textAlign: "right", paddingBottom: "0.4rem", color: "var(--text-muted)" }}>XLM</th>
                <th style={{ textAlign: "right", paddingBottom: "0.4rem", color: "var(--text-muted)" }}>{fiatCurrency}</th>
                <th style={{ textAlign: "right", paddingBottom: "0.4rem", color: "var(--text-muted)" }}>Txs</th>
              </tr>
            </thead>
            <tbody>
              {volumeData.items.map((pt, idx) => (
                <tr key={idx} style={{ borderTop: "1px solid var(--border, #e5e7eb)" }}>
                  <td style={{ padding: "0.3rem 0" }}>{pt.date}</td>
                  <td style={{ textAlign: "right" }}>{pt.xlm}</td>
                  <td style={{ textAlign: "right" }}>${pt.fiat}</td>
                  <td style={{ textAlign: "right" }}>{pt.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        /* Animated SVG chart */
        <div style={{ position: "relative", width: "100%", overflowX: "auto" }}>
          <svg
            viewBox="0 0 640 260"
            width="100%"
            height="260"
            style={{ display: "block" }}
            aria-label="Line chart of daily/weekly payment volume in XLM and USD equivalent"
            role="img"
            className="chart-svg"
          >
            <title>Payment Volume Trend</title>
            <desc>Shows volume trend over time in XLM and fiat currency</desc>

            {/* Horizontal grid lines */}
            {[0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = 260 - 45 - ratio * (260 - 90);
              return (
                <g key={ratio}>
                  <line x1="45" y1={y} x2="595" y2={y} stroke="var(--border, #e5e7eb)" strokeDasharray="3 3" />
                  <text x="40" y={y + 4} textAnchor="end" fontSize="10" fill="var(--text-muted, #6b7280)">
                    {(volumeData.maxAmount * ratio).toFixed(0)}
                  </text>
                </g>
              );
            })}

            {/* Area fill for XLM */}
            <path d={volumeData.areaXlm} fill="rgba(79, 70, 229, 0.12)" className="chart-area" />

            {/* XLM Polyline */}
            <polyline
              fill="none"
              stroke="#4f46e5"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={volumeData.pointsXlm}
              className="chart-line"
            />

            {/* Fiat Polyline */}
            <polyline
              fill="none"
              stroke="#06b6d4"
              strokeWidth="2"
              strokeDasharray="4 4"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={volumeData.pointsFiat}
              className="chart-line"
            />

            {/* Interactive Points */}
            {volumeData.items.map((pt, idx) => (
              <g key={idx}>
                <circle
                  cx={pt.x}
                  cy={pt.yXlm}
                  r="4.5"
                  fill="#4f46e5"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                  tabIndex={0}
                  role="button"
                  aria-label={`Date: ${pt.date}, XLM: ${pt.xlm}, Fiat: $${pt.fiat}`}
                  onMouseEnter={() => onSetActivePoint(pt)}
                  onFocus={() => onSetActivePoint(pt)}
                  onMouseLeave={() => onSetActivePoint(null)}
                  onBlur={() => onSetActivePoint(null)}
                  style={{ cursor: "pointer", outline: "none" }}
                  className="chart-point"
                />
                {idx % Math.ceil(volumeData.items.length / 6) === 0 && (
                  <text
                    x={pt.x}
                    y="245"
                    textAnchor="middle"
                    fontSize="10"
                    fill="var(--text-muted, #6b7280)"
                  >
                    {pt.date.slice(5)}
                  </text>
                )}
              </g>
            ))}
          </svg>

          {activePoint && (
            <div
              className="chart-tooltip"
              style={{
                position: "absolute",
                left: Math.min(activePoint.x, 500),
                top: 10,
                background: "rgba(17, 24, 39, 0.9)",
                color: "#fff",
                padding: "0.4rem 0.6rem",
                borderRadius: "6px",
                fontSize: "0.75rem",
                pointerEvents: "none",
                zIndex: 10,
              }}
            >
              <div><strong>{activePoint.date}</strong></div>
              <div>XLM: {activePoint.xlm} ({activePoint.count} txs)</div>
              <div>USD Eqv: ${activePoint.fiat}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default LineChart;
