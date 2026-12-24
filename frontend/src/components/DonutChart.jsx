/**
 * DonutChart — issue #868 (reduced-motion compliance)
 *
 * Renders a donut/pie chart for revenue breakdown by fee category.
 * When the user has `prefers-reduced-motion: reduce` set, all CSS transitions
 * and SVG slice hover effects are suppressed (globals.css), and the chart
 * renders a static bar-based breakdown so the information remains accessible
 * without any animated interaction.
 *
 * Props
 * ─────
 *  categoryData — result of transformCategorySplit()
 *  titleId      — id attribute for the chart heading (aria-labelledby)
 */

import { useReducedMotion } from "../hooks/useReducedMotion";
import { IconPieChart } from "./Icons";

export function DonutChart({ categoryData, titleId }) {
  const reducedMotion = useReducedMotion();

  if (categoryData.isEmpty) {
    return (
      <div className="empty-chart-state">
        <IconPieChart size={28} />
        <span>No fee category payments recorded</span>
      </div>
    );
  }

  return (
    <div className="donut-chart-wrap" data-testid="donut-chart">
      {reducedMotion ? (
        /* Static stacked bar fallback */
        <div className="chart-static-breakdown" role="region" aria-label="Revenue breakdown by fee category">
          {categoryData.items.map((cat, idx) => (
            <div
              key={idx}
              style={{ marginBottom: "0.6rem" }}
              aria-label={`${cat.category}: ${cat.amount.toLocaleString()} XLM (${cat.percent}%)`}
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8125rem", marginBottom: "0.2rem" }}>
                <span style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <span
                    style={{
                      display: "inline-block",
                      width: 12,
                      height: 12,
                      borderRadius: "50%",
                      background: cat.color,
                      flexShrink: 0,
                    }}
                  />
                  {cat.category}
                </span>
                <span style={{ fontWeight: 600 }}>{cat.amount.toLocaleString()} XLM ({cat.percent}%)</span>
              </div>
              <div
                style={{
                  height: 8,
                  background: "var(--border, #e5e7eb)",
                  borderRadius: 4,
                  overflow: "hidden",
                }}
                role="presentation"
              >
                <div
                  style={{
                    height: "100%",
                    width: `${cat.percent}%`,
                    background: cat.color,
                    borderRadius: 4,
                  }}
                />
              </div>
            </div>
          ))}
          <div style={{ marginTop: "0.75rem", fontSize: "0.8125rem", color: "var(--text-muted)", fontWeight: 600 }}>
            Total: {categoryData.totalAmount.toLocaleString()} XLM
          </div>
        </div>
      ) : (
        /* Animated SVG donut chart */
        <div className="donut-chart-svg-wrap">
          <svg
            viewBox="0 0 260 260"
            width="100%"
            height="210"
            aria-label="Donut chart showing revenue breakdown across fee categories"
            role="img"
            className="chart-svg"
          >
            <title>Revenue by Category</title>
            {categoryData.items.map((slice, idx) => (
              <path
                key={idx}
                d={slice.path}
                fill={slice.color}
                stroke="var(--bg-surface, #ffffff)"
                strokeWidth="2"
                tabIndex={0}
                role="button"
                aria-label={`${slice.category}: ${slice.amount} XLM (${slice.percent}%)`}
                style={{ cursor: "pointer", transition: "opacity 0.15s ease" }}
                className="chart-slice"
              >
                <title>{`${slice.category}: ${slice.amount} XLM (${slice.percent}%)`}</title>
              </path>
            ))}
            <text x="130" y="125" textAnchor="middle" fontSize="11" fill="var(--text-muted, #6b7280)">
              Total
            </text>
            <text x="130" y="145" textAnchor="middle" fontSize="15" fontWeight="bold" fill="var(--text, #111827)">
              {categoryData.totalAmount.toLocaleString()}
            </text>
          </svg>

          <div className="legend" style={{ marginTop: "0.75rem", flexDirection: "column", gap: "0.4rem" }}>
            {categoryData.items.map((cat, idx) => (
              <div key={idx} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.8125rem" }}>
                <div className="legend-item">
                  <span className="legend-dot" style={{ background: cat.color }} />
                  <span>{cat.category}</span>
                </div>
                <span style={{ fontWeight: 600 }}>
                  {cat.amount.toLocaleString()} XLM ({cat.percent}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default DonutChart;
