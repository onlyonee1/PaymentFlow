import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { updateStudent } from "../services/api";
import PaymentPlanForm from "./PaymentPlanForm";
import { stripHtml } from "../utils/sanitizeInput";
import { getErrorMessage } from "../utils/errorMessages";
import { useFormValidation } from "../hooks/useFormValidation";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function StudentForm({ student, onClose, onSave }) {
  const { t } = useTranslation();
  const [formData, setFormData] = useState({
    name: "",
    class: "",
    parentEmail: "",
    parentPhone: "",
    reminderOptOut: false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Shared validation timing policy (#967): validate on blur, revalidate on
  // input after first error, validate all on submit.
  const {
    fieldErrors,
    isSubmitDisabled,
    handleBlur,
    handleChange: handleValidationChange,
    handleSubmit: makeSubmitHandler,
    errorSummaryRef,
    firstErrorRef,
    reset: resetValidation,
  } = useFormValidation();

  useEffect(() => {
    if (student) {
      setFormData({
        name: student.name || "",
        class: student.class || "",
        parentEmail: student.parentEmail || "",
        parentPhone: student.parentPhone || "",
        reminderOptOut: student.reminderOptOut || false,
      });
    }
  }, [student]);

  // Per-field validators used by the shared timing policy.
  const validateName = (v) =>
    !v || !v.trim() ? t("studentForm.nameRequired") : null;
  const validateEmail = (v) =>
    v && v.trim() && !EMAIL_RE.test(v.trim()) ? t("studentForm.parentEmailInvalid") : null;

  function validateAll() {
    return {
      name:        validateName(formData.name),
      parentEmail: validateEmail(formData.parentEmail),
    };
  }

  const handleSubmit = makeSubmitHandler(validateAll, async () => {
    setError("");
    setSuccess("");
    setLoading(true);
    try {
      await updateStudent(student.studentId, formData);
      setSuccess(t("studentForm.updateSuccess"));
      resetValidation();
      setTimeout(() => {
        if (onSave) onSave();
        if (onClose) onClose();
      }, 1000);
    } catch (err) {
      const data = err.response?.data;
      setError(getErrorMessage(data?.code, data?.error) || t("studentForm.updateFailed"));
    } finally {
      setLoading(false);
    }
  });

  // Text fields get HTML tags stripped as the user types — defense-in-depth
  // against stored XSS via student name/class (issue #1391), on top of the
  // backend's own sanitization/escaping.
  const TEXT_FIELDS = new Set(["name", "class"]);

  function handleChange(e) {
    const { name, value, type, checked } = e.target;
    let nextValue = type === "checkbox" ? checked : value;
    if (TEXT_FIELDS.has(name)) nextValue = stripHtml(nextValue);
    setFormData(prev => ({ ...prev, [name]: nextValue }));

    // Revalidate on input if the field already has an error (#967).
    const validator = name === "name" ? validateName : name === "parentEmail" ? validateEmail : null;
    if (validator) handleValidationChange(name, nextValue, validator);
  }

  function handleFieldBlur(e) {
    const { name, value } = e.target;
    const validator = name === "name" ? validateName : name === "parentEmail" ? validateEmail : null;
    if (validator) handleBlur(name, value, validator);
  }

  if (!student) return null;

  return (
    <div style={{
      position: "fixed",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: "rgba(0,0,0,0.5)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 1000,
    }}>
      <div style={{
        background: "var(--bg)",
        border: "1px solid var(--border)",
        borderRadius: "10px",
        padding: "2rem",
        maxWidth: "500px",
        width: "90%",
        maxHeight: "90vh",
        overflowY: "auto",
      }}>
        <h2 style={{ marginTop: 0, marginBottom: "1.5rem" }}>{t("studentForm.editTitle")}</h2>

        {error && (
          <div style={{
            background: "#fee2e2",
            border: "1px solid #fecaca",
            borderRadius: "6px",
            padding: "0.75rem 1rem",
            color: "#991b1b",
            marginBottom: "1rem",
            fontSize: "0.875rem",
          }}>
            {error}
          </div>
        )}

        {/* Error summary (#967): announces count and focuses first invalid field */}
        {Object.values(fieldErrors).some(Boolean) && (
          <div
            ref={errorSummaryRef}
            role="alert"
            tabIndex={-1}
            aria-live="assertive"
            style={{
              background: "#fef2f2",
              border: "1px solid #fca5a5",
              borderRadius: "6px",
              padding: "0.75rem 1rem",
              color: "#991b1b",
              marginBottom: "1rem",
              fontSize: "0.875rem",
            }}
          >
            {t("studentForm.errorSummary", {
              count: Object.values(fieldErrors).filter(Boolean).length,
              defaultValue: `Please fix ${Object.values(fieldErrors).filter(Boolean).length} error(s) before saving.`,
            })}
          </div>
        )}

        {success && (
          <div style={{
            background: "#dcfce7",
            border: "1px solid #bbf7d0",
            borderRadius: "6px",
            padding: "0.75rem 1rem",
            color: "#166534",
            marginBottom: "1rem",
            fontSize: "0.875rem",
          }}>
            ✓ {success}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{
              display: "block",
              fontSize: "0.875rem",
              fontWeight: 600,
              marginBottom: "0.5rem",
              color: "var(--text)",
            }}>
              {t("studentForm.studentId")}
            </label>
            <input
              type="text"
              value={student.studentId}
              disabled
              style={{
                width: "100%",
                padding: "0.75rem",
                border: "1px solid var(--border)",
                borderRadius: "6px",
                background: "var(--muted)",
                color: "var(--text)",
                opacity: 0.6,
                boxSizing: "border-box",
              }}
            />
          </div>

          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{
              display: "block",
              fontSize: "0.875rem",
              fontWeight: 600,
              marginBottom: "0.5rem",
              color: "var(--text)",
            }}>
              {t("studentForm.name")}
            </label>
            <input
              ref={fieldErrors.name ? firstErrorRef : null}
              type="text"
              name="name"
              value={formData.name}
              onChange={handleChange}
              onBlur={handleFieldBlur}
              aria-invalid={!!fieldErrors.name}
              aria-describedby={fieldErrors.name ? "err-name" : undefined}
              style={{
                width: "100%",
                padding: "0.75rem",
                border: `1px solid ${fieldErrors.name ? "#f87171" : "var(--border)"}`,
                borderRadius: "6px",
                background: "var(--bg)",
                color: "var(--text)",
                boxSizing: "border-box",
              }}
            />
            {fieldErrors.name && (
              <span id="err-name" role="alert" style={{ color: "#dc2626", fontSize: "0.78rem" }}>{fieldErrors.name}</span>
            )}
          </div>

          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{
              display: "block",
              fontSize: "0.875rem",
              fontWeight: 600,
              marginBottom: "0.5rem",
              color: "var(--text)",
            }}>
               {t("studentForm.className")}
            </label>
            <input
              type="text"
              name="class"
              value={formData.class}
              onChange={handleChange}
              style={{
                width: "100%",
                padding: "0.75rem",
                border: "1px solid var(--border)",
                borderRadius: "6px",
                background: "var(--bg)",
                color: "var(--text)",
                boxSizing: "border-box",
              }}
            />
          </div>

          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{
              display: "block",
              fontSize: "0.875rem",
              fontWeight: 600,
              marginBottom: "0.5rem",
              color: "var(--text)",
            }}>
              {t("studentForm.parentEmail")}
            </label>
            <input
              ref={!fieldErrors.name && fieldErrors.parentEmail ? firstErrorRef : null}
              type="email"
              name="parentEmail"
              value={formData.parentEmail}
              onChange={handleChange}
              onBlur={handleFieldBlur}
              aria-invalid={!!fieldErrors.parentEmail}
              aria-describedby={fieldErrors.parentEmail ? "err-parentEmail" : undefined}
              style={{
                width: "100%",
                padding: "0.75rem",
                border: `1px solid ${fieldErrors.parentEmail ? "#f87171" : "var(--border)"}`,
                borderRadius: "6px",
                background: "var(--bg)",
                color: "var(--text)",
                boxSizing: "border-box",
              }}
            />
            {fieldErrors.parentEmail && (
              <span id="err-parentEmail" role="alert" style={{ color: "#dc2626", fontSize: "0.78rem" }}>{fieldErrors.parentEmail}</span>
            )}
          </div>

          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{
              display: "block",
              fontSize: "0.875rem",
              fontWeight: 600,
              marginBottom: "0.5rem",
              color: "var(--text)",
            }}>
              {t("studentForm.parentPhone")}
            </label>
            <input
              type="tel"
              name="parentPhone"
              value={formData.parentPhone}
              onChange={handleChange}
              style={{
                width: "100%",
                padding: "0.75rem",
                border: "1px solid var(--border)",
                borderRadius: "6px",
                background: "var(--bg)",
                color: "var(--text)",
                boxSizing: "border-box",
              }}
            />
          </div>

          <div style={{
            marginBottom: "1.5rem",
            padding: "1rem",
            background: "rgba(126,200,227,0.05)",
            border: "1px solid var(--border)",
            borderRadius: "6px",
          }}>
            <label style={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              cursor: "pointer",
              fontSize: "0.9rem",
              margin: 0,
            }}>
              <input
                type="checkbox"
                name="reminderOptOut"
                checked={formData.reminderOptOut}
                onChange={handleChange}
                style={{
                  width: "18px",
                  height: "18px",
                  cursor: "pointer",
                }}
              />
              <span>
                <strong>{t("studentForm.receiveReminders")}</strong>
                <div style={{
                  fontSize: "0.8rem",
                  color: "var(--muted)",
                  marginTop: "0.25rem",
                }}>
                  {formData.reminderOptOut
                    ? t("studentForm.remindersDisabled")
                    : t("studentForm.remindersEnabled")}
                </div>
              </span>
            </label>
          </div>

          <PaymentPlanForm
            student={student}
            onClose={onClose}
            onSave={onSave}
          />

          <div style={{
            display: "flex",
            gap: "0.75rem",
            justifyContent: "flex-end",
            marginTop: "1.5rem",
          }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: "0.75rem 1.5rem",
                border: "1px solid var(--border)",
                borderRadius: "6px",
                background: "var(--bg)",
                color: "var(--text)",
                cursor: "pointer",
                fontSize: "0.9rem",
              }}
            >
              {t("actions.cancel")}
            </button>
            <button
              type="submit"
              disabled={loading || isSubmitDisabled}
              title={isSubmitDisabled ? t("studentForm.fixErrorsBeforeSaving", "Fix the errors above before saving") : undefined}
              style={{
                padding: "0.75rem 1.5rem",
                border: "none",
                borderRadius: "6px",
                background: "var(--accent)",
                color: "white",
                cursor: (loading || isSubmitDisabled) ? "default" : "pointer",
                fontSize: "0.9rem",
                opacity: (loading || isSubmitDisabled) ? 0.6 : 1,
              }}
            >
              {loading ? t("actions.savingEllipsis") : t("studentForm.saveChanges")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
