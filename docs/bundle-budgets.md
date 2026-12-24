# Frontend Bundle Budgets

Status: current · Applies to: `frontend/bundle-budget.json`, `scripts/bundle-budget.js`, `scripts/check-bundle-budget.js`, CI (`ci.yml`)

Issue #866 moved bundle-size gating from an aggregate-only check to per-route
budgets that fail CI when any route overflows.

## Where budgets live

All budget numbers are reviewed configuration in `frontend/bundle-budget.json`:

| Field | Meaning |
| --- | --- |
| `defaults.routeInitialKB` | Fallback per-route initial-JS budget (uncompressed). |
| `defaults.routeInitialGzipKB` | Fallback per-route gzipped-JS budget. |
| `defaults.sharedKB` | Shared `/_app` + framework chunk budget. |
| `defaults.chunkKB` | Maximum size of any single JS chunk file. |
| `routes["<route>"].budgetKB` | Explicit per-route initial-JS budget. |
| `routes["<route>"].headroomPercent` | Planned slack for that route. |
| `headroomPercent` | Global headroom used when a route omits its own value. |
| `main` / `chunk` | Aggregate gzipped entrypoint budgets enforced by `scripts/check-bundle-budget.js`. |

Budget values change only through a pull request that edits this file.
`scripts/bundle-budget.js` deliberately does not honour environment-variable
overrides, so nobody can raise a budget from a workflow or a local shell.

## How headroom is interpreted

`headroomPercent` documents the slack a route still has before it hits its hard
budget. A route whose measured initial JS exceeds
`budgetKB * (1 - headroomPercent / 100)` is flagged with a `::warning`
annotation in the CI summary — growth is visible before it hard-fails. Once the
measured size passes `budgetKB` (or the route's gzip budget), CI fails.

## CI gating

- `build-frontend` runs `node scripts/bundle-budget.js` right after
  `next build`, so every pull request compares each route against its own
  budget.
- The `bundle-budget` job runs the same per-route gate on an `ANALYZE=true`
  build and then `scripts/check-bundle-budget.js` for the aggregate gzipped
  entrypoint budgets. Both jobs feed the `ci-gate` job, so an overflow blocks
  the merge.
- When a route is over budget, the report and `::error` annotations list that
  route's top contributing route-specific chunk modules, ordered by size, so
  the fix is obvious without opening the treemap artifact.

## Remediation workflow

1. Read the failing CI summary. It names the route, its measured size, its
   budget, and the top contributing chunk modules for that route.
2. Reduce the route's payload first — dynamic `import()` for heavy widgets,
   moving shared code into the shared bundle, or dropping an unused dependency
   from that page.
3. Re-run locally before pushing:
   `cd frontend && npm run build && node ../scripts/bundle-budget.js`.
4. Only raise a budget through a reviewed config change: edit the route's
   `budgetKB` (and, when the plan is to allow near-term growth, its
   `headroomPercent`) in `frontend/bundle-budget.json` and describe the
   justification in the pull request. `tests/bundleBudget.test.js` fails when
   an entry is missing a numeric budget or a 0–100 headroom percentage, when
   the payments routes lack entries, or when the script regains env overrides.

## Regression coverage

`tests/bundleBudget.test.js` asserts the config schema (per-route budgets with
explicit headroom percentages, payments-route entries, defaults), that the
enforcer reads the reviewed config and lists top contributors for oversized
routes, that CI runs the per-route gate in both frontend build jobs, and that
`ci-gate` requires the `bundle-budget` job.
