/**
 * DeterminateProgress — shared progress bar for operations with known completion.
 * Issue #974: unified loading vocabulary.
 *
 * Use for:
 *  - File/CSV uploads
 *  - Multi-step batch operations
 *  - Any operation where percent complete is known
 *
 * Do NOT use for indeterminate waits — use Skeleton or LoadingSpinner.
 */
export default function DeterminateProgress({
  value = 0,
  max = 100,
  label,
  showPercent = true,
  className = "",
}) {
  const pct = Math.min(100, Math.max(0, Math.round((value / max) * 100)));

  return (
    <div className={className}>
      {label && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginBottom: "0.25rem",
            fontSize: "0.8125rem",
            color: "var(--text-muted)",
          }}
        >
          <span>{label}</span>
          {showPercent && <span aria-hidden="true">{pct}%</span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label || `${pct}% complete`}
        style={{
          height: 8,
          background: "var(--border, #e2e8f0)",
          borderRadius: 4,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${pct}%`,
            background: "var(--accent, #059669)",
            borderRadius: 4,
            transition: "width 0.2s ease",
          }}
        />
      </div>
    </div>
  );
}
