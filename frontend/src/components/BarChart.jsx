/**
 * BarChart — issue #868 (reduced-motion compliance)
 *
 * Renders a grouped bar chart comparing collected vs outstanding fees per
 * school class / grade.
 * When the user has `prefers-reduced-motion: reduce` set, all CSS transitions
 * and SVG hover animations are suppressed (globals.css), and the chart
 * renders a static data table so the information remains accessible without
 * any animated interaction.
 *
 * Props
 * ─────
 *  classData — result of transformClassComparison()
 *  titleId   — id attribute for the chart heading (aria-labelledby)
 */

import { useReducedMotion } from "../hooks/useReducedMotion";
import { IconBarChart2 } from "./Icons";

export function BarChart({ classData, titleId }) {
  const reducedMotion = useReducedMotion();

  if (classData.isEmpty) {
    return (
      <div className="empty-chart-state">
        <IconBarChart2 size={28} />
        <span>No class breakdown data available</span>
      </div>
    );
  }

  return (
    <div className="bar-chart-wrap" data-testid="bar-chart">
      {/* Legend always visible */}
      <div className="legend" style={{ marginBottom: "0.75rem" }}>
        <div className="legend-item">
          <span className="legend-dot" style={{ background: "#10b981" }} />
          <span>Collected (Paid)</span>
        </div>
        <div className="legend-item">
          <span className="legend-dot" style={{ background: "#f59e0b" }} />
          <span>Outstanding (Unpaid)</span>
        </div>
      </div>

      {reducedMotion ? (
        /* Static table fallback */
        <div className="chart-static-table" role="region" aria-label="Collected vs outstanding fees by class">
          <table style={{ width: "100%", fontSize: "0.8125rem", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left", paddingBottom: "0.4rem", color: "var(--text-muted)" }}>Class</th>
                <th style={{ textAlign: "right", paddingBottom: "0.4rem", color: "var(--text-muted)" }}>
                  <span style={{ color: "#10b981" }}>■</span> Collected
                </th>
                <th style={{ textAlign: "right", paddingBottom: "0.4rem", color: "var(--text-muted)" }}>
                  <span style={{ color: "#f59e0b" }}>■</span> Outstanding
                </th>
                <th style={{ textAlign: "right", paddingBottom: "0.4rem", color: "var(--text-muted)" }}>Rate</th>
              </tr>
            </thead>
            <tbody>
              {classData.items.map((c, idx) => (
                <tr key={idx} style={{ borderTop: "1px solid var(--border, #e5e7eb)" }}>
                  <td style={{ padding: "0.3rem 0", fontWeight: 500 }}>{c.className}</td>
                  <td style={{ textAlign: "right" }}>{c.collected.toLocaleString()}</td>
                  <td style={{ textAlign: "right" }}>{c.outstanding.toLocaleString()}</td>
                  <td style={{ textAlign: "right" }}>{c.rate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        /* Animated SVG bar chart */
        <div style={{ width: "100%", overflowX: "auto" }}>
          <svg
            viewBox={`0 0 ${Math.max(classData.items.length * 90, 600)} 240`}
            width="100%"
            height="240"
            role="img"
            aria-label="Bar chart comparing collected fees vs outstanding balances across school classes"
            className="chart-svg"
          >
            <title>Collected vs Outstanding per Class</title>
            {/* Baseline */}
            <line
              x1="30"
              y1="200"
              x2={Math.max(classData.items.length * 90, 600) - 20}
              y2="200"
              stroke="var(--border, #e5e7eb)"
            />

            {classData.items.map((c, idx) => {
              const x = 50 + idx * 85;
              const barWidth = 24;
              const collectedH = (c.collected / classData.maxVal) * 160;
              const outstandingH = (c.outstanding / classData.maxVal) * 160;

              return (
                <g key={idx}>
                  {/* Collected Bar */}
                  <rect
                    x={x}
                    y={200 - collectedH}
                    width={barWidth}
                    height={collectedH}
                    fill="#10b981"
                    rx="3"
                    tabIndex={0}
                    role="button"
                    aria-label={`${c.className} Collected: ${c.collected}`}
                    className="chart-bar"
                  >
                    <title>{`${c.className} Collected: ${c.collected}`}</title>
                  </rect>

                  {/* Outstanding Bar */}
                  <rect
                    x={x + barWidth + 4}
                    y={200 - outstandingH}
                    width={barWidth}
                    height={outstandingH}
                    fill="#f59e0b"
                    rx="3"
                    tabIndex={0}
                    role="button"
                    aria-label={`${c.className} Outstanding: ${c.outstanding}`}
                    className="chart-bar"
                  >
                    <title>{`${c.className} Outstanding: ${c.outstanding}`}</title>
                  </rect>

                  {/* Class Label */}
                  <text
                    x={x + barWidth}
                    y="220"
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="500"
                    fill="var(--text, #111827)"
                  >
                    {c.className}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

export default BarChart;
