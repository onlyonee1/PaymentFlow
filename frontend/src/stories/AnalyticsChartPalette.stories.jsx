import { GRIDLINE_COLORS, seriesVisual } from "../utils/chartTransforms";

export default {
  title: "Analytics/Chart palette",
  parameters: {
    chromatic: { viewports: [375, 1280] },
  },
};

function DarkChartPalette() {
  const series = Array.from({ length: 8 }, (_, index) => {
    const visual = seriesVisual("dark", index);
    const points = [0, 1, 2, 3, 4].map((point) => ({
      x: 50 + point * 105,
      y: 205 - ((point * (index + 2) + index * 9) % 135),
    }));
    return { visual, points };
  });

  return (
    <div style={{ background: "#111827", color: "#e5e7eb", padding: 24, width: "min(100%, 620px)" }}>
      <h2 style={{ margin: "0 0 16px", fontSize: 18 }}>Payment volume by series</h2>
      <svg viewBox="0 0 520 240" width="100%" role="img" aria-label="Dark chart palette preview">
        {[55, 100, 145, 190].map((y) => (
          <line key={y} x1="30" y1={y} x2="500" y2={y} stroke={GRIDLINE_COLORS.dark} strokeDasharray="3 3" />
        ))}
        {series.map(({ visual, points }, index) => (
          <g key={index}>
            <polyline
              points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
              fill="none"
              stroke={visual.color}
              strokeWidth="2"
              strokeDasharray={visual.strokeDasharray}
            />
            {points.map(({ x, y }, pointIndex) => (
              visual.marker === "circle" ? (
                <circle key={pointIndex} cx={x} cy={y} r="3" fill={visual.color} />
              ) : visual.marker === "square" ? (
                <rect key={pointIndex} x={x - 3} y={y - 3} width="6" height="6" fill={visual.color} />
              ) : (
                <path key={pointIndex} d={`M ${x} ${y - 4} L ${x - 4} ${y + 3} L ${x + 4} ${y + 3} Z`} fill={visual.color} />
              )
            ))}
          </g>
        ))}
      </svg>
    </div>
  );
}

export const DarkMode = {
  render: () => <DarkChartPalette />,
  parameters: { backgrounds: { default: "dark" } },
};
