/**
 * useFormValidation — shared validation timing policy for all forms (#967).
 *
 * Policy:
 *   - Validate on BLUR (first touch): errors appear only after the user leaves
 *     a field, not while they are still typing into it.
 *   - Revalidate on INPUT after first error: once a field has shown an error,
 *     subsequent keystrokes clear it as soon as the value becomes valid, giving
 *     instant feedback during correction.
 *   - Validate ALL fields on submit: surfaces any untouched required field
 *     before the form is sent.
 *   - Submit is disabled when any field is invalid AND the form has been
 *     submitted at least once (avoids premature disable on a fresh form).
 *
 * Usage:
 *   const {
 *     fieldErrors,        // { [fieldName]: string | null }
 *     touchedFields,      // Set<string>
 *     submitAttempted,    // boolean
 *     isSubmitDisabled,   // boolean — tie to submit button's disabled prop
 *     handleBlur,         // (fieldName, value) => void
 *     handleChange,       // (fieldName, value) => void — call in onChange
 *     handleSubmit,       // (validateFn, submitFn) => async fn for onSubmit
 *     errorSummaryRef,    // ref to attach to the error summary container
 *     firstErrorRef,      // ref to attach to the first invalid field
 *   } = useFormValidation();
 *
 * @example
 *   const { handleBlur, handleChange, handleSubmit, fieldErrors, isSubmitDisabled } =
 *     useFormValidation();
 *
 *   <input
 *     name="parentEmail"
 *     value={formData.parentEmail}
 *     onBlur={() => handleBlur('parentEmail', formData.parentEmail, validateEmail)}
 *     onChange={(e) => {
 *       handleChange('parentEmail', e.target.value, validateEmail);
 *       setFormData(p => ({ ...p, parentEmail: e.target.value }));
 *     }}
 *   />
 *   {fieldErrors.parentEmail && <span role="alert">{fieldErrors.parentEmail}</span>}
 *   <button type="submit" disabled={isSubmitDisabled}>Save</button>
 */

import { useState, useRef, useCallback } from 'react';

/**
 * @typedef {Object} FormValidationHook
 * @property {{ [field: string]: string | null }} fieldErrors
 * @property {Set<string>} touchedFields
 * @property {boolean} submitAttempted
 * @property {boolean} isSubmitDisabled
 * @property {(fieldName: string, value: *, validateFn: (v: *) => string|null) => void} handleBlur
 * @property {(fieldName: string, value: *, validateFn: (v: *) => string|null) => void} handleChange
 * @property {(validateAllFn: () => {[k:string]:string}, submitFn: () => Promise<void>) => (e: Event) => Promise<void>} handleSubmit
 * @property {React.RefObject} errorSummaryRef
 * @property {React.RefObject} firstErrorRef
 * @property {() => void} reset
 */

/**
 * @returns {FormValidationHook}
 */
export function useFormValidation() {
  const [fieldErrors, setFieldErrors]       = useState({});
  const [touchedFields, setTouchedFields]   = useState(new Set());
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const errorSummaryRef = useRef(null);
  const firstErrorRef   = useRef(null);

  /**
   * Called on the `blur` event of an input.
   * Marks the field as touched and validates it immediately.
   *
   * @param {string} fieldName
   * @param {*}      value        - Current field value
   * @param {(v:*)=>string|null} validateFn - Returns an error string or null
   */
  const handleBlur = useCallback((fieldName, value, validateFn) => {
    setTouchedFields((prev) => {
      const next = new Set(prev);
      next.add(fieldName);
      return next;
    });
    if (typeof validateFn === 'function') {
      const error = validateFn(value);
      setFieldErrors((prev) => ({ ...prev, [fieldName]: error || null }));
    }
  }, []);

  /**
   * Called on the `change` event of an input.
   * Only revalidates if the field has already shown an error (avoids
   * "shouting before completion" on first entry).
   *
   * @param {string} fieldName
   * @param {*}      value
   * @param {(v:*)=>string|null} validateFn
   */
  const handleChange = useCallback((fieldName, value, validateFn) => {
    setFieldErrors((prev) => {
      // Only revalidate if this field currently has an error.
      if (!prev[fieldName]) return prev;
      if (typeof validateFn !== 'function') return { ...prev, [fieldName]: null };
      const error = validateFn(value);
      return { ...prev, [fieldName]: error || null };
    });
  }, []);

  /**
   * Returns an `onSubmit` handler that:
   *   1. Runs `validateAllFn()` to get all field errors simultaneously.
   *   2. Marks the form as submit-attempted.
   *   3. If errors exist, focuses the error summary (announces count) then
   *      moves focus to the first invalid field.
   *   4. If clean, calls `submitFn()`.
   *
   * @param {() => {[k:string]:string}} validateAllFn
   *   Must return an object mapping field names to error strings.
   *   Only fields with truthy values are treated as errors.
   * @param {() => Promise<void>} submitFn
   * @returns {(e: Event) => Promise<void>}
   */
  const handleSubmit = useCallback(
    (validateAllFn, submitFn) => async (e) => {
      if (e && e.preventDefault) e.preventDefault();
      setSubmitAttempted(true);

      const errors = validateAllFn();
      const errorEntries = Object.entries(errors).filter(([, v]) => !!v);

      if (errorEntries.length > 0) {
        setFieldErrors((prev) => {
          const next = { ...prev };
          for (const [k, v] of errorEntries) next[k] = v;
          return next;
        });

        // Focus the error summary first so the screen reader announces the count.
        // Then shift focus to the first invalid field for immediate correction.
        requestAnimationFrame(() => {
          if (errorSummaryRef.current) {
            errorSummaryRef.current.focus();
          } else if (firstErrorRef.current) {
            firstErrorRef.current.focus();
          }
        });
        return;
      }

      setFieldErrors({});
      await submitFn();
    },
    [],
  );

  /**
   * Whether the submit button should be disabled.
   * Only true once a submit has been attempted AND at least one field has an
   * active error — avoids a permanently-disabled button on a fresh form.
   */
  const isSubmitDisabled =
    submitAttempted && Object.values(fieldErrors).some(Boolean);

  /** Reset all validation state (call after a successful submit or on close). */
  const reset = useCallback(() => {
    setFieldErrors({});
    setTouchedFields(new Set());
    setSubmitAttempted(false);
  }, []);

  return {
    fieldErrors,
    touchedFields,
    submitAttempted,
    isSubmitDisabled,
    handleBlur,
    handleChange,
    handleSubmit,
    errorSummaryRef,
    firstErrorRef,
    reset,
  };
}
