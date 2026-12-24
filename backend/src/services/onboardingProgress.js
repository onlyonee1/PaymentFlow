'use strict';

const ONBOARDING_STEPS = Object.freeze({
  CONNECT_WALLET: 1,
  CREATE_FEE_STRUCTURE: 2,
  ADD_STUDENTS: 3,
  TEST_PAYMENT: 4,
});

const TOTAL_ONBOARDING_STEPS = Object.keys(ONBOARDING_STEPS).length;

function defaultOnboardingState() {
  return {
    onboardingComplete: false,
    onboardingStep: 0,
    onboardingDismissed: false,
  };
}

function applyOnboardingPatch(current, patch) {
  const { step, dismissed } = patch;

  if (step !== undefined) {
    if (!Number.isInteger(step) || step < 1 || step > TOTAL_ONBOARDING_STEPS) {
      return {
        state: current,
        error: `step must be an integer between 1 and ${TOTAL_ONBOARDING_STEPS}`,
      };
    }

    const nextStep = Math.max(current.onboardingStep || 0, step);
    const complete = nextStep >= TOTAL_ONBOARDING_STEPS;
    return {
      state: {
        ...current,
        onboardingStep: nextStep,
        onboardingComplete: complete,
        onboardingDismissed: complete ? false : current.onboardingDismissed,
      },
      error: null,
    };
  }

  if (dismissed !== undefined) {
    if (typeof dismissed !== 'boolean') {
      return { state: current, error: 'dismissed must be a boolean' };
    }
    return {
      state: { ...current, onboardingDismissed: dismissed },
      error: null,
    };
  }

  return { state: current, error: 'At least one of step or dismissed is required' };
}

module.exports = {
  ONBOARDING_STEPS,
  TOTAL_ONBOARDING_STEPS,
  defaultOnboardingState,
  applyOnboardingPatch,
};
