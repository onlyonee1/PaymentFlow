# Loading Pattern Vocabulary

This guide defines when to use each loading pattern in this application. Consistent vocabulary reduces cognitive load for users and makes it easier to reason about loading states in code.

## Three patterns, three contexts

### Skeleton loaders

Use for initial page or data loads where the content layout is known in advance.

**When to use:**
- Initial page load (the page mounts and needs to fetch its primary data)
- Table or list views loading their first batch of rows
- Card grids and stat grids (the number of cards is predictable)
- Dashboard widgets with known shapes

**When NOT to use:**
- Triggered user actions (button clicks, form submits) — use an inline spinner instead
- Operations with known percent complete — use a determinate progress bar

**Examples in this codebase:**
- `SkeletonDetailCard` and `StatCard` placeholders in `ReportDownload` while the report generates
- Student list skeletons while the payments table loads

---

### Inline spinners (`LoadingSpinner`)

Use for small isolated actions that a user triggers. The spinner appears at the point of action (inside or beside the button/control), not as a full-page overlay.

**When to use:**
- Button loading states (`disabled` + spinner while request is in-flight)
- Inline refresh indicators (e.g. "Re-fetch" icon button)
- Typeahead or autocomplete fetch indicators

**When NOT to use:**
- Initial page/data loads — use Skeleton components
- Operations where percent complete is known — use a determinate progress bar

**Component:** `frontend/src/components/LoadingSpinner.jsx`

Respects `prefers-reduced-motion`: renders a static ellipsis instead of an animated spinner when the user has reduced motion enabled.

**Usage:**
```jsx
import LoadingSpinner from "../components/LoadingSpinner";

<button className="btn btn-primary" disabled={saving}>
  {saving && <LoadingSpinner size={14} label="Saving…" />}
  {saving ? "Saving…" : "Save"}
</button>
```

---

### Determinate progress (`DeterminateProgress`)

Use when the operation has a known percent complete — the user can see meaningful progress toward 100%.

**When to use:**
- File and CSV uploads (XHR/fetch `onUploadProgress` events)
- Multi-step batch operations where step count is known
- Any operation where `loaded / total` can be computed

**When NOT to use:**
- Indeterminate waits — use Skeleton (initial load) or LoadingSpinner (triggered action) instead

**Component:** `frontend/src/components/DeterminateProgress.jsx`

Renders an accessible `role="progressbar"` with `aria-valuenow`, `aria-valuemin`, and `aria-valuemax`.

**Usage:**
```jsx
import DeterminateProgress from "../components/DeterminateProgress";

<DeterminateProgress
  value={uploadProgress}
  max={100}
  label="Uploading CSV…"
  showPercent
/>
```

---

## Decision rules

| Situation | Pattern |
|---|---|
| Page mounts and fetches primary data | Skeleton |
| User clicks a button that fires a request | Inline spinner (`LoadingSpinner`) |
| File upload / batch job with known progress | Determinate progress (`DeterminateProgress`) |
| Background polling (no user action) | Skeleton (or nothing, if data is already shown) |
| Indeterminate long-running background task | Inline spinner in a status area |

## Accessibility notes

- `LoadingSpinner` uses `role="status"` and `aria-label` so screen readers announce the action.
- `DeterminateProgress` uses `role="progressbar"` with `aria-valuenow/min/max`.
- Skeleton components should be wrapped in a container with `role="status" aria-busy="true" aria-label="Loading…"` while they are visible.
- Never rely on colour alone to communicate loading state.
