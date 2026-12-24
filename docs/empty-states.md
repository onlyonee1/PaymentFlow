# Empty State Design Spec — Reports and Dashboard Panels

## Purpose

This document defines the visual patterns, copy templates, and next-action guidance for every empty state that can appear on the dashboard and reports panels. All copy follows the tone guidance in [docs/error-message-guidelines.md](./error-message-guidelines.md).

---

## Empty State Patterns

Three distinct patterns cover every situation where a panel has no data to display. Each pattern has a different cause and therefore a different message and call-to-action.

### 1. No-Data (new school / no records)

**When it appears:** The school has just been onboarded, or no records of the relevant type have ever been created. The data source returned an empty collection — not because of a filter, but because nothing exists yet.

**Visual treatment:** Centered illustration or icon, a short heading, one sentence of explanation, and a primary action button where an action can help. The panel retains its full height so the layout does not collapse.

**Copy model:**
- Heading: "[Panel name] is empty."
- Body: "No [records] have been added yet."
- Action: "[Add first record]" (link or button to the relevant creation flow), or no action if the data is populated only by an external process (e.g. blockchain sync).

**Example — Student List:**
```
No students yet.
Students appear here once you add them or import a roster.
[ Add Student ]
```

**Example — Payment Summary:**
```
No payment data yet.
Payments will appear here after students are enrolled and fees are configured.
```

---

### 2. Filtered-No-Results (applied filters returned nothing)

**When it appears:** One or more filters are active and the filtered query returned zero records. Data does exist in the system — just none that match the current criteria.

**Visual treatment:** Visually distinct from the no-data state: use a "search / filter" icon rather than an "empty inbox" illustration. The heading must reference the filter. Always show a "Clear filters" action so the user can recover without navigating away.

**Copy model:**
- Heading: "No [records] match your filters."
- Body: "Try adjusting or clearing the filters to see more results."
- Action: "Clear filters" (clears all active filters and re-fetches).

**Example — Student List (filtered):**
```
No students match your filters.
Try adjusting the class or payment-status filter, or clear all filters to see everyone.
[ Clear Filters ]
```

**Example — Reports Panel (filtered):**
```
No reports match the selected date range.
Adjust the date range or clear all filters to see available reports.
[ Clear Filters ]
```

---

### 3. Inactive-Tenant

**When it appears:** The school's account is suspended, deactivated, or pending activation. The API may return data but the tenant flag prevents the UI from operating normally.

**Visual treatment:** A full-panel banner (not just a centered illustration) using a warning or lock icon. Do not show action buttons that would fail anyway. Surface a support contact path.

**Copy model:**
- Heading: "This account is inactive."
- Body: "Contact your administrator or [support] to reactivate your account."
- Action: Link to the support contact or admin email (no form submissions).

**Example:**
```
This account is inactive.
Data is not available while the account is inactive. Contact support to reactivate.
[ Contact Support ]
```

---

## Panel-Level Copy Templates

### Payment Summary Panel

| State | Heading | Body | Action |
|---|---|---|---|
| No data | "No payment data yet." | "Payment totals will appear here once students are enrolled and fees are configured." | None |
| Filtered — no results | "No payments match your filters." | "Try adjusting the date range or status filter." | "Clear Filters" |
| Inactive tenant | "Payments unavailable." | "This account is inactive. Contact support to restore access." | "Contact Support" |

### Student List Panel

| State | Heading | Body | Action |
|---|---|---|---|
| No data | "No students yet." | "Students appear here once you add them or import a roster." | "Add Student" |
| Filtered — no results | "No students match your filters." | "Try adjusting the class or payment-status filter, or clear all filters." | "Clear Filters" |
| Inactive tenant | "Student list unavailable." | "This account is inactive. Contact support to restore access." | "Contact Support" |

### Sync Status Panel

| State | Heading | Body | Action |
|---|---|---|---|
| No data (never synced) | "No sync activity yet." | "The sync status will appear here after the first blockchain sync runs." | None |
| Inactive tenant | "Sync unavailable." | "This account is inactive. Contact support to restore access." | "Contact Support" |

> The sync status panel has no filtered state because it does not expose filter controls.

### Reports Panel

| State | Heading | Body | Action |
|---|---|---|---|
| No data | "No reports yet." | "Reports will be generated here once payment activity begins." | None |
| Filtered — no results | "No reports match the selected date range." | "Adjust the date range or clear all filters to see available reports." | "Clear Filters" |
| Inactive tenant | "Reports unavailable." | "This account is inactive. Contact support to restore access." | "Contact Support" |

---

## Distinguishing "No Data Exists" vs. "No Data Matches Your Filters"

These two situations feel similar to implement but are meaningfully different to the user. Conflating them causes confusion: a user who has real students but applied a narrow filter should not be shown an "Add Student" button.

| Dimension | No-Data | Filtered-No-Results |
|---|---|---|
| **Cause** | The collection is genuinely empty. | A non-empty collection was queried with filters that matched nothing. |
| **Icon / Illustration** | "Empty inbox" or equivalent (e.g. an open folder). | "Search / filter" (e.g. a magnifying glass with an X). |
| **Heading** | "[Panel] is empty." or "No [records] yet." | "No [records] match your filters." |
| **Body** | Explains that no records exist and how to create them. | Explains the filter is the cause and how to adjust it. |
| **Primary action** | Creation CTA ("Add Student") or none if records are created externally. | "Clear Filters" — always present. |
| **Secondary action** | None. | None (the creation CTA is intentionally withheld to avoid confusion). |

**How to detect which state applies:**

The API consumer should distinguish these two states from the response:

- If `total === 0` **and** no filter parameters were sent in the request → **no-data** state.
- If `total === 0` **and** at least one filter parameter was sent → **filtered-no-results** state.

The frontend must track whether any filters are currently active so the correct empty state is rendered without an extra API round-trip.

---

## Next-Action Guidance

| Panel | No-Data Action | Filtered-No-Results Action | Inactive-Tenant Action |
|---|---|---|---|
| Payment Summary | None (data populated by student payments) | Clear Filters | Contact Support |
| Student List | "Add Student" → `/students/new` | Clear Filters | Contact Support |
| Sync Status | None (populated by background sync) | N/A (no filters on this panel) | Contact Support |
| Reports Panel | None (populated by payment activity) | Clear Filters | Contact Support |

---

## Accessibility Requirements

- Empty state containers must include `role="status"` so screen readers announce the state change when a panel transitions from loading to empty.
- Heading and body text must be real DOM text (not CSS pseudo-content or SVG `<text>`) so screen readers can read them.
- Action buttons in empty states follow the same accessible-label requirements as all other interactive elements in the UX Review Checklist (§ 4. Accessibility).

---

## References

- Error message tone: [docs/error-message-guidelines.md](./error-message-guidelines.md)
- UX review checklist (error recovery, accessibility): [docs/ux-review-checklist.md](./ux-review-checklist.md)
- API pagination and filtering: [docs/api-pagination-filtering.md](./api-pagination-filtering.md)
