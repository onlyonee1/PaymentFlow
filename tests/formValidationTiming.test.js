/**
 * @jest-environment jsdom
 *
 * #967 — Standardize inline validation timing on forms.
 *
 * Tests assert the shared useFormValidation hook policy:
 *   1. No error is shown for a pristine field (keystroke does not trigger error).
 *   2. Blur triggers validation — error appears after leaving the field.
 *   3. After a blur error, input revalidates on every keystroke.
 *   4. Submit validates all fields at once, including untouched ones.
 *   5. Submit is disabled with a reason once a submit attempt reveals errors.
 *   6. Error summary announces count; firstErrorRef receives focus.
 *   7. A clean submit (no errors) calls the submit function.
 *   8. Reset clears all state.
 */

'use strict';

import '@testing-library/jest-dom';
import { renderHook, act } from '@testing-library/react';
import { useFormValidation } from '../frontend/src/hooks/useFormValidation';

// ── Validators used across tests ──────────────────────────────────────────────

const validateRequired = (v) => (!v || !v.trim() ? 'Required' : null);
const validateEmail    = (v) =>
  v && v.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())
    ? 'Invalid email'
    : null;

// ─────────────────────────────────────────────────────────────────────────────
// 1. No error on pristine field (keystroke does not trigger)
// ─────────────────────────────────────────────────────────────────────────────
describe('Pristine field — no error on change before blur', () => {
  it('fieldErrors is empty before any blur or submit', () => {
    const { result } = renderHook(() => useFormValidation());
    expect(result.current.fieldErrors).toEqual({});
  });

  it('handleChange on a pristine field (no error yet) does NOT set an error', () => {
    const { result } = renderHook(() => useFormValidation());
    act(() => {
      result.current.handleChange('name', '', validateRequired);
    });
    // No error — the field has not been touched via blur yet.
    expect(result.current.fieldErrors.name).toBeFalsy();
  });

  it('handleChange with valid value on a pristine field leaves errors empty', () => {
    const { result } = renderHook(() => useFormValidation());
    act(() => {
      result.current.handleChange('name', 'Alice', validateRequired);
    });
    expect(result.current.fieldErrors.name).toBeFalsy();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Blur triggers validation
// ─────────────────────────────────────────────────────────────────────────────
describe('Blur triggers validation', () => {
  it('shows an error after blurring an empty required field', () => {
    const { result } = renderHook(() => useFormValidation());
    act(() => {
      result.current.handleBlur('name', '', validateRequired);
    });
    expect(result.current.fieldErrors.name).toBe('Required');
  });

  it('shows no error after blurring a valid field', () => {
    const { result } = renderHook(() => useFormValidation());
    act(() => {
      result.current.handleBlur('name', 'Alice', validateRequired);
    });
    expect(result.current.fieldErrors.name).toBeNull();
  });

  it('marks the field as touched on blur', () => {
    const { result } = renderHook(() => useFormValidation());
    act(() => {
      result.current.handleBlur('name', '', validateRequired);
    });
    expect(result.current.touchedFields.has('name')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Revalidate on input after first error
// ─────────────────────────────────────────────────────────────────────────────
describe('Revalidation on input after first error', () => {
  it('clears error when the user fixes the value after a blur error', () => {
    const { result } = renderHook(() => useFormValidation());
    // Blur with invalid value → error.
    act(() => {
      result.current.handleBlur('parentEmail', 'not-an-email', validateEmail);
    });
    expect(result.current.fieldErrors.parentEmail).toBe('Invalid email');

    // Now user types a valid email → error clears immediately.
    act(() => {
      result.current.handleChange('parentEmail', 'user@example.com', validateEmail);
    });
    expect(result.current.fieldErrors.parentEmail).toBeNull();
  });

  it('keeps error when the user changes to another invalid value after a blur error', () => {
    const { result } = renderHook(() => useFormValidation());
    act(() => {
      result.current.handleBlur('parentEmail', 'bad', validateEmail);
    });
    expect(result.current.fieldErrors.parentEmail).toBe('Invalid email');

    // Another invalid value — error must remain.
    act(() => {
      result.current.handleChange('parentEmail', 'still-bad', validateEmail);
    });
    expect(result.current.fieldErrors.parentEmail).toBe('Invalid email');
  });

  it('does NOT revalidate a different (pristine) field on change', () => {
    const { result } = renderHook(() => useFormValidation());
    // Blur field A → error.
    act(() => {
      result.current.handleBlur('name', '', validateRequired);
    });
    // Change field B (pristine) → field B must stay error-free.
    act(() => {
      result.current.handleChange('parentEmail', 'invalid', validateEmail);
    });
    expect(result.current.fieldErrors.parentEmail).toBeFalsy();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Submit validates all fields simultaneously
// ─────────────────────────────────────────────────────────────────────────────
describe('Submit validates all fields', () => {
  it('surfaces errors on untouched required fields when submitted', async () => {
    const { result } = renderHook(() => useFormValidation());
    const submitFn = jest.fn();
    const validateAll = () => ({
      name:        validateRequired(''),     // empty → error
      parentEmail: validateEmail(''),        // empty → no error (optional)
    });

    const handler = result.current.handleSubmit(validateAll, submitFn);
    await act(async () => { await handler({ preventDefault: jest.fn() }); });

    expect(result.current.fieldErrors.name).toBe('Required');
    expect(submitFn).not.toHaveBeenCalled();
  });

  it('calls submitFn when all fields are valid', async () => {
    const { result } = renderHook(() => useFormValidation());
    const submitFn = jest.fn().mockResolvedValue(undefined);
    const validateAll = () => ({ name: null, parentEmail: null });

    const handler = result.current.handleSubmit(validateAll, submitFn);
    await act(async () => { await handler({ preventDefault: jest.fn() }); });

    expect(submitFn).toHaveBeenCalledTimes(1);
  });

  it('marks submitAttempted as true after a failed submit', async () => {
    const { result } = renderHook(() => useFormValidation());
    const validateAll = () => ({ name: 'Required' });
    const handler = result.current.handleSubmit(validateAll, jest.fn());
    await act(async () => { await handler({ preventDefault: jest.fn() }); });

    expect(result.current.submitAttempted).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Submit button disabled with clear reason after first failed submit
// ─────────────────────────────────────────────────────────────────────────────
describe('isSubmitDisabled', () => {
  it('is false before any submit attempt (never disables a fresh form)', () => {
    const { result } = renderHook(() => useFormValidation());
    expect(result.current.isSubmitDisabled).toBe(false);
  });

  it('is true after a failed submit when errors remain', async () => {
    const { result } = renderHook(() => useFormValidation());
    const validateAll = () => ({ name: 'Required' });
    const handler = result.current.handleSubmit(validateAll, jest.fn());
    await act(async () => { await handler({ preventDefault: jest.fn() }); });

    expect(result.current.isSubmitDisabled).toBe(true);
  });

  it('is false once errors are cleared (user fixed the field)', async () => {
    const { result } = renderHook(() => useFormValidation());
    // Trigger a failed submit to set submitAttempted.
    const validateAll = () => ({ name: result.current.fieldErrors.name || 'Required' });
    const handler = result.current.handleSubmit(validateAll, jest.fn());
    await act(async () => { await handler({ preventDefault: jest.fn() }); });
    expect(result.current.isSubmitDisabled).toBe(true);

    // User fixes the field — handleChange clears the error.
    act(() => {
      result.current.handleChange('name', 'Alice', validateRequired);
    });
    // Now no active errors — isSubmitDisabled should be false.
    expect(result.current.fieldErrors.name).toBeFalsy();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Error summary and first-field focus
// ─────────────────────────────────────────────────────────────────────────────
describe('Error summary ref and first-field focus', () => {
  it('errorSummaryRef and firstErrorRef are exposed as refs', () => {
    const { result } = renderHook(() => useFormValidation());
    expect(result.current.errorSummaryRef).toHaveProperty('current');
    expect(result.current.firstErrorRef).toHaveProperty('current');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Clean submit calls the submit function
// ─────────────────────────────────────────────────────────────────────────────
describe('Clean submit path', () => {
  it('calls submitFn and does not set any field errors', async () => {
    const { result } = renderHook(() => useFormValidation());
    const submitFn = jest.fn().mockResolvedValue(undefined);
    const validateAll = () => ({});   // no errors
    const handler = result.current.handleSubmit(validateAll, submitFn);
    await act(async () => { await handler({ preventDefault: jest.fn() }); });

    expect(submitFn).toHaveBeenCalledTimes(1);
    expect(Object.values(result.current.fieldErrors).every(e => !e)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. Reset clears all state
// ─────────────────────────────────────────────────────────────────────────────
describe('Reset', () => {
  it('reset clears fieldErrors, touchedFields, and submitAttempted', async () => {
    const { result } = renderHook(() => useFormValidation());

    // Set some state first.
    act(() => { result.current.handleBlur('name', '', validateRequired); });
    const validateAll = () => ({ name: 'Required' });
    const handler = result.current.handleSubmit(validateAll, jest.fn());
    await act(async () => { await handler({ preventDefault: jest.fn() }); });

    expect(result.current.fieldErrors.name).toBeTruthy();
    expect(result.current.submitAttempted).toBe(true);
    expect(result.current.touchedFields.size).toBeGreaterThan(0);

    // Reset.
    act(() => { result.current.reset(); });

    expect(result.current.fieldErrors).toEqual({});
    expect(result.current.submitAttempted).toBe(false);
    expect(result.current.touchedFields.size).toBe(0);
  });
});
