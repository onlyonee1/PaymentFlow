/**
 * @jest-environment jsdom
 *
 * Issue #859 — align payment form validation messages with the backend error
 * taxonomy (docs/payment-error-taxonomy.md).
 *
 * Coverage:
 *   A. Exhaustive mapping parity between the backend TAXONOMY, the frontend
 *      ERROR_MESSAGES catalog, the English i18n errors catalog, and the
 *      message resolver actually used by the payment form.
 *   B. Field-level mapping: taxonomy codes resolve to the offending payment
 *      form input (amount / asset / student) or null for form-level codes.
 *   C. Unknown codes fall back to a stable generic message that still carries
 *      the raw code for support escalation.
 *   D. PaymentForm highlights the offending input (student field) for a
 *      STUDENT_NOT_FOUND rejection and clears the highlight when the user
 *      edits the field.
 *   E. PaymentConfirmationStep surfaces the mapped message for an
 *      INVALID_AMOUNT rejection, marks the fee-selection region invalid, and
 *      returns the user to the offending step with a retry affordance. A
 *      successful submission still reaches the result step.
 */

'use strict';

import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';

// ── Modules under test ────────────────────────────────────────────────────────

import ERROR_MESSAGES, { getErrorMessage, getPaymentErrorField } from '../frontend/src/utils/errorMessages';
import enLocale from '../frontend/src/i18n/locales/en';
import PaymentForm from '../frontend/src/components/PaymentForm';
import PaymentConfirmationStep from '../frontend/src/components/PaymentConfirmationStep';
import * as api from '../frontend/src/services/api';

const { TAXONOMY } = require('../backend/src/errors/paymentErrorTaxonomy');

// ── Shared mocks (mirrors tests/paymentFormComponent.test.js) ────────────────

jest.mock('../frontend/src/services/api');

jest.mock('../frontend/src/components/DisputeForm', () => ({
  __esModule: true,
  default: function MockDisputeForm() {
    return <div data-testid="dispute-form" />;
  },
}));

jest.mock('qrcode.react', () => ({
  QRCodeSVG: function MockQR({ value }) {
    return <svg data-testid="qr-code" aria-label={`QR code for ${value}`} />;
  },
}));

jest.mock('../frontend/src/hooks/useFiatConversion', () => ({
  useFiatConversion: () => ({ fiatAmount: null, rate: null, currency: 'USD', loading: false, error: null }),
}));

jest.mock('../frontend/src/i18n', () => ({
  __esModule: true,
  default: { t: (key) => key },
}));

beforeAll(() => {
  if (typeof global.TextEncoder === 'undefined') {
    const { TextEncoder, TextDecoder } = require('util');
    global.TextEncoder = TextEncoder;
    global.TextDecoder = TextDecoder;
  }
  Object.assign(navigator, {
    clipboard: { writeText: jest.fn().mockResolvedValue(undefined) },
  });
  global.XMLSerializer = class { serializeToString() { return '<svg/>'; } };
});

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
});

// ── A. Exhaustive taxonomy coverage ──────────────────────────────────────────

describe('#859 — exhaustive taxonomy mapping parity', () => {
  const taxonomyCodes = Object.keys(TAXONOMY).sort();

  it('the backend taxonomy exposes the documented code set', () => {
    expect(taxonomyCodes.length).toBeGreaterThanOrEqual(45);
    for (const documented of [
      'AMOUNT_TOO_LOW', 'UNSUPPORTED_ASSET', 'ASSET_NOT_ACCEPTED', 'STUDENT_NOT_FOUND',
      'UNAUTHORIZED', 'TOKEN_EXPIRED', 'TENANT_ACCESS_DENIED', 'DUPLICATE_PAYMENT_INTENT',
      'DUPLICATE_IDEMPOTENCY_KEY', 'STATE_CONFLICT', 'PROVIDER_ERROR', 'HORIZON_ERROR',
      'TX_SUBMISSION_FAILED', 'ONCHAIN_FAILURE', 'TRANSIENT_FAILURE', 'QUEUE_UNAVAILABLE',
      'RATE_LIMITED', 'REQUEST_TIMEOUT', 'MISSING_XDR', 'INVALID_MEMO', 'INTERNAL_ERROR',
    ]) {
      expect(taxonomyCodes).toContain(documented);
    }
  });

  it('every taxonomy code has a mapped human-readable frontend message', () => {
    for (const code of taxonomyCodes) {
      expect(typeof ERROR_MESSAGES[code]).toBe('string');
      expect(ERROR_MESSAGES[code].length).toBeGreaterThan(0);
    }
  });

  it('every taxonomy code has an entry in the English i18n errors catalog', () => {
    for (const code of taxonomyCodes) {
      expect(typeof enLocale.errors[code]).toBe('string');
      expect(enLocale.errors[code].length).toBeGreaterThan(0);
    }
  });

  it('i18n catalog text and the message catalog stay identical per code', () => {
    for (const code of taxonomyCodes) {
      expect(enLocale.errors[code]).toBe(ERROR_MESSAGES[code]);
    }
  });

  it('the resolver returns the catalog message for every taxonomy code', () => {
    for (const code of taxonomyCodes) {
      expect(getErrorMessage(code)).toBe(ERROR_MESSAGES[code]);
    }
  });

  it('messages never leak internals (stack traces, connection strings)', () => {
    for (const code of taxonomyCodes) {
      const message = getErrorMessage(code);
      expect(message).not.toMatch(/mongodb:\/\//i);
      expect(message).not.toMatch(/stack/i);
      expect(message).not.toMatch(/private key/i);
    }
  });
});

// ── B. Field-level mapping ────────────────────────────────────────────────────

describe('#859 — field-level mapping', () => {
  it('maps amount precision/limit codes to the amount input', () => {
    for (const code of ['INVALID_AMOUNT', 'AMOUNT_TOO_LOW', 'AMOUNT_TOO_HIGH', 'UNDERPAID', 'INVALID_FEE_CATEGORY']) {
      expect(getPaymentErrorField(code)).toBe('amount');
    }
  });

  it('maps asset codes to the asset input', () => {
    for (const code of ['UNSUPPORTED_ASSET', 'ASSET_NOT_ACCEPTED', 'INVALID_DESTINATION']) {
      expect(getPaymentErrorField(code)).toBe('asset');
    }
  });

  it('maps student/memo codes to the student input', () => {
    for (const code of ['STUDENT_NOT_FOUND', 'MISSING_MEMO', 'INVALID_MEMO', 'DUPLICATE_PAYMENT_INTENT']) {
      expect(getPaymentErrorField(code)).toBe('student');
    }
  });

  it('returns null for auth/provider/conflict/internal codes', () => {
    for (const code of ['UNAUTHORIZED', 'TOKEN_EXPIRED', 'FORBIDDEN', 'INTENT_MISMATCH', 'TENANT_ACCESS_DENIED',
      'PROVIDER_ERROR', 'HORIZON_ERROR', 'TX_SUBMISSION_FAILED', 'ONCHAIN_FAILURE', 'SYNC_IN_PROGRESS',
      'STATE_CONFLICT', 'TRANSIENT_FAILURE', 'QUEUE_UNAVAILABLE', 'RATE_LIMITED', 'REQUEST_TIMEOUT', 'INTERNAL_ERROR']) {
      expect(getPaymentErrorField(code)).toBeNull();
    }
  });
});

// ── C. Unknown-code fallback ──────────────────────────────────────────────────

describe('#859 — unknown code fallback', () => {
  it('keeps the stable generic message and appends the raw code', () => {
    const message = getErrorMessage('SOME_FUTURE_CODE');
    expect(message).toContain('An unexpected error occurred. Please try again.');
    expect(message).toContain('SOME_FUTURE_CODE');
  });

  it('does not append a code when none was provided', () => {
    expect(getErrorMessage(undefined, undefined)).toBe(
      'An unexpected error occurred. Please try again.'
    );
  });

  it('prefers a safe server-provided fallback message when present', () => {
    expect(getErrorMessage('SOME_FUTURE_CODE', 'Wallet temporarily unavailable')).toBe(
      'Wallet temporarily unavailable'
    );
  });
});

// ── D. PaymentForm field highlight ───────────────────────────────────────────

describe('#859 — PaymentForm highlights the offending input', () => {
  function rejectAllWith(code) {
    const err = new Error('rejected');
    err.response = { data: { code, error: '' } };
    api.getStudent.mockRejectedValue(err);
    api.getPaymentInstructions.mockRejectedValue(err);
    api.getStudentPayments.mockRejectedValue(err);
    api.getStudentBalance.mockRejectedValue(err);
    api.getPaymentPlan.mockRejectedValue(err);
    api.createPaymentIntent.mockRejectedValue(err);
  }

  it('marks the student ID input invalid for STUDENT_NOT_FOUND and shows the mapped message', async () => {
    rejectAllWith('STUDENT_NOT_FOUND');
    render(<PaymentForm initialStudentId="GHOST-STU" />);

    await waitFor(() => {
      const alert = document.querySelector('[role="alert"]');
      expect(alert).not.toBeNull();
    });

    const alert = document.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Student not found');

    const input = document.getElementById('sid');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toBe('payment-form-error');
  });

  it('clears the field highlight when the user edits the student ID', async () => {
    rejectAllWith('STUDENT_NOT_FOUND');
    render(<PaymentForm initialStudentId="GHOST-STU" />);

    await waitFor(() => {
      expect(document.querySelector('[role="alert"]')).not.toBeNull();
    });

    const input = document.getElementById('sid');
    fireEvent.change(input, { target: { value: 'STU-999' } });
    await act(async () => {});

    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('does not flag the student input for an amount-precision code', async () => {
    rejectAllWith('AMOUNT_TOO_LOW');
    render(<PaymentForm initialStudentId="STU-AMOUNT" />);

    await waitFor(() => {
      expect(document.querySelector('[role="alert"]')).not.toBeNull();
    });

    expect(document.getElementById('sid').hasAttribute('aria-invalid')).toBe(false);
  });
});

// ── E. PaymentConfirmationStep submission errors ──────────────────────────────

describe('#859 — PaymentConfirmationStep submission error mapping', () => {
  const STUDENT = { studentId: 'STU-001', name: 'Alice Test', class: 'Grade 1', feeAmount: 250 };
  const INSTRUCTIONS = {
    walletAddress: 'GWALLET',
    memo: 'STU-001',
    feeAmount: 250,
    acceptedAssets: [{ code: 'XLM', displayName: 'Stellar Lumens' }],
  };

  it('surfaces the mapped INVALID_AMOUNT message, marks the fee region invalid, and returns to step 1', async () => {
    api.submitPayment.mockRejectedValue({
      response: { data: { code: 'INVALID_AMOUNT', error: '' } },
    });

    render(<PaymentConfirmationStep student={STUDENT} instructions={INSTRUCTIONS} />);

    // Step 1 is visible initially.
    fireEvent.click(screen.getByRole('button', { name: /proceed to review and confirmation step/i }));

    const confirmButton = await screen.findByTestId('confirm-payment-button');
    fireEvent.click(confirmButton);

    const alert = await screen.findByTestId('payment-submit-error');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert.textContent).toContain('The amount entered is not valid.');
    expect(alert.textContent).toContain('Retry');

    // The offending step is back on screen and its region is flagged invalid.
    expect(screen.getByRole('button', { name: /proceed to review and confirmation step/i })).toBeInTheDocument();
    const region = screen.getByTestId('fee-selection-region');
    expect(region).toHaveAttribute('aria-invalid', 'true');
  });

  it('flags the asset region for ASSET_NOT_ACCEPTED without losing the message', async () => {
    api.submitPayment.mockRejectedValue({
      response: { data: { code: 'ASSET_NOT_ACCEPTED', error: '' } },
    });

    render(<PaymentConfirmationStep student={STUDENT} instructions={INSTRUCTIONS} />);
    fireEvent.click(screen.getByRole('button', { name: /proceed to review and confirmation step/i }));
    fireEvent.click(await screen.findByTestId('confirm-payment-button'));

    const alert = await screen.findByTestId('payment-submit-error');
    expect(alert.textContent).toContain('This school does not accept the asset used.');
    expect(screen.getByTestId('fee-selection-region')).toHaveAttribute('aria-invalid', 'true');
  });

  it('still reaches the result step when submission succeeds', async () => {
    api.submitPayment.mockResolvedValue({ data: { txHash: 'abc' } });

    render(<PaymentConfirmationStep student={STUDENT} instructions={INSTRUCTIONS} />);
    fireEvent.click(screen.getByRole('button', { name: /proceed to review and confirmation step/i }));
    fireEvent.click(await screen.findByTestId('confirm-payment-button'));

    await waitFor(() => {
      expect(screen.getByText(/Payment Submitted Successfully/i)).toBeInTheDocument();
    });
    expect(screen.queryByTestId('payment-submit-error')).toBeNull();
  });
});
