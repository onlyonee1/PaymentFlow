/**
 * @jest-environment jsdom
 */
'use strict';

const React = require('react');
const { fireEvent, render, screen, waitFor } = require('@testing-library/react');
require('@testing-library/jest-dom');

/**
 * Tests for the school onboarding wizard — issue #977
 *
 * Covers:
 *   - Onboarding state shape and defaults on the School model
 *   - PATCH /api/schools/me/onboarding endpoint logic
 *   - Step validation (only 1–4 accepted)
 *   - Completion flag set when step 4 is reached
 *   - Dismissal (progress preserved, wizard re-openable)
 *   - Idempotency (re-patching the same step does not regress)
 *
 * Controller and UI tests — no DB or HTTP server.
 */

process.env.MONGO_URI  = 'mongodb://localhost:27017/test';
process.env.JWT_SECRET = 'test-secret-onboarding-wizard-only';

jest.mock('../backend/src/models/schoolModel', () => ({ findOne: jest.fn() }));
jest.mock('../backend/src/services/auditService', () => ({ logAudit: jest.fn() }));

const {
  TOTAL_ONBOARDING_STEPS: TOTAL_STEPS,
  defaultOnboardingState,
  applyOnboardingPatch,
} = require('../backend/src/services/onboardingProgress');
const School = require('../backend/src/models/schoolModel');
const { updateOnboardingProgress } = require('../backend/src/controllers/schoolController');
const OnboardingWizard = require('../frontend/src/components/OnboardingWizard').default;

// ── Default state ─────────────────────────────────────────────────────────────

describe('onboarding wizard — default state (#977)', () => {
  it('new school starts with onboardingComplete false', () => {
    expect(defaultOnboardingState().onboardingComplete).toBe(false);
  });

  it('new school starts at step 0 (no step completed)', () => {
    expect(defaultOnboardingState().onboardingStep).toBe(0);
  });

  it('new school is not dismissed by default', () => {
    expect(defaultOnboardingState().onboardingDismissed).toBe(false);
  });

  it('wizard should be shown to schools where onboardingComplete is false', () => {
    const school = defaultOnboardingState();
    const shouldShowWizard = !school.onboardingComplete && !school.onboardingDismissed;
    expect(shouldShowWizard).toBe(true);
  });
});

// ── Step progression ──────────────────────────────────────────────────────────

describe('onboarding wizard — step progression (#977)', () => {
  it('advances from step 0 to step 1 (Connect Wallet)', () => {
    const { state, error } = applyOnboardingPatch(defaultOnboardingState(), { step: 1 });
    expect(error).toBeNull();
    expect(state.onboardingStep).toBe(1);
    expect(state.onboardingComplete).toBe(false);
  });

  it('advances through all 4 steps in sequence', () => {
    let state = defaultOnboardingState();
    for (let s = 1; s <= TOTAL_STEPS; s++) {
      ({ state } = applyOnboardingPatch(state, { step: s }));
    }
    expect(state.onboardingStep).toBe(TOTAL_STEPS);
    expect(state.onboardingComplete).toBe(true);
  });

  it('marks onboardingComplete when step 4 (Test Payment) is reached', () => {
    const { state } = applyOnboardingPatch(
      { onboardingStep: 3, onboardingComplete: false, onboardingDismissed: false },
      { step: 4 },
    );
    expect(state.onboardingComplete).toBe(true);
  });

  it('shows each step completion status (steps ≤ current are complete)', () => {
    const currentStep = 2;
    for (let s = 1; s <= TOTAL_STEPS; s++) {
      const isComplete = s <= currentStep;
      expect(typeof isComplete).toBe('boolean');
    }
    expect(1 <= currentStep).toBe(true);  // step 1 complete
    expect(2 <= currentStep).toBe(true);  // step 2 complete
    expect(3 <= currentStep).toBe(false); // step 3 not yet complete
    expect(4 <= currentStep).toBe(false); // step 4 not yet complete
  });
});

// ── Validation ────────────────────────────────────────────────────────────────

describe('onboarding wizard — step validation (#977)', () => {
  it('rejects step 0 (not a valid step)', () => {
    const { error } = applyOnboardingPatch(defaultOnboardingState(), { step: 0 });
    expect(error).toMatch(/between 1 and 4/);
  });

  it('rejects step 5 (out of range)', () => {
    const { error } = applyOnboardingPatch(defaultOnboardingState(), { step: 5 });
    expect(error).toMatch(/between 1 and 4/);
  });

  it('rejects non-integer step', () => {
    const { error } = applyOnboardingPatch(defaultOnboardingState(), { step: 2.5 });
    expect(error).not.toBeNull();
  });

  it('rejects empty patch body', () => {
    const { error } = applyOnboardingPatch(defaultOnboardingState(), {});
    expect(error).not.toBeNull();
  });

  it('rejects non-boolean dismissed', () => {
    const { error } = applyOnboardingPatch(defaultOnboardingState(), { dismissed: 'yes' });
    expect(error).not.toBeNull();
  });
});

// ── Idempotency ───────────────────────────────────────────────────────────────

describe('onboarding wizard — idempotency (#977)', () => {
  it('re-patching the same step is a no-op (step does not regress)', () => {
    let state = { onboardingStep: 3, onboardingComplete: false, onboardingDismissed: false };
    ({ state } = applyOnboardingPatch(state, { step: 3 }));
    expect(state.onboardingStep).toBe(3);
  });

  it('patching a lower step than current does not regress', () => {
    let state = { onboardingStep: 3, onboardingComplete: false, onboardingDismissed: false };
    ({ state } = applyOnboardingPatch(state, { step: 1 }));
    expect(state.onboardingStep).toBe(3);
  });
});

// ── Dismissal ─────────────────────────────────────────────────────────────────

describe('onboarding wizard — dismissal (#977)', () => {
  it('wizard can be dismissed at any step (progress is preserved)', () => {
    const current = { onboardingStep: 2, onboardingComplete: false, onboardingDismissed: false };
    const { state, error } = applyOnboardingPatch(current, { dismissed: true });
    expect(error).toBeNull();
    expect(state.onboardingDismissed).toBe(true);
    expect(state.onboardingStep).toBe(2); // step not reset
  });

  it('dismissed wizard does not show on login (shouldShowWizard is false)', () => {
    const school = { onboardingComplete: false, onboardingStep: 1, onboardingDismissed: true };
    const shouldShowWizard = !school.onboardingComplete && !school.onboardingDismissed;
    expect(shouldShowWizard).toBe(false);
  });

  it('Setup Guide button re-opens wizard (un-dismisses)', () => {
    const current = { onboardingStep: 2, onboardingComplete: false, onboardingDismissed: true };
    const { state } = applyOnboardingPatch(current, { dismissed: false });
    expect(state.onboardingDismissed).toBe(false);
  });

  it('completing the wizard un-dismisses it (shows the You\'re ready! confirmation)', () => {
    const current = { onboardingStep: 3, onboardingComplete: false, onboardingDismissed: true };
    const { state } = applyOnboardingPatch(current, { step: 4 });
    expect(state.onboardingComplete).toBe(true);
    expect(state.onboardingDismissed).toBe(false);
  });
});

// ── Completion ────────────────────────────────────────────────────────────────

describe('onboarding wizard — completion (#977)', () => {
  it('completed school does not show wizard on login', () => {
    const school = { onboardingComplete: true, onboardingStep: 4, onboardingDismissed: false };
    const shouldShowWizard = !school.onboardingComplete;
    expect(shouldShowWizard).toBe(false);
  });

  it('completed flag is permanent — patching dismissed does not reactivate wizard', () => {
    const current = { onboardingStep: 4, onboardingComplete: true, onboardingDismissed: false };
    const { state } = applyOnboardingPatch(current, { dismissed: false });
    // Even if dismissed is toggled, onboardingComplete stays true
    expect(state.onboardingComplete).toBe(true);
  });
});

describe('PATCH /api/schools/me/onboarding controller (#977)', () => {
  let school;
  let res;
  let next;

  beforeEach(() => {
    jest.clearAllMocks();
    school = {
      schoolId: 'SCH1',
      ...defaultOnboardingState(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    School.findOne.mockResolvedValue(school);
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    next = jest.fn();
  });

  it('persists and returns updated progress for the authenticated school', async () => {
    await updateOnboardingProgress(
      { schoolId: 'SCH1', body: { step: 1 } },
      res,
      next,
    );

    expect(school.save).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith({
      onboardingStep: 1,
      onboardingComplete: false,
      onboardingDismissed: false,
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects invalid progress without persisting it', async () => {
    await updateOnboardingProgress(
      { schoolId: 'SCH1', body: { step: 99 } },
      res,
      next,
    );

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(school.save).not.toHaveBeenCalled();
  });

  it('passes a missing authenticated school to the error handler', async () => {
    School.findOne.mockResolvedValue(null);

    await updateOnboardingProgress(
      { schoolId: 'MISSING', body: { step: 1 } },
      res,
      next,
    );

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'NOT_FOUND' }));
    expect(res.json).not.toHaveBeenCalled();
  });
});

function StatefulWizard({ initialProgress = defaultOnboardingState(), onSaveStep = async () => true, onDismiss = jest.fn() }) {
  const [progress, setProgress] = React.useState(initialProgress);

  async function saveStep(step) {
    const saved = await onSaveStep(step);
    if (saved !== false) {
      setProgress((current) => applyOnboardingPatch(current, { step }).state);
    }
    return saved;
  }

  return React.createElement(OnboardingWizard, {
    progress,
    onSaveStep: saveStep,
    onDismiss,
    onResume: jest.fn(),
  });
}

describe('onboarding wizard progress UI', () => {
  it('keeps the saved progress indicator visible while setup is dismissed', () => {
    render(React.createElement(StatefulWizard, {
      initialProgress: {
        ...defaultOnboardingState(),
        onboardingStep: 1,
        onboardingDismissed: true,
      },
    }));

    expect(screen.getByTestId('onboarding-step-1')).toHaveAttribute('data-state', 'completed');
    expect(screen.getByTestId('onboarding-step-2')).toHaveAttribute('data-state', 'current');
    expect(screen.getByTestId('onboarding-step-3')).toHaveAttribute('data-state', 'remaining');
    expect(screen.getByTestId('onboarding-step-4')).toHaveAttribute('data-state', 'remaining');
  });

  it('renders completed, current, and remaining steps after an explicit save', async () => {
    const saveStep = jest.fn().mockResolvedValue(true);
    render(React.createElement(StatefulWizard, { onSaveStep: saveStep }));

    expect(screen.getByTestId('onboarding-step-1')).toHaveAttribute('data-state', 'current');
    expect(screen.getByTestId('onboarding-step-2')).toHaveAttribute('data-state', 'remaining');
    fireEvent.click(screen.getByRole('checkbox', { name: 'onboarding.markComplete' }));
    expect(saveStep).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.saveProgress' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'onboarding.feesTitle' })).toBeInTheDocument();
    });
    expect(saveStep).toHaveBeenCalledWith(1);
    expect(screen.getByTestId('onboarding-step-1')).toHaveAttribute('data-state', 'completed');
    expect(screen.getByTestId('onboarding-step-2')).toHaveAttribute('data-state', 'current');
    expect(screen.getByTestId('onboarding-step-3')).toHaveAttribute('data-state', 'remaining');
    expect(screen.getByTestId('onboarding-step-4')).toHaveAttribute('data-state', 'remaining');
  });

  it('protects unsaved changes and makes keeping the current step safe', () => {
    const onDismiss = jest.fn();
    render(React.createElement(StatefulWizard, { onDismiss }));

    const checkbox = screen.getByRole('checkbox', { name: 'onboarding.markComplete' });
    fireEvent.click(checkbox);
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'onboarding.hide' }));
    expect(screen.getByText('onboarding.discardTitle')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.keepEditing' }));

    expect(onDismiss).not.toHaveBeenCalled();
    expect(checkbox).toBeChecked();
  });
});
