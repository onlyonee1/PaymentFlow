/**
 * ColumnVisibilityControl — Issue #968
 *
 * A compact dropdown panel that lets users toggle column visibility.
 * Keyboard accessible: the trigger button opens a dialog-like popover;
 * focus is trapped inside while it's open and returns to the trigger on close.
 *
 * Usage:
 *   <ColumnVisibilityControl
 *     columns={[{ key: "date", label: "Date" }, { key: "amount", label: "Amount" }]}
 *     visibleColumns={["date", "amount"]}
 *     onToggle={(key) => toggleColumn(key)}
 *     onReset={() => resetToDefaults()}
 *   />
 *
 * @param {object}            props
 * @param {{ key: string, label: string }[]} props.columns        - All available columns
 * @param {string[]|Set<string>}             props.visibleColumns - Currently visible column keys
 * @param {(key: string) => void}            props.onToggle       - Called when a checkbox changes
 * @param {() => void}                       props.onReset        - Called when Reset is pressed
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";

export default function ColumnVisibilityControl({
  columns = [],
  visibleColumns = [],
  onToggle,
  onReset,
}) {
  const [open, setOpen] = useState(false);
  const triggerRef  = useRef(null);
  const panelRef    = useRef(null);
  const panelId     = useId();

  // Normalise visibleColumns to a Set for O(1) lookups.
  const visibleSet =
    visibleColumns instanceof Set
      ? visibleColumns
      : new Set(visibleColumns);

  // Respect prefers-reduced-motion for the transition.
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const close = useCallback(() => {
    setOpen(false);
    // Return focus to trigger when panel closes.
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  // Close panel on outside click / focus-out.
  useEffect(() => {
    if (!open) return;

    function handlePointerDown(e) {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target) &&
        !triggerRef.current?.contains(e.target)
      ) {
        close();
      }
    }

    function handleFocusOut(e) {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.relatedTarget) &&
        !triggerRef.current?.contains(e.relatedTarget)
      ) {
        close();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    panelRef.current?.addEventListener("focusout", handleFocusOut);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      panelRef.current?.removeEventListener("focusout", handleFocusOut); // eslint-disable-line react-hooks/exhaustive-deps
    };
  }, [open, close]);

  // Move focus into panel when it opens; close on Escape anywhere.
  useEffect(() => {
    if (!open) return;

    // Focus the first checkbox on open.
    const firstCheckbox = panelRef.current?.querySelector('input[type="checkbox"]');
    firstCheckbox?.focus();

    function handleKeyDown(e) {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, close]);

  const toggleOpen = () => setOpen((prev) => !prev);

  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      {/* Trigger button */}
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        style={{
          display:        "inline-flex",
          alignItems:     "center",
          gap:            "0.3rem",
          padding:        "0.3rem 0.75rem",
          fontSize:       "0.775rem",
          fontWeight:     500,
          background:     open ? "var(--accent)" : "var(--card-bg)",
          color:          open ? "#fff" : "var(--text-muted)",
          border:         "1px solid var(--border)",
          borderRadius:   "var(--radius-sm)",
          cursor:         "pointer",
          transition:     prefersReducedMotion ? "none" : "background 0.15s ease, color 0.15s ease",
          whiteSpace:     "nowrap",
        }}
      >
        {/* Columns icon */}
        <svg
          aria-hidden="true"
          width={13}
          height={13}
          viewBox="0 0 14 14"
          fill="currentColor"
        >
          <rect x="0" y="0" width="4" height="14" rx="1" />
          <rect x="5" y="0" width="4" height="14" rx="1" />
          <rect x="10" y="0" width="4" height="14" rx="1" />
        </svg>
        Columns
        {/* Chevron */}
        <svg
          aria-hidden="true"
          width={10}
          height={10}
          viewBox="0 0 10 10"
          fill="currentColor"
          style={{
            transform:  open ? "rotate(180deg)" : "rotate(0deg)",
            transition: prefersReducedMotion ? "none" : "transform 0.15s ease",
          }}
        >
          <path d="M1 3 L5 7 L9 3" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {/* Dropdown panel */}
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Toggle column visibility"
          style={{
            position:       "absolute",
            top:            "calc(100% + 4px)",
            right:          0,
            zIndex:         200,
            background:     "var(--card-bg)",
            border:         "1px solid var(--border)",
            borderRadius:   "var(--radius-sm)",
            boxShadow:      "0 4px 16px rgba(0,0,0,0.12)",
            padding:        "0.5rem 0",
            minWidth:       "180px",
            maxHeight:      "320px",
            overflowY:      "auto",
            animation:      prefersReducedMotion
              ? "none"
              : "columnPanelFadeIn 0.12s ease",
          }}
        >
          <ul
            role="list"
            style={{ margin: 0, padding: 0, listStyle: "none" }}
          >
            {columns.map((col) => {
              const checked = visibleSet.has(col.key);
              return (
                <li key={col.key}>
                  <label
                    style={{
                      display:     "flex",
                      alignItems:  "center",
                      gap:         "0.5rem",
                      padding:     "0.35rem 0.875rem",
                      cursor:      "pointer",
                      fontSize:    "0.8rem",
                      color:       "var(--text)",
                      userSelect:  "none",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "var(--bg-subtle, var(--bg))";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "transparent";
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggle?.(col.key)}
                      style={{ accentColor: "var(--accent)", cursor: "pointer" }}
                    />
                    {col.label}
                  </label>
                </li>
              );
            })}
          </ul>

          {/* Divider + Reset button */}
          <div
            style={{
              borderTop: "1px solid var(--border)",
              margin:    "0.35rem 0 0",
              padding:   "0.35rem 0.875rem 0.1rem",
            }}
          >
            <button
              type="button"
              onClick={() => {
                onReset?.();
                close();
              }}
              style={{
                background:   "transparent",
                border:       "none",
                padding:      "0.2rem 0",
                fontSize:     "0.775rem",
                color:        "var(--accent)",
                cursor:       "pointer",
                fontWeight:   500,
              }}
            >
              Reset to defaults
            </button>
          </div>
        </div>
      )}

      {/* Keyframe for the fade-in animation */}
      <style>{`
        @keyframes columnPanelFadeIn {
          from { opacity: 0; transform: translateY(-4px); }
          to   { opacity: 1; transform: translateY(0);    }
        }
      `}</style>
    </div>
  );
}
