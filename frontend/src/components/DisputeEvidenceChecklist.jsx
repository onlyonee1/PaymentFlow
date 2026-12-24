import { useState, useEffect } from "react";
import { IconAlertTriangle } from "./Icons";

/**
 * getDeadlineInfo — calculates how much time remains before the 14-day
 * evidence submission window closes.
 *
 * @param {string|Date} createdAt — dispute creation timestamp
 * @returns {{ expired: boolean, daysLeft: number, hoursLeft: number, urgent: boolean }}
 */
export function getDeadlineInfo(createdAt) {
  const created = new Date(createdAt);
  const deadline = new Date(created.getTime() + 14 * 24 * 60 * 60 * 1000);
  const now = new Date();
  const msRemaining = deadline - now;

  if (msRemaining <= 0) {
    return { expired: true, daysLeft: 0, hoursLeft: 0, urgent: true };
  }

  const daysLeft = Math.floor(msRemaining / (24 * 60 * 60 * 1000));
  const hoursLeft = Math.floor((msRemaining % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  return { expired: false, daysLeft, hoursLeft, urgent: daysLeft < 2 };
}

/**
 * buildEvidenceItems — derives the initial evidence checklist from a dispute object.
 *
 * @param {object} dispute
 * @returns {Array<{ id: string, label: string, required: boolean, complete: boolean }>}
 */
export function buildEvidenceItems(dispute) {
  return [
    {
      id: "reason",
      label: "Dispute reason",
      required: true,
      complete: !!(dispute.reason && dispute.reason.trim()),
    },
    {
      id: "txDetails",
      label: "Payment transaction details",
      required: true,
      complete: !!(dispute.txHash),
    },
    {
      id: "supporting",
      label: "Supporting documentation",
      required: false,
      complete: !!(dispute.evidenceItems && dispute.evidenceItems.length > 0),
    },
  ];
}

/**
 * DisputeEvidenceChecklist — shows required and optional evidence items for a
 * dispute, tracks completion state, displays a 14-day submission deadline
 * countdown, and lets the user attach document links.
 *
 * Props:
 *   dispute            {object}   — dispute object from the API
 *   onEvidenceUpdate   {function} — called with updated evidenceItems array
 */
export default function DisputeEvidenceChecklist({ dispute, onEvidenceUpdate }) {
  const [items, setItems] = useState(() => buildEvidenceItems(dispute));
  const [newLink, setNewLink] = useState("");
  const [deadlineInfo, setDeadlineInfo] = useState(() =>
    getDeadlineInfo(dispute.createdAt)
  );

  // Recalculate deadline every minute so the countdown stays live.
  useEffect(() => {
    const id = setInterval(() => {
      setDeadlineInfo(getDeadlineInfo(dispute.createdAt));
    }, 60_000);
    return () => clearInterval(id);
  }, [dispute.createdAt]);

  // Sync required items whenever the dispute prop changes (e.g. after a save).
  useEffect(() => {
    setItems((prev) => {
      const updated = prev.map((item) => {
        if (item.id === "reason") {
          return { ...item, complete: !!(dispute.reason && dispute.reason.trim()) };
        }
        if (item.id === "txDetails") {
          return { ...item, complete: !!(dispute.txHash) };
        }
        return item;
      });
      return updated;
    });
  }, [dispute.reason, dispute.txHash]);

  function handleAddLink(e) {
    e.preventDefault();
    const trimmed = newLink.trim();
    if (!trimmed) return;

    setItems((prev) => {
      const updated = prev.map((item) => {
        if (item.id === "supporting") {
          const links = item.links ? [...item.links, trimmed] : [trimmed];
          return { ...item, complete: true, links };
        }
        return item;
      });
      onEvidenceUpdate && onEvidenceUpdate(updated);
      return updated;
    });
    setNewLink("");
  }

  const { expired, daysLeft, hoursLeft, urgent } = deadlineInfo;

  let deadlineColor = "var(--text-muted)";
  if (expired) deadlineColor = "var(--danger, #ef4444)";
  else if (urgent) deadlineColor = "var(--warning, #f59e0b)";

  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: "1rem 1.125rem",
        marginBottom: "1rem",
        background: "rgba(255,255,255,0.02)",
      }}
    >
      {/* Header */}
      <div
        style={{
          fontSize: "0.75rem",
          fontWeight: 700,
          textTransform: "uppercase",
          letterSpacing: "0.07em",
          color: "var(--text-muted)",
          marginBottom: "0.75rem",
        }}
      >
        Evidence Checklist
      </div>

      {/* Evidence items */}
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "1rem" }}>
        {items.map((item) => (
          <div
            key={item.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.625rem",
              fontSize: "0.875rem",
            }}
          >
            {/* Checkbox indicator */}
            <span
              aria-hidden="true"
              style={{
                width: 18,
                height: 18,
                borderRadius: 4,
                border: `1.5px solid ${item.complete ? "var(--primary, #3b82f6)" : "var(--border)"}`,
                background: item.complete ? "var(--primary, #3b82f6)" : "transparent",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                color: "#fff",
                fontSize: "0.7rem",
                fontWeight: 700,
              }}
            >
              {item.complete ? "✓" : ""}
            </span>

            {/* Label */}
            <span
              style={{
                flex: 1,
                color: item.complete ? "var(--text)" : "var(--text-muted)",
              }}
            >
              {item.label}
            </span>

            {/* Required / optional badge */}
            <span
              style={{
                fontSize: "0.7rem",
                padding: "0.1rem 0.4rem",
                borderRadius: 4,
                border: `1px solid ${item.required ? "var(--border)" : "var(--border)"}`,
                color: item.required ? "var(--text-muted)" : "var(--text-subtle, var(--text-muted))",
                background: "transparent",
                flexShrink: 0,
              }}
            >
              {item.required ? "required" : "optional"}
            </span>

            {/* Completion state */}
            <span
              style={{
                fontSize: "0.75rem",
                fontWeight: 600,
                color: item.complete
                  ? "var(--success, #22c55e)"
                  : "var(--text-muted)",
                flexShrink: 0,
                minWidth: 64,
                textAlign: "right",
              }}
            >
              {item.complete ? "✓ Complete" : "○ Pending"}
            </span>
          </div>
        ))}
      </div>

      {/* Add document link */}
      <form
        onSubmit={handleAddLink}
        style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}
      >
        <input
          type="url"
          value={newLink}
          onChange={(e) => setNewLink(e.target.value)}
          placeholder="https://…  (document URL)"
          aria-label="Add document link"
          style={{
            flex: 1,
            padding: "0.4rem 0.625rem",
            border: "1px solid var(--border)",
            borderRadius: 6,
            background: "var(--bg, #0f172a)",
            color: "var(--text, #fff)",
            fontSize: "0.8125rem",
          }}
        />
        <button
          type="submit"
          style={{
            padding: "0.4rem 0.75rem",
            border: "1px solid var(--border)",
            borderRadius: 6,
            background: "transparent",
            color: "var(--text, #fff)",
            cursor: "pointer",
            fontSize: "0.8125rem",
            whiteSpace: "nowrap",
          }}
        >
          + Add document link
        </button>
      </form>

      {/* Deadline section */}
      <div
        style={{
          borderTop: "1px solid var(--border)",
          paddingTop: "0.75rem",
          fontSize: "0.8125rem",
        }}
      >
        <div style={{ color: "var(--text-muted)", marginBottom: "0.3rem" }}>
          Submission deadline:{" "}
          <strong style={{ color: "var(--text)" }}>14 days from dispute creation</strong>
        </div>

        {expired ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
              color: deadlineColor,
              fontWeight: 600,
            }}
          >
            <IconAlertTriangle size={14} />
            Deadline passed — dispute may be auto-rejected.
          </div>
        ) : (
          <>
            <div
              style={{
                color: deadlineColor,
                fontWeight: urgent ? 600 : 400,
                marginBottom: "0.25rem",
              }}
            >
              {urgent && (
                <IconAlertTriangle
                  size={13}
                  style={{ display: "inline", marginRight: "0.3rem", verticalAlign: "middle" }}
                />
              )}
              ⏳ {daysLeft} day{daysLeft !== 1 ? "s" : ""}, {hoursLeft} hour{hoursLeft !== 1 ? "s" : ""} remaining
            </div>
            <div style={{ color: "var(--text-muted)", fontSize: "0.775rem" }}>
              ⚠️ Missing the deadline means the dispute will be auto-rejected.
            </div>
          </>
        )}
      </div>
    </div>
  );
}
