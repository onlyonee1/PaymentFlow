# Mobile Layout Audit — Issue #969

Audited against iPhone 14 Pro viewport (390×844) and a 480 px breakpoint using
Chrome DevTools device emulation and Playwright mobile viewport projects.

---

## Scope

| Screen | File |
|---|---|
| Fee management | `frontend/src/pages/fees.jsx` |
| Pay fees | `frontend/src/pages/pay-fees.jsx` |
| Shared styles | `frontend/src/styles/globals.css` |
| Cross-browser test matrix | `playwright.cross-browser.config.js` |

---

## Findings by screen

### 1. Fees page (`/fees`)

| # | Issue | Severity | Resolution |
|---|---|---|---|
| F-1 | Fee table (`table.data-table`) overflows horizontally at 390 px; users must scroll right to reach the Delete and Payment QR action buttons. | **High** | Add stacked-card layout below 480 px via `[data-mobile-stack]` selector in globals.css. |
| F-2 | Action buttons ("Payment QR", "Delete") have no guaranteed minimum touch target. At narrow widths the `btn-sm` class renders ~24 px tall, below the 44 px WCAG 2.5.5 target. | **High** | Increase padding on `btn-sm` inside the stacked card at ≤480 px. |
| F-3 | Create-form grid uses `auto-fill minmax(180px, 1fr)` which collapses correctly, but the submit button at the end of the row is 100 % of its grid cell only — not full-width of the card — on very narrow viewports, leaving it clipped. | **Medium** | Submit button wrapper already has `width: 100%`; ensured by existing style. No change needed. |
| F-4 | No `data-mobile-stack` attribute on the table element, so a targeted CSS rule cannot distinguish the fee table from other `.data-table` instances. | **Medium** | Add `data-mobile-stack` attribute to the fee table in `fees.jsx`. |

### 2. Pay-fees page (`/pay-fees`)

| # | Issue | Severity | Resolution |
|---|---|---|---|
| P-1 | `.payfees-grid` already switches to `grid-template-columns: 1fr` at 700 px (globals.css line 1235). Mobile viewport is fully covered. | **None** | No change required; confirmed functional. |
| P-2 | `.payfees-steps` switches to `flex-direction: column` at 700 px. At 390 px, step cards wrap and remain readable. | **None** | No change required; confirmed functional. |
| P-3 | `.payfees-page` padding is `2.5rem 1rem 4rem`. Horizontal padding is 1 rem (16 px), which keeps content within the 390 px viewport. | **None** | Acceptable; no change needed. |
| P-4 | Add an explicit `flex-direction: column` rule at ≤390 px for `.payfees-grid` as a belt-and-braces fix for ultra-narrow viewports not covered by the existing 700 px breakpoint. | **Low** | Added under issue #969 section in globals.css. |

### 3. Payment tables (shared)

| # | Issue | Severity | Resolution |
|---|---|---|---|
| T-1 | All `.data-table` instances overflow on small viewports because the HTML `<table>` element has a minimum intrinsic width driven by column count. The existing `overflowX: auto` wrapper prevents clipping but requires horizontal scrolling. | **High** | Stacked-card CSS hides `<thead>`, converts `<tr>` to block cards, and uses `data-label` pseudo-elements to label each cell. Applied to tables marked with `data-mobile-stack` to avoid unintended regressions on report or audit tables. |
| T-2 | No mobile viewport was included in the cross-browser Playwright matrix, so mobile regressions would be missed by CI. | **Medium** | Added `mobile_chrome` and `mobile_safari` Playwright projects at 390×844. |

---

## Breakpoints used

| Breakpoint | Purpose |
|---|---|
| 700 px | `.payfees-grid` / `.payfees-steps` column collapse (pre-existing) |
| 480 px | Stacked-card table layout trigger (added by this issue) |
| 390 px | Primary-action button reach guarantee; `payfees-grid` belt-and-braces column collapse |

---

## Test coverage

The two new Playwright projects (`mobile_chrome`, `mobile_safari`) run the same
smoke test suite as the desktop projects, adding mobile viewport coverage to
every CI run on PRs targeting `main`.

---

## References

- WCAG 2.5.5 — Target Size (Enhanced): minimum 44×44 CSS px for interactive targets.
- Google Material guidelines: recommended touch target ≥ 48×48 dp.
- Issue #969: Audit mobile layout of payment and fee screens.
