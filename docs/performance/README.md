# Performance Baselines

This directory holds PaymentFlow's committed performance baselines. A baseline
is a dated record of scenario definitions, the dataset each scenario runs
against, the environment (versions included), and the percentile latencies
observed in that environment. Regressions are argued against these records, not
anecdotally.

## Current baseline

- [`baseline-2026-11-23.md`](./baseline-2026-11-23.md) — staging baseline record.
  Scenario definitions, datasets and environment manifest are committed; the
  percentile tables are explicitly marked **Pending** until the one-hour staging
  run completes and is signed off, so a reader can always tell a committed
  number from a promised one. The document also lists the figures that *are*
  measured and committed today, with their provenance.

## Scenarios

Every baseline covers the same three scenarios, so runs are comparable across
dates:

1. **Payment creation** — `POST /api/payments/intent` under ramp load, plus
   `GET /api/payments` list reads. Driven by `tests/loadsim/k6-ramp-test.js`.
2. **Report generation** — synchronous `POST /api/reports`, async
   `POST /api/reports?async=true` over a ≥30-day range (see
   [`docs/async-report-generation.md`](../async-report-generation.md)), status
   polling and artifact download.
3. **Dashboard load** — the `/dashboard` page's API fan-out:
   `GET /api/students`, `GET /api/payments/summary`,
   `GET /api/payments/sync/status`.

Dataset, procedure and result-table requirements per scenario live in the
baseline document itself.

## Re-baselining procedure

The full procedure is defined in the baseline document's "Re-baselining
procedure" section. Summary:

- **When** — quarterly; after a runtime, database or load-path dependency
  change; after the seeded dataset grows by roughly 2×; after any staging
  infrastructure change; and whenever an SLO burn investigation needs a fresh
  reference.
- **How** — run all three scenarios in the same staging environment within a
  single day, record the environment block (including deployment SHA), write
  `docs/performance/baseline-YYYY-MM-DD.md` from the current template, update
  the *Current baseline* pointer in this file and the link in
  [`docs/load-simulation.md`](../load-simulation.md), and open a PR for
  payments-operator review. Superseded records stay in this directory as
  history.

## Structure rules

- Baseline files are named `baseline-YYYY-MM-DD.md`.
- Each baseline contains, at minimum: an **Environment** section with versions,
  a **Scenarios** section with datasets and procedures, **percentile results**
  (P50/P95/P99 plus worst rolling five-minute server error rate) or an
  explicit `Pending` marker per scenario, and a **Re-baselining procedure**
  section.
- [`tests/issue-961-performance-baseline-doc.test.js`](../../tests/issue-961-performance-baseline-doc.test.js)
  enforces these rules in CI and cross-checks the recorded Node.js and k6
  versions against `.nvmrc` and `.github/workflows/load-testing.yml`.

## Related

- [`docs/load-simulation.md`](../load-simulation.md) — load generator scripts,
  triggers and performance targets.
- [`docs/slo.md`](../slo.md) and [`docs/slo-definitions.md`](../slo-definitions.md) —
  the SLOs baselines are compared against.
- [`tests/loadsim/`](../../tests/loadsim/) — k6 scripts and the Horizon poll
  load model.
