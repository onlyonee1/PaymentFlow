# Accessibility Testing Guide

> **Target standard:** WCAG 2.1 Level AA  
> Reference: [Web Content Accessibility Guidelines (WCAG) 2.1](https://www.w3.org/TR/WCAG21/)

This document describes how PaymentFlow tests for accessibility, which pages are in scope, and how contributors report, triage, and exempt findings.

---

## Target Conformance Level

PaymentFlow targets **WCAG 2.1 Level AA** conformance across all user-facing pages. Level AA is the internationally recognized baseline for public-facing web applications and covers the most common barriers that affect users with disabilities.

The automated scan suite (configured in `playwright.a11y.config.js`) runs axe-core with the following rule tags on every CI build:

| Tag | Standard |
|-----|----------|
| `wcag2a` | WCAG 2.1 Level A |
| `wcag2aa` | WCAG 2.1 Level AA |
| `wcag21aa` | WCAG 2.1 (2018 update) Level AA |
| `best-practice` | axe best-practice rules |

Zero `critical` or `serious` violations are allowed to merge. `moderate` and `minor` violations are logged as warnings and must be tracked as issues with label `a11y-debt`.

---

## Pages in Scope

The following pages are covered by both automated Playwright scans and manual keyboard/screen-reader passes:

| Page | Path | Notes |
|------|------|-------|
| Login | `/login` | Public — first point of contact for all users |
| Dashboard | `/dashboard` | Main admin view with data tables |
| Payment Form | `/pay` | Public form used by parents |
| Payment History | `/payments` | Paginated table |
| Fee Structure | `/fees` | Fee category management |
| Reports | `/reports` | Downloadable analytics |
| Student Management | `/students` | Admin CRUD view |

New pages added to the application must be added to the scan registry in `tests/a11y/pages.a11y.test.js` before the PR merges.

---

## Automated Testing

Automated scans run as part of the CI pipeline on every push and pull request.

**Run locally:**
```bash
# Start the application first
npm run dev

# In a second terminal
npx playwright test --config=playwright.a11y.config.js
```

Reports are written to `reports/a11y/` and uploaded as a CI artifact named `a11y-report`.

---

## Manual Test Scripts

Automated tools catch approximately 30-40 % of WCAG failures. These manual scripts cover the gaps.

### Keyboard Navigation Pass

**Goal:** Verify every interactive element is reachable and operable without a mouse.

**Setup:** Disconnect or ignore your mouse/trackpad for the duration of the pass.

**Steps:**

1. Open each page listed in [Pages in Scope](#pages-in-scope) in Chrome or Firefox.
2. Press `Tab` to move forward through interactive elements; press `Shift+Tab` to move backward.
3. For each interactive element, verify:
   - [ ] A visible focus ring is present (not just the browser default outline, which is sometimes suppressed by CSS resets).
   - [ ] The focused element matches what you would expect from reading the page visually.
   - [ ] Forms can be submitted with `Enter`; dropdowns can be opened with `Space` or `Enter`; modals can be dismissed with `Escape`.
4. For modals and dialogs:
   - [ ] When a modal opens, focus moves into the modal automatically.
   - [ ] Tab cycles within the modal (focus trap) -- it does not escape to the page behind.
   - [ ] When the modal closes, focus returns to the element that opened it.
5. Record any element that cannot be reached or activated with the keyboard as a finding.

**Expected result:** All interactive elements are reachable and operable using keyboard alone with no focus traps outside intended modal dialogs.

---

### Screen Reader Pass

**Goal:** Verify that assistive technologies convey the same information and actions as the visual interface.

**Recommended tools:**
- **macOS:** VoiceOver (built-in) -- enable with `Cmd + F5`
- **Windows:** NVDA (free) -- [download](https://www.nvaccess.org/download/)
- **Linux:** Orca -- `orca` from the terminal

**Steps:**

1. Enable your screen reader and open each page in scope.
2. Navigate using the screen reader's heading navigation (H key in NVDA/Orca, `Ctrl+Opt+Cmd+H` in VoiceOver) and verify:
   - [ ] The page has a descriptive `<title>` that identifies the application and the current view.
   - [ ] Headings form a logical outline: one `<h1>`, followed by `<h2>` and `<h3>` sections -- no skipped levels.
   - [ ] The main content region is wrapped in a `<main>` element or `role="main"`.
3. Navigate data tables using the screen reader's table commands and verify:
   - [ ] Column and row headers are announced when moving between cells.
   - [ ] Empty cells are announced as empty, not silently skipped.
4. Exercise dynamic content:
   - [ ] Submit a form with invalid data and confirm the error message is announced without manual navigation.
   - [ ] Trigger a payment status update (or simulate one) and confirm the status change is announced via an `aria-live` region.
5. Verify all images and icons:
   - [ ] Decorative images have `alt=""`.
   - [ ] Informative icons have an accessible label (visible text, `aria-label`, or `aria-labelledby`).
6. Record any announcement that is missing, incorrect, or confusing.

**Expected result:** All page content, interactive elements, and dynamic updates are announced correctly by the screen reader with no silent focus traps or unlabelled elements.

---

## Reporting Findings

When an accessibility issue is found (automated or manual):

1. **Open a GitHub issue** with label `accessibility` and, if the fix is deferred, `a11y-debt`.
   - **Title format:** `[a11y] <Page>: <short description>` -- e.g., `[a11y] Payment Form: submit button has no accessible label`
   - **Body:** Include the WCAG success criterion violated (e.g., "SC 1.3.1 Info and Relationships"), observed behaviour, expected behaviour, and reproduction steps.
   - **Severity:** Mark the issue as `critical`, `serious`, `moderate`, or `minor` matching the axe impact level.
2. Link the issue from the PR where the regression was introduced (if known).
3. `critical` and `serious` findings **block merge** until resolved or formally exempted (see below).

---

## Triaging Findings

| Severity | Merge policy | Resolution deadline |
|----------|-------------|---------------------|
| `critical` | Blocks merge | Must be fixed before the PR merges |
| `serious` | Blocks merge | Must be fixed before the PR merges |
| `moderate` | Does not block merge | Must be tracked as an open issue with `a11y-debt` |
| `minor` | Does not block merge | Backlog item; fix within two sprints |

When reviewing a PR that touches accessibility-sensitive components (forms, modals, data tables, any page in scope), run the automated scan and the keyboard pass as a minimum.

---

## Exempting Findings

An exemption may be granted when fixing a violation is not feasible within the current release (for example, a third-party component that cannot be patched, or a known browser bug with a pending upstream fix).

**Process:**

1. The PR author opens a GitHub issue for the finding (see [Reporting Findings](#reporting-findings)).
2. The author adds a comment to the PR explaining: the finding, why it cannot be fixed now, and the mitigation or workaround available to affected users.
3. A second reviewer with accessibility expertise (or the engineering lead) adds an approval comment referencing the issue number.
4. The exemption is tracked in `security-exceptions.json` under a new `"a11y_exemptions"` key -- see the format below.
5. The linked issue remains open and is reviewed at the next sprint planning session.

**Exemption record format in `security-exceptions.json`:**

```json
"a11y_exemptions": {
  "_comment": "Approved exemptions for WCAG findings that cannot be fixed immediately.",
  "entries": [
    {
      "issue": 123,
      "page": "/payments",
      "wcag_criterion": "1.4.3 Contrast (Minimum)",
      "axe_rule": "color-contrast",
      "severity": "serious",
      "reason": "Third-party chart library does not support custom colour tokens; tracked in upstream issue #456.",
      "approved_by": "Engineering Lead <lead@example.com>",
      "expires": "2026-03-31"
    }
  ]
}
```

Expired exemptions re-block CI automatically when the `expires` date passes (enforced by the `a11y-exemption-check` job added in this PR).

---

## Adding a New Page to the Scan

1. Add an entry to `PAGE_SCANS` in `tests/a11y/pages.a11y.test.js`.
2. Add a row to the [Pages in Scope](#pages-in-scope) table above.
3. Run the keyboard pass and screen reader pass for the new page before the PR merges.

---

## References

- [WCAG 2.1 Specification](https://www.w3.org/TR/WCAG21/)
- [Understanding WCAG 2.1](https://www.w3.org/WAI/WCAG21/Understanding/)
- [axe-core rules](https://dequeuniversity.com/rules/axe/4.9)
- [axe-core/playwright](https://www.npmjs.com/package/@axe-core/playwright)
- Playwright config: `playwright.a11y.config.js`
- Automated test suite: `tests/a11y/`
- UX checklist: `docs/ux-review-checklist.md`
