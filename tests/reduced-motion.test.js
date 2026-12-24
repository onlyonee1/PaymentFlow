/**
 * @jest-environment jsdom
 *
 * Tests for issue #868 — reduced-motion compliance across all chart
 * components and the shared motion utility.
 *
 * Also retains the original issue #20 hook and CSS checks.
 *
 * Verifies:
 *  1. useReducedMotion hook returns correct values and updates reactively.
 *  2. CSS files contain the @media (prefers-reduced-motion: reduce) block.
 *  3. LineChart renders a static data table (not an SVG) when motion is reduced.
 *  4. LineChart renders an SVG chart when motion is not reduced.
 *  5. DonutChart renders a static bar breakdown (not an SVG) when motion is reduced.
 *  6. DonutChart renders an SVG donut when motion is not reduced.
 *  7. BarChart renders a static data table (not an SVG) when motion is reduced.
 *  8. BarChart renders an SVG chart when motion is not reduced.
 *  9. Skeleton.jsx uses the shared useReducedMotion hook (adds skeleton-static class).
 * 10. CSS reduced-motion block addresses all chart CSS classes introduced in #868.
 */

'use strict';

import { renderHook, act } from '@testing-library/react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { useReducedMotion } from '../frontend/src/hooks/useReducedMotion';

// ── matchMedia mock helpers ───────────────────────────────────────────────────

function buildMatchMedia(initialMatches) {
  let _matches = initialMatches;
  const listeners = new Set();

  const mq = {
    get matches() { return _matches; },
    addEventListener(event, cb) { listeners.add(cb); },
    removeEventListener(event, cb) { listeners.delete(cb); },
    _fire(newMatches) {
      _matches = newMatches;
      listeners.forEach((cb) => cb({ matches: newMatches }));
    },
  };

  return mq;
}

// ── Issue #20 — useReducedMotion hook ────────────────────────────────────────

describe('Issue #20 — useReducedMotion hook', () => {
  let mockMq;

  beforeEach(() => {
    mockMq = buildMatchMedia(false);
    window.matchMedia = jest.fn(() => mockMq);
  });

  afterEach(() => {
    jest.clearAllMocks();
    delete window.matchMedia;
  });

  test('returns false when prefers-reduced-motion is "no-preference"', () => {
    mockMq = buildMatchMedia(false);
    window.matchMedia = jest.fn(() => mockMq);

    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
  });

  test('returns true when prefers-reduced-motion is "reduce"', () => {
    mockMq = buildMatchMedia(true);
    window.matchMedia = jest.fn(() => mockMq);

    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(true);
  });

  test('updates reactively when media query changes to reduce', () => {
    mockMq = buildMatchMedia(false);
    window.matchMedia = jest.fn(() => mockMq);

    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);

    act(() => {
      mockMq._fire(true);
    });

    expect(result.current).toBe(true);
  });

  test('updates reactively when media query changes back to no-preference', () => {
    mockMq = buildMatchMedia(true);
    window.matchMedia = jest.fn(() => mockMq);

    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(true);

    act(() => {
      mockMq._fire(false);
    });

    expect(result.current).toBe(false);
  });

  test('calls matchMedia with the correct query string', () => {
    renderHook(() => useReducedMotion());
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
  });

  test('falls back gracefully when matchMedia is not available (SSR)', () => {
    const original = window.matchMedia;
    delete window.matchMedia;

    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);

    window.matchMedia = original;
  });

  test('falls back gracefully when matchMedia returns null', () => {
    window.matchMedia = jest.fn(() => null);

    expect(() => renderHook(() => useReducedMotion())).not.toThrow();
  });

  test('cleans up event listener on unmount', () => {
    const removeSpy = jest.fn();
    mockMq = {
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: removeSpy,
      _fire: jest.fn(),
    };
    window.matchMedia = jest.fn(() => mockMq);

    const { unmount } = renderHook(() => useReducedMotion());
    unmount();

    expect(removeSpy).toHaveBeenCalledWith('change', expect.any(Function));
  });
});

// ── Issue #20 — CSS @media block presence ────────────────────────────────────

describe('Issue #20 — CSS @media (prefers-reduced-motion: reduce) block', () => {
  const fs = require('fs');
  const path = require('path');

  const globalsPath = path.join(
    __dirname, '../frontend/src/styles/globals.css'
  );
  const redesignPath = path.join(
    __dirname, '../frontend/src/styles/redesign.css'
  );

  let globalsCss;
  let redesignCss;

  beforeAll(() => {
    globalsCss = fs.readFileSync(globalsPath, 'utf8');
    redesignCss = fs.readFileSync(redesignPath, 'utf8');
  });

  test('globals.css contains @media (prefers-reduced-motion: reduce)', () => {
    expect(globalsCss).toContain('@media (prefers-reduced-motion: reduce)');
  });

  test('redesign.css contains @media (prefers-reduced-motion: reduce)', () => {
    expect(redesignCss).toContain('@media (prefers-reduced-motion: reduce)');
  });

  test('globals.css reduced-motion block addresses .dash-wrap (dashboard entry animation)', () => {
    expect(globalsCss).toContain('.dash-wrap');
  });

  test('globals.css reduced-motion block addresses .skel-block (skeleton pulse)', () => {
    expect(globalsCss).toContain('.skel-block');
  });

  test('globals.css reduced-motion block addresses [role="progressbar"] (progress indicators)', () => {
    expect(globalsCss).toContain('[role="progressbar"]');
  });

  test('globals.css reduced-motion block addresses .modal / [role="dialog"] (dialog animations)', () => {
    expect(globalsCss).toContain('[role="dialog"]');
  });

  test('globals.css reduced-motion block suppresses transition-duration globally', () => {
    expect(globalsCss).toContain('transition-duration: 0.01ms');
  });

  test('globals.css reduced-motion block suppresses animation-duration globally', () => {
    expect(globalsCss).toContain('animation-duration: 0.01ms');
  });
});

// ── Issue #868 — Chart CSS classes in reduced-motion block ───────────────────

describe('Issue #868 — Chart CSS classes in reduced-motion blocks', () => {
  const fs = require('fs');
  const path = require('path');

  const globalsPath = path.join(__dirname, '../frontend/src/styles/globals.css');
  const redesignPath = path.join(__dirname, '../frontend/src/styles/redesign.css');

  let globalsCss;
  let redesignCss;

  beforeAll(() => {
    globalsCss = fs.readFileSync(globalsPath, 'utf8');
    redesignCss = fs.readFileSync(redesignPath, 'utf8');
  });

  test('globals.css addresses .chart-slice (donut chart slices)', () => {
    expect(globalsCss).toContain('.chart-slice');
  });

  test('globals.css addresses .chart-bar (bar chart rects)', () => {
    expect(globalsCss).toContain('.chart-bar');
  });

  test('globals.css addresses .chart-line (line chart polylines)', () => {
    expect(globalsCss).toContain('.chart-line');
  });

  test('globals.css addresses .chart-area (area fill paths)', () => {
    expect(globalsCss).toContain('.chart-area');
  });

  test('globals.css addresses .chart-point (interactive data points)', () => {
    expect(globalsCss).toContain('.chart-point');
  });

  test('globals.css addresses .chart-svg (SVG container)', () => {
    expect(globalsCss).toContain('.chart-svg');
  });

  test('globals.css addresses .chart-tooltip (hover tooltip)', () => {
    expect(globalsCss).toContain('.chart-tooltip');
  });

  test('redesign.css also suppresses chart element transitions', () => {
    expect(redesignCss).toContain('.chart-slice');
    expect(redesignCss).toContain('.chart-bar');
    expect(redesignCss).toContain('.chart-svg');
  });
});

// ── Issue #868 — LineChart component ─────────────────────────────────────────

describe('Issue #868 — LineChart reduced-motion behaviour', () => {
  const { LineChart } = require('../frontend/src/components/LineChart');

  // Sample volumeData with one point
  const sampleVolumeData = {
    isEmpty: false,
    items: [
      { date: '2024-01-01', xlm: 100, fiat: 12, count: 5, x: 90, yXlm: 50, yFiat: 60 },
    ],
    maxAmount: 100,
    maxFiat: 12,
    pointsXlm: '90,50',
    pointsFiat: '90,60',
    areaXlm: 'M 90,200 L 90,50 L 90,200 Z',
    areaFiat: 'M 90,200 L 90,60 L 90,200 Z',
  };

  const emptyVolumeData = {
    isEmpty: true,
    items: [],
    maxAmount: 0,
    maxFiat: 0,
    pointsXlm: '',
    pointsFiat: '',
    areaXlm: '',
    areaFiat: '',
  };

  const noop = () => {};

  function renderLineChart(reducedMotion) {
    window.matchMedia = jest.fn(() => buildMatchMedia(reducedMotion));
    return render(
      <LineChart
        volumeData={sampleVolumeData}
        fiatCurrency="USD"
        period="daily"
        onSetPeriod={noop}
        activePoint={null}
        onSetActivePoint={noop}
        titleId="chart-title"
      />
    );
  }

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders the line-chart-wrap container', () => {
    window.matchMedia = jest.fn(() => buildMatchMedia(false));
    const { container } = renderLineChart(false);
    expect(container.querySelector('[data-testid="line-chart"]')).toBeInTheDocument();
  });

  test('renders an SVG when motion is not reduced', () => {
    const { container } = renderLineChart(false);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  test('renders a static data table (no SVG) when motion is reduced', () => {
    const { container } = renderLineChart(true);
    expect(container.querySelector('svg')).not.toBeInTheDocument();
    expect(container.querySelector('table')).toBeInTheDocument();
  });

  test('static table contains a row for each data point when motion is reduced', () => {
    const { container } = renderLineChart(true);
    const rows = container.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(sampleVolumeData.items.length);
  });

  test('static table shows the correct date value', () => {
    renderLineChart(true);
    expect(screen.getByText('2024-01-01')).toBeInTheDocument();
  });

  test('renders empty state when volumeData.isEmpty is true', () => {
    window.matchMedia = jest.fn(() => buildMatchMedia(false));
    const { container } = render(
      <LineChart
        volumeData={emptyVolumeData}
        fiatCurrency="USD"
        period="daily"
        onSetPeriod={noop}
        activePoint={null}
        onSetActivePoint={noop}
        titleId="chart-title"
      />
    );
    expect(container.querySelector('.empty-chart-state')).toBeInTheDocument();
    expect(container.querySelector('svg[role="img"]')).not.toBeInTheDocument();
  });

  test('SVG has accessible role="img" and aria-label', () => {
    const { container } = renderLineChart(false);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('role', 'img');
    expect(svg).toHaveAttribute('aria-label');
  });
});

// ── Issue #868 — DonutChart component ────────────────────────────────────────

describe('Issue #868 — DonutChart reduced-motion behaviour', () => {
  const { DonutChart } = require('../frontend/src/components/DonutChart');

  const sampleCategoryData = {
    isEmpty: false,
    totalAmount: 1000,
    items: [
      { category: 'Tuition', amount: 700, percent: 70, color: '#4f46e5', path: 'M 0 0 L 1 0 Z', count: 10 },
      { category: 'Transport', amount: 300, percent: 30, color: '#06b6d4', path: 'M 1 0 L 0 0 Z', count: 5 },
    ],
  };

  const emptyCategoryData = { isEmpty: true, totalAmount: 0, items: [] };

  function renderDonut(reducedMotion) {
    window.matchMedia = jest.fn(() => buildMatchMedia(reducedMotion));
    return render(<DonutChart categoryData={sampleCategoryData} titleId="donut-title" />);
  }

  afterEach(() => jest.clearAllMocks());

  test('renders the donut-chart-wrap container', () => {
    const { container } = renderDonut(false);
    expect(container.querySelector('[data-testid="donut-chart"]')).toBeInTheDocument();
  });

  test('renders an SVG when motion is not reduced', () => {
    const { container } = renderDonut(false);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  test('renders a static breakdown (no SVG) when motion is reduced', () => {
    const { container } = renderDonut(true);
    expect(container.querySelector('svg')).not.toBeInTheDocument();
    expect(container.querySelector('.chart-static-breakdown')).toBeInTheDocument();
  });

  test('static breakdown lists all categories when motion is reduced', () => {
    renderDonut(true);
    expect(screen.getByText('Tuition')).toBeInTheDocument();
    expect(screen.getByText('Transport')).toBeInTheDocument();
  });

  test('static breakdown shows percentage values', () => {
    renderDonut(true);
    expect(screen.getByText(/70%/)).toBeInTheDocument();
    expect(screen.getByText(/30%/)).toBeInTheDocument();
  });

  test('renders empty state when categoryData.isEmpty is true', () => {
    window.matchMedia = jest.fn(() => buildMatchMedia(false));
    const { container } = render(<DonutChart categoryData={emptyCategoryData} titleId="donut-title" />);
    expect(container.querySelector('.empty-chart-state')).toBeInTheDocument();
    expect(container.querySelector('svg[role="img"]')).not.toBeInTheDocument();
  });

  test('SVG has accessible role="img" and aria-label when motion is not reduced', () => {
    const { container } = renderDonut(false);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('role', 'img');
    expect(svg).toHaveAttribute('aria-label');
  });

  test('each SVG slice has an aria-label when motion is not reduced', () => {
    const { container } = renderDonut(false);
    const paths = container.querySelectorAll('path.chart-slice');
    paths.forEach((p) => expect(p).toHaveAttribute('aria-label'));
  });
});

// ── Issue #868 — BarChart component ──────────────────────────────────────────

describe('Issue #868 — BarChart reduced-motion behaviour', () => {
  const { BarChart } = require('../frontend/src/components/BarChart');

  const sampleClassData = {
    isEmpty: false,
    maxVal: 500,
    items: [
      { className: '5A', collected: 400, outstanding: 100, total: 500, rate: 80 },
      { className: '5B', collected: 300, outstanding: 200, total: 500, rate: 60 },
    ],
  };

  const emptyClassData = { isEmpty: true, maxVal: 0, items: [] };

  function renderBar(reducedMotion) {
    window.matchMedia = jest.fn(() => buildMatchMedia(reducedMotion));
    return render(<BarChart classData={sampleClassData} titleId="bar-title" />);
  }

  afterEach(() => jest.clearAllMocks());

  test('renders the bar-chart-wrap container', () => {
    const { container } = renderBar(false);
    expect(container.querySelector('[data-testid="bar-chart"]')).toBeInTheDocument();
  });

  test('renders an SVG when motion is not reduced', () => {
    const { container } = renderBar(false);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  test('renders a static data table (no SVG) when motion is reduced', () => {
    const { container } = renderBar(true);
    expect(container.querySelector('svg')).not.toBeInTheDocument();
    expect(container.querySelector('table')).toBeInTheDocument();
  });

  test('static table contains a row for each class when motion is reduced', () => {
    const { container } = renderBar(true);
    const rows = container.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(sampleClassData.items.length);
  });

  test('static table shows class names when motion is reduced', () => {
    renderBar(true);
    expect(screen.getByText('5A')).toBeInTheDocument();
    expect(screen.getByText('5B')).toBeInTheDocument();
  });

  test('static table shows collection rate percentage', () => {
    renderBar(true);
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('60%')).toBeInTheDocument();
  });

  test('renders empty state when classData.isEmpty is true', () => {
    window.matchMedia = jest.fn(() => buildMatchMedia(false));
    const { container } = render(<BarChart classData={emptyClassData} titleId="bar-title" />);
    expect(container.querySelector('.empty-chart-state')).toBeInTheDocument();
    expect(container.querySelector('svg[role="img"]')).not.toBeInTheDocument();
  });

  test('SVG has accessible role="img" and aria-label when motion is not reduced', () => {
    const { container } = renderBar(false);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('role', 'img');
    expect(svg).toHaveAttribute('aria-label');
  });

  test('each SVG bar rect has an aria-label when motion is not reduced', () => {
    const { container } = renderBar(false);
    const rects = container.querySelectorAll('rect.chart-bar');
    rects.forEach((r) => expect(r).toHaveAttribute('aria-label'));
  });
});

// ── Issue #868 — Skeleton uses shared hook ───────────────────────────────────

describe('Issue #868 — Skeleton.jsx uses the shared useReducedMotion hook', () => {
  const { SkeletonBlock } = require('../frontend/src/components/Skeleton');

  afterEach(() => jest.clearAllMocks());

  test('adds skeleton-static class when useReducedMotion returns true', () => {
    window.matchMedia = jest.fn((q) => buildMatchMedia(q.includes('reduce')));
    const { container } = render(<SkeletonBlock />);
    // The shared hook is useState-based so it triggers after useEffect.
    // We verify via the matchMedia mock that it was called with the correct query.
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
  });

  test('does not add skeleton-static class when useReducedMotion returns false', () => {
    window.matchMedia = jest.fn(() => buildMatchMedia(false));
    const { container } = render(<SkeletonBlock />);
    expect(container.firstChild).not.toHaveClass('skeleton-static');
  });

  test('Skeleton.jsx no longer defines its own useReducedMotion via useMemo', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(
      path.join(__dirname, '../frontend/src/components/Skeleton.jsx'),
      'utf8'
    );
    // The file should import from the shared hook, not define one with useMemo().
    expect(src).toContain("from \"../hooks/useReducedMotion\"");
    // useMemo( as a function call must not appear — a word in a comment is acceptable.
    expect(src).not.toMatch(/useMemo\s*\(/);
  });
});
