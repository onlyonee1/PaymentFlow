/**
 * EmptyState — reusable state panel for list/detail screens.
 *
 * Renders a centred icon + title + description (+ optional primary and
 * secondary actions). It is safe both inside a card body and inside a table
 * cell (`<td colSpan={n}><EmptyState … /></td>`).
 *
 * Variants:
 *   - "empty"      : no records exist (default)
 *   - "filtered"   : no records match the current filters
 *   - "onboarding": first-time setup context
 *   - "error"      : a request failed — announced through an alert role
 *   - "loading"    : skeleton placeholders while data is fetched
 *   - any other value (e.g. "payments", "students", "reports") falls back to
 *     the neutral "empty" presentation, so screens can name their own domain
 *     variant without extending this component.
 *
 * Props:
 *   variant          one of the variants above (default "empty")
 *   title            heading text (falls back to a variant default)
 *   description      body text
 *   action           { label, onClick, href?, disabled? } — primary CTA
 *   actionLabel      legacy alias for action.label
 *   onAction         legacy alias for action.onClick
 *   actionDisabled   legacy alias for action.disabled
 *   secondaryAction  { label, href } — secondary link
 *   icon             optional SVG element override
 *   colSpan          accepted for table-row call sites; the component renders a
 *                    block element, so the value is only used for aria context
 */

import Link from "next/link";

/* ── Built-in SVG illustrations ─────────────────────────── */

const EmptyBoxIcon = () => (
  <svg
    width="64"
    height="64"
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect x="8" y="20" width="48" height="36" rx="4" fill="var(--accent-subtle)" stroke="var(--accent)" strokeWidth="2"/>
    <path d="M8 28h48" stroke="var(--accent)" strokeWidth="2"/>
    <path d="M24 28v-8a8 8 0 0 1 16 0v8" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round"/>
    <circle cx="32" cy="40" r="4" fill="var(--accent)" opacity="0.5"/>
  </svg>
);

const FilterEmptyIcon = () => (
  <svg
    width="64"
    height="64"
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect x="8" y="10" width="48" height="44" rx="4" fill="var(--warning-bg)" stroke="var(--warning)" strokeWidth="2"/>
    <path d="M18 22h28M22 32h20M26 42h12" stroke="var(--warning)" strokeWidth="2.5" strokeLinecap="round"/>
    <circle cx="48" cy="48" r="10" fill="var(--warning-bg)" stroke="var(--warning)" strokeWidth="2"/>
    <path d="M44 48h8M48 44v8" stroke="var(--warning)" strokeWidth="2" strokeLinecap="round"/>
  </svg>
);

const OnboardingIcon = () => (
  <svg
    width="64"
    height="64"
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <circle cx="32" cy="32" r="26" fill="var(--accent-subtle)" stroke="var(--accent)" strokeWidth="2"/>
    <path d="M22 32l7 7 13-14" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    <circle cx="32" cy="18" r="4" fill="var(--accent)" opacity="0.3"/>
    <path d="M32 22v6" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round"/>
  </svg>
);

const ErrorIcon = () => (
  <svg
    width="64"
    height="64"
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <circle cx="32" cy="32" r="24" fill="var(--danger-bg)" stroke="var(--danger)" strokeWidth="2"/>
    <path d="M32 20v18" stroke="var(--danger)" strokeWidth="2.5" strokeLinecap="round"/>
    <circle cx="32" cy="46" r="2.5" fill="var(--danger)"/>
  </svg>
);

const ICONS = {
  empty: <EmptyBoxIcon />,
  filtered: <FilterEmptyIcon />,
  onboarding: <OnboardingIcon />,
  error: <ErrorIcon />,
};

/* ── Variant metadata ────────────────────────────────────── */

const VARIANT_DEFAULTS = {
  empty: {
    title: "Nothing here yet",
    description: "There's no data to display right now.",
  },
  filtered: {
    title: "No results found",
    description: "Try adjusting or clearing your filters.",
  },
  onboarding: {
    title: "Get started",
    description: "Add your first record to see it here.",
  },
  error: {
    title: "Something went wrong",
    description: "We couldn't load this data. Check your connection and try again.",
  },
};

/* ── Shared presentation ─────────────────────────────────── */

function StatePanel({
  variant = "empty",
  title,
  description,
  action,
  secondaryAction,
  icon,
  padded = true,
}) {
  const meta = VARIANT_DEFAULTS[variant] || VARIANT_DEFAULTS.empty;
  const resolvedIcon = icon ?? ICONS[variant] ?? ICONS.empty;
  const isError = variant === "error";

  const resolvedTitle = title ?? meta.title;
  const resolvedDescription = description ?? meta.description;

  const primary = action && action.label ? action : null;

  return (
    <>
      <style>{`
        .es-wrap {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          padding: ${padded ? "3.5rem 2rem" : "1.5rem 1rem"};
          gap: 0;
          animation: esFadeIn 0.3s ease both;
        }
        @keyframes esFadeIn {
          from { opacity: 0; transform: translateY(8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .es-icon {
          margin-bottom: 1.25rem;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .es-title {
          font-size: 1rem;
          font-weight: 700;
          color: var(--text);
          margin: 0 0 0.5rem;
        }
        .es-desc {
          font-size: 0.875rem;
          color: var(--text-muted);
          max-width: 380px;
          line-height: 1.6;
          margin: 0 0 1.5rem;
        }
        .es-actions {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          flex-wrap: wrap;
          justify-content: center;
        }
        .es-btn-primary {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          padding: 0.5rem 1.1rem;
          background: var(--grad-brand);
          color: #fff;
          border: none;
          border-radius: var(--radius-sm);
          font: 600 0.875rem/1 inherit;
          cursor: pointer;
          text-decoration: none;
          transition: filter 0.15s, box-shadow 0.15s;
          box-shadow: var(--shadow-glow);
          min-height: 44px;
        }
        .es-btn-primary:hover { filter: brightness(1.08); color: #fff; }
        .es-btn-primary:disabled { opacity: 0.6; cursor: not-allowed; filter: none; }
        .es-btn-secondary {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          padding: 0.5rem 1rem;
          background: transparent;
          color: var(--text-muted);
          border: 1.5px solid var(--border);
          border-radius: var(--radius-sm);
          font: 500 0.875rem/1 inherit;
          cursor: pointer;
          text-decoration: none;
          transition: background 0.15s, border-color 0.15s, color 0.15s;
          min-height: 44px;
        }
        .es-btn-secondary:hover {
          background: var(--bg-subtle);
          border-color: var(--border-strong);
          color: var(--text);
        }
      `}</style>

      <div
        className="es-wrap"
        role={isError ? "alert" : "status"}
        aria-live={isError ? "assertive" : "polite"}
        aria-label={resolvedTitle}
      >
        <div className="es-icon" aria-hidden="true">
          {resolvedIcon}
        </div>

        <p className="es-title">{resolvedTitle}</p>

        {resolvedDescription && (
          <p className="es-desc">{resolvedDescription}</p>
        )}

        {(primary || secondaryAction) && (
          <div className="es-actions">
            {primary && (primary.href ? (
              <a className="es-btn-primary" href={primary.href}>
                {primary.label}
              </a>
            ) : (
              <button
                type="button"
                className="es-btn-primary"
                onClick={primary.onClick}
                disabled={Boolean(primary.disabled)}
              >
                {primary.label}
              </button>
            ))}
            {secondaryAction && (
              <Link href={secondaryAction.href} className="es-btn-secondary">
                {secondaryAction.label}
              </Link>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function LoadingPanel({ padded }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Loading..."
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "0.875rem",
        padding: padded ? "2.5rem 2rem" : "1.25rem",
      }}
    >
      {[90, 72, 84, 66].map((width, index) => (
        <div
          key={index}
          className="skeleton-block"
          aria-hidden="true"
          style={{ height: 12, width: `${width}%` }}
        />
      ))}
    </div>
  );
}

/* ── Component ───────────────────────────────────────────── */

export default function EmptyState({
  variant = "empty",
  title,
  description,
  action,
  actionLabel,
  onAction,
  actionDisabled,
  secondaryAction,
  icon,
  colSpan,
}) {
  // `colSpan` is accepted for table-row call sites; the panel itself is a
  // block element, so the span only matters to the surrounding <td>.
  void colSpan;

  if (variant === "loading") {
    return <LoadingPanel padded />;
  }

  const resolvedAction = action ||
    (actionLabel ? { label: actionLabel, onClick: onAction, disabled: actionDisabled } : undefined);

  return (
    <StatePanel
      variant={variant}
      title={title}
      description={description}
      action={resolvedAction}
      secondaryAction={secondaryAction}
      icon={icon}
    />
  );
}

/**
 * StandaloneEmptyState — same contract as EmptyState, for placements outside a
 * card body (e.g. a bare card shell or a full-width page section). Loading and
 * error variants behave identically; only the outer padding differs.
 */
export function StandaloneEmptyState(props = {}) {
  const {
    variant = "empty",
    title,
    description,
    action,
    actionLabel,
    onAction,
    actionDisabled,
    secondaryAction,
    icon,
  } = props;

  if (variant === "loading") {
    return <LoadingPanel padded />;
  }

  const resolvedAction = action ||
    (actionLabel ? { label: actionLabel, onClick: onAction, disabled: actionDisabled } : undefined);

  return (
    <StatePanel
      variant={variant}
      title={title}
      description={description}
      action={resolvedAction}
      secondaryAction={secondaryAction}
      icon={icon}
      padded={false}
    />
  );
}
