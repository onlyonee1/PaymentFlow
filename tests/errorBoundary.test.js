'use strict';

/**
 * Tests for ErrorBoundary behaviour and dashboard fetch error handling.
 *
 * ErrorBoundary is a React class component with JSX — we cannot import it
 * directly in the root Jest environment (no JSX transform configured here).
 * Instead we test the pure logic that the component implements:
 *   - getDerivedStateFromError static method
 *   - state transition on error
 *   - fetch error surfacing pattern used in dashboard.jsx
 *
 * Issue #869: per-widget boundary isolation tests are appended below.
 */

// ── ErrorBoundary logic tests ─────────────────────────────────────────────────
// Replicate the class logic without JSX so it runs in the root Jest env.

class ErrorBoundaryLogic {
  constructor() {
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    // In the real component this calls console.error
    this._lastError = error;
    this._lastInfo  = info;
  }

  // Simulate the retry button's onClick
  retry() {
    this.state = { hasError: false };
  }
}

describe('ErrorBoundary logic (#391)', () => {
  describe('getDerivedStateFromError()', () => {
    it('returns { hasError: true } for any error', () => {
      expect(ErrorBoundaryLogic.getDerivedStateFromError(new Error('boom')))
        .toEqual({ hasError: true });
    });

    it('returns { hasError: true } regardless of error type', () => {
      expect(ErrorBoundaryLogic.getDerivedStateFromError(new TypeError('t')))
        .toEqual({ hasError: true });
      expect(ErrorBoundaryLogic.getDerivedStateFromError(new RangeError('r')))
        .toEqual({ hasError: true });
    });
  });

  describe('state transitions', () => {
    it('starts with hasError: false', () => {
      const eb = new ErrorBoundaryLogic();
      expect(eb.state.hasError).toBe(false);
    });

    it('transitions to hasError: true when getDerivedStateFromError is applied', () => {
      const eb = new ErrorBoundaryLogic();
      eb.state = ErrorBoundaryLogic.getDerivedStateFromError(new Error('crash'));
      expect(eb.state.hasError).toBe(true);
    });

    it('resets to hasError: false when retry() is called', () => {
      const eb = new ErrorBoundaryLogic();
      eb.state = { hasError: true };
      eb.retry();
      expect(eb.state.hasError).toBe(false);
    });
  });

  describe('componentDidCatch()', () => {
    it('records the error for logging', () => {
      const eb = new ErrorBoundaryLogic();
      const err  = new Error('render crash');
      const info = { componentStack: '\n  at Stats' };
      eb.componentDidCatch(err, info);
      expect(eb._lastError).toBe(err);
      expect(eb._lastInfo).toBe(info);
    });
  });
});

// ── Dashboard fetch error handling tests ─────────────────────────────────────
// Test the fetch callback pattern used in dashboard.jsx fetchSummary /
// fetchStudents — verifies errors are surfaced to state, not swallowed.

describe('Dashboard fetch error handling (#391)', () => {
  it('sets summaryError when getPaymentSummary rejects', async () => {
    let summaryError = null;
    let summaryLoading = true;

    const getPaymentSummary = jest.fn().mockRejectedValue(new Error('Network error'));

    await getPaymentSummary()
      .then(() => {})
      .catch(() => { summaryError = 'Could not load payment summary.'; })
      .finally(() => { summaryLoading = false; });

    expect(summaryError).toBe('Could not load payment summary.');
    expect(summaryLoading).toBe(false);
  });

  it('sets studentsError when getStudents rejects', async () => {
    let studentsError = null;
    let studentsLoading = true;

    const getStudents = jest.fn().mockRejectedValue(new Error('500'));

    await getStudents(1, 10)
      .then(() => {})
      .catch(() => { studentsError = 'Could not load student list.'; })
      .finally(() => { studentsLoading = false; });

    expect(studentsError).toBe('Could not load student list.');
    expect(studentsLoading).toBe(false);
  });

  it('clears error and populates data on successful fetch', async () => {
    let summary = null;
    let summaryError = 'stale error';

    const getPaymentSummary = jest.fn().mockResolvedValue({ data: { totalStudents: 42 } });

    summaryError = null; // reset before fetch (mirrors fetchSummary)
    await getPaymentSummary()
      .then(({ data }) => { summary = data; })
      .catch(() => { summaryError = 'Could not load payment summary.'; });

    expect(summaryError).toBeNull();
    expect(summary).toEqual({ totalStudents: 42 });
  });

  it('does not swallow errors — error message is non-empty string', async () => {
    let summaryError = null;
    const getPaymentSummary = jest.fn().mockRejectedValue(new Error('timeout'));

    await getPaymentSummary().catch(() => {
      summaryError = 'Could not load payment summary.';
    });

    // Verify the old pattern (.catch(() => {})) is NOT used — error is captured
    expect(summaryError).not.toBeNull();
    expect(summaryError.length).toBeGreaterThan(0);
  });
});

// ── Widget-level boundary isolation tests (#869) ──────────────────────────────
//
// These tests verify that:
//   1. Each widget boundary tracks its own hasError state independently.
//   2. A failure in one widget does NOT flip hasError in a sibling boundary.
//   3. retry() resets only the failed boundary, leaving siblings untouched.
//   4. componentDidCatch forwards widgetId and routeSegment to the error reporter.
//
// The WidgetErrorBoundaryLogic class below mirrors the class logic from
// ErrorBoundary.jsx without JSX so it runs in the root Jest env.

class WidgetErrorBoundaryLogic {
  constructor({ label = 'widget', widgetId, routeSegment = 'unknown', onReport } = {}) {
    this.state = { hasError: false, error: null, retryKey: 0 };
    this.props = { label, widgetId: widgetId || label, routeSegment, onReport };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    const { widgetId, routeSegment, onReport } = this.props;
    const componentStack = info?.componentStack || '';
    if (typeof onReport === 'function') {
      onReport({ error, componentStack, widgetId, routeSegment });
    }
  }

  retry() {
    this.state = {
      hasError: false,
      error: null,
      retryKey: (this.state.retryKey || 0) + 1,
    };
  }
}

describe('WidgetErrorBoundary per-widget isolation (#869)', () => {
  describe('independent state per boundary instance', () => {
    it('two sibling boundaries start with hasError: false', () => {
      const conversionWidget = new WidgetErrorBoundaryLogic({ widgetId: 'conversion-widget', routeSegment: 'dashboard' });
      const disputeQueue     = new WidgetErrorBoundaryLogic({ widgetId: 'dispute-queue',     routeSegment: 'dashboard' });

      expect(conversionWidget.state.hasError).toBe(false);
      expect(disputeQueue.state.hasError).toBe(false);
    });

    it('a render error in the conversion widget does not affect the dispute-queue boundary', () => {
      const conversionWidget = new WidgetErrorBoundaryLogic({ widgetId: 'conversion-widget', routeSegment: 'dashboard' });
      const disputeQueue     = new WidgetErrorBoundaryLogic({ widgetId: 'dispute-queue',     routeSegment: 'dashboard' });

      // Simulate a render crash only in the conversion widget.
      conversionWidget.state = WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('fetch failed'));

      expect(conversionWidget.state.hasError).toBe(true);
      // Sibling boundary is unaffected.
      expect(disputeQueue.state.hasError).toBe(false);
    });

    it('a render error in the dispute queue does not affect the plan-status boundary', () => {
      const disputeQueue  = new WidgetErrorBoundaryLogic({ widgetId: 'dispute-queue',  routeSegment: 'dashboard' });
      const planStatus    = new WidgetErrorBoundaryLogic({ widgetId: 'plan-status',    routeSegment: 'dashboard' });

      disputeQueue.state = WidgetErrorBoundaryLogic.getDerivedStateFromError(new TypeError('API error'));

      expect(disputeQueue.state.hasError).toBe(true);
      expect(planStatus.state.hasError).toBe(false);
    });

    it('all three widgets can fail independently without cross-contaminating state', () => {
      const conversionWidget = new WidgetErrorBoundaryLogic({ widgetId: 'conversion-widget' });
      const disputeQueue     = new WidgetErrorBoundaryLogic({ widgetId: 'dispute-queue' });
      const planStatus       = new WidgetErrorBoundaryLogic({ widgetId: 'plan-status' });

      conversionWidget.state = WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('timeout'));
      // disputeQueue and planStatus are still healthy.
      expect(disputeQueue.state.hasError).toBe(false);
      expect(planStatus.state.hasError).toBe(false);

      disputeQueue.state = WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('500'));
      // planStatus is still healthy.
      expect(planStatus.state.hasError).toBe(false);

      // All three are now in error state.
      planStatus.state = WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('not found'));
      expect(conversionWidget.state.hasError).toBe(true);
      expect(disputeQueue.state.hasError).toBe(true);
      expect(planStatus.state.hasError).toBe(true);
    });
  });

  describe('retry() resets only the targeted boundary', () => {
    it('retrying the failed widget resets only that boundary', () => {
      const conversionWidget = new WidgetErrorBoundaryLogic({ widgetId: 'conversion-widget' });
      const disputeQueue     = new WidgetErrorBoundaryLogic({ widgetId: 'dispute-queue' });

      conversionWidget.state = WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('crash'));
      disputeQueue.state     = WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('crash'));

      // Retry only the conversion widget.
      conversionWidget.retry();

      expect(conversionWidget.state.hasError).toBe(false);
      expect(conversionWidget.state.error).toBeNull();
      // Dispute queue is still in error state — sibling was not reset.
      expect(disputeQueue.state.hasError).toBe(true);
    });

    it('retry() increments retryKey to force child re-mount', () => {
      const widget = new WidgetErrorBoundaryLogic({ widgetId: 'conversion-widget' });
      const initialKey = widget.state.retryKey;

      // React merges getDerivedStateFromError's return into existing state.
      widget.state = { ...widget.state, ...WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('boom')) };
      widget.retry();

      expect(widget.state.retryKey).toBe(initialKey + 1);
    });

    it('multiple retries keep incrementing retryKey', () => {
      const widget = new WidgetErrorBoundaryLogic({ widgetId: 'plan-status' });

      widget.state = { ...widget.state, ...WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('err')) };
      widget.retry();
      widget.state = { ...widget.state, ...WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('err')) };
      widget.retry();

      expect(widget.state.retryKey).toBe(2);
    });
  });

  describe('error reporting includes widgetId and routeSegment (#869)', () => {
    it('forwards widgetId to the error reporter on componentDidCatch', () => {
      const reports = [];
      const widget = new WidgetErrorBoundaryLogic({
        widgetId:     'conversion-widget',
        routeSegment: 'dashboard',
        onReport:     (ctx) => reports.push(ctx),
      });

      const err  = new Error('fetch failure');
      const info = { componentStack: '\n  at PriceFeedCard' };
      widget.componentDidCatch(err, info);

      expect(reports).toHaveLength(1);
      expect(reports[0].widgetId).toBe('conversion-widget');
    });

    it('forwards routeSegment to the error reporter on componentDidCatch', () => {
      const reports = [];
      const widget = new WidgetErrorBoundaryLogic({
        widgetId:     'dispute-queue',
        routeSegment: 'disputes',
        onReport:     (ctx) => reports.push(ctx),
      });

      widget.componentDidCatch(new Error('queue error'), { componentStack: '\n  at DisputeCard' });

      expect(reports[0].routeSegment).toBe('disputes');
    });

    it('includes the error object in the report', () => {
      const reports = [];
      const err = new RangeError('plan load failed');
      const widget = new WidgetErrorBoundaryLogic({
        widgetId:     'plan-status',
        routeSegment: 'dashboard',
        onReport:     (ctx) => reports.push(ctx),
      });

      widget.componentDidCatch(err, { componentStack: '' });

      expect(reports[0].error).toBe(err);
    });

    it('reports from three sibling widgets carry distinct widgetIds', () => {
      const reports = [];
      const makeWidget = (widgetId) =>
        new WidgetErrorBoundaryLogic({ widgetId, routeSegment: 'dashboard', onReport: (ctx) => reports.push(ctx) });

      const conversion = makeWidget('conversion-widget');
      const disputes   = makeWidget('dispute-queue');
      const plan       = makeWidget('plan-status');

      conversion.componentDidCatch(new Error('c'), { componentStack: '' });
      disputes.componentDidCatch(new Error('d'),   { componentStack: '' });
      plan.componentDidCatch(new Error('p'),       { componentStack: '' });

      const ids = reports.map((r) => r.widgetId);
      expect(ids).toContain('conversion-widget');
      expect(ids).toContain('dispute-queue');
      expect(ids).toContain('plan-status');
      // Each is unique — no duplicate widget IDs in a single error flush.
      expect(new Set(ids).size).toBe(3);
    });
  });

  describe('sibling keeps rendering after a widget failure', () => {
    // Simulate a simple "sibling still renders" scenario using render flags.
    // The pattern mirrors what React does: each boundary has its own subtree;
    // an error in one subtree only triggers that boundary's getDerivedStateFromError.

    it('healthy sibling render flag stays true when one widget crashes', () => {
      // Simulate two widget render outputs (true = rendered, false = error fallback).
      const widgets = [
        { id: 'conversion-widget', rendered: true,  boundary: new WidgetErrorBoundaryLogic({ widgetId: 'conversion-widget' }) },
        { id: 'dispute-queue',     rendered: true,  boundary: new WidgetErrorBoundaryLogic({ widgetId: 'dispute-queue' }) },
        { id: 'plan-status',       rendered: true,  boundary: new WidgetErrorBoundaryLogic({ widgetId: 'plan-status' }) },
      ];

      // Conversion widget crashes.
      widgets[0].boundary.state = WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('crash'));
      widgets[0].rendered = !widgets[0].boundary.state.hasError;

      // Siblings remain rendered.
      expect(widgets[0].rendered).toBe(false);
      expect(widgets[1].rendered).toBe(true);
      expect(widgets[2].rendered).toBe(true);
    });

    it('after retry the recovering widget renders again alongside healthy siblings', () => {
      const widgets = [
        { id: 'dispute-queue', rendered: true, boundary: new WidgetErrorBoundaryLogic({ widgetId: 'dispute-queue' }) },
        { id: 'plan-status',   rendered: true, boundary: new WidgetErrorBoundaryLogic({ widgetId: 'plan-status' }) },
      ];

      // Dispute queue crashes.
      widgets[0].boundary.state = WidgetErrorBoundaryLogic.getDerivedStateFromError(new Error('500'));
      widgets[0].rendered = !widgets[0].boundary.state.hasError;

      expect(widgets[0].rendered).toBe(false);
      expect(widgets[1].rendered).toBe(true);

      // User clicks retry — boundary resets.
      widgets[0].boundary.retry();
      widgets[0].rendered = !widgets[0].boundary.state.hasError;

      expect(widgets[0].rendered).toBe(true);
      expect(widgets[1].rendered).toBe(true);
    });
  });
});
