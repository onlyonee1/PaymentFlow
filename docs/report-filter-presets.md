# Saved Report Filter Presets (Issue #1034)

## Overview

Administrators who run the same report every week (for example "current term,
Class A, valid payments only") previously had to re-enter those filters each
time. The Reports page now lets a user save the current filter selection under
a name and reapply it later.

## Behaviour

- **Save** — the "Preset name" field plus the **Save Preset** button persist
  the current `startDate`, `endDate`, `className`, `studentId` and
  `paymentStatus` values under that name. Saving with an existing name
  overwrites that preset's filters, so the button doubles as "save or update".
- **Apply** — choosing a preset in the "Saved presets" select restores its
  filters immediately; the explicit **Apply** button re-applies the selection.
  An "Applied preset: <name>" chip stays visible below the filters so the user
  always knows which preset is driving the page. The chip shows `(modified)`
  once the filters drift from the stored preset.
- **Update** — overwrites the selected preset with the filters currently in the
  form.
- **Delete** — removes the selected preset and clears the selection.
- **Persistence** — presets live in `localStorage` under
  `reportFilterPresets`, and the most recently applied preset id is remembered
  under `reportFilterPresetLastApplied`. Both survive navigating away from
  `/reports` and reloading the page.

## Graceful degradation

- A blocked, missing or corrupted store resolves to an empty preset list plus an
  inline "saved presets are unavailable" note; the Reports page keeps working.
- A stale "last applied" pointer (preset deleted in another tab, storage
  cleared) is dropped and reported as unavailable rather than silently failing.
- Preset names are trimmed, capped at 60 characters, and deduplicated
  case-insensitively; up to 20 presets are kept (the oldest entry is evicted).
- Filter values are re-sanitised on save, load and apply: dates must match
  `YYYY-MM-DD`, the payment status must be one of the select's values, and
  unknown filter keys are dropped, so a tampered preset cannot push malformed
  query parameters at the reports API.

## Code map

| Piece | Location |
| --- | --- |
| Pure save/apply/update/delete and storage helpers | `frontend/src/utils/reportFilterPresets.js` |
| Preset state hook (hydration, status feedback) | `frontend/src/hooks/useReportFilterPresets.js` |
| Page UI (name field, preset select, apply/update/delete, status region) | `frontend/src/components/ReportDownload.jsx` |

Storage is accessed only through the helpers above, which never throw; every
read and write is wrapped so quota errors and private-browsing modes degrade
to an unavailable-presets state instead of an exception.
