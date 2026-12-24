/**
 * LoadingSpinner — shared inline spinner for button/action loading states.
 * Issue #974: unified loading vocabulary.
 *
 * Use for:
 *  - Button loading states (triggered user actions)
 *  - Small isolated refresh indicators
 *
 * Do NOT use for initial page/data loads — use Skeleton components instead.
 */
import { useMemo } from "react";

export default function LoadingSpinner({ size = 16, label = "Loading…", className = "" }) {
  const reducedMotion = useMemo(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  return (
    <span
      role="status"
      aria-label={label}
      className={className}
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}
    >
      {reducedMotion ? (
        <span style={{ fontSize: size * 0.75, color: "currentColor" }}>…</span>
      ) : (
        <span
          aria-hidden="true"
          style={{
            display: "inline-block",
            width: size,
            height: size,
            border: "2px solid currentColor",
            borderTopColor: "transparent",
            borderRadius: "50%",
            animation: "lsp-spin 0.7s linear infinite",
            flexShrink: 0,
          }}
        />
      )}
      <style>{`@keyframes lsp-spin { to { transform: rotate(360deg); } }`}</style>
    </span>
  );
}
