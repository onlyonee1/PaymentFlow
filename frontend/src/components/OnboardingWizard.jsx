import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { useTranslation } from "react-i18next";
import ConfirmDialog from "./ConfirmDialog";

const STEPS = [
  {
    title: "walletTitle",
    purpose: "walletPurpose",
    requirements: ["walletAddressRequirement", "walletNetworkRequirement"],
  },
  {
    title: "feesTitle",
    purpose: "feesPurpose",
    requirements: ["feesRequirement"],
    href: "/fees",
    link: "feesLink",
  },
  {
    title: "studentsTitle",
    purpose: "studentsPurpose",
    requirements: ["studentsRequirement"],
    href: "/students",
    link: "studentsLink",
  },
  {
    title: "paymentTitle",
    purpose: "paymentPurpose",
    requirements: ["paymentRequirement"],
    href: "/pay-fees",
    link: "paymentLink",
  },
];

export default function OnboardingWizard({
  progress,
  saving = false,
  error,
  onSaveStep,
  onDismiss,
  onResume,
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [stepCompleted, setStepCompleted] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [routeError, setRouteError] = useState("");
  const pendingRouteRef = useRef(null);
  const allowNextRouteRef = useRef(false);
  const isDirty = stepCompleted;
  const completedSteps = progress.onboardingComplete
    ? STEPS.length
    : Math.min(progress.onboardingStep || 0, STEPS.length);
  const isComplete = completedSteps === STEPS.length;
  const currentStepIndex = Math.min(completedSteps, STEPS.length - 1);
  const currentStep = STEPS[currentStepIndex];
  const progressIndicator = (
    <ol
      aria-label={t("onboarding.progressLabel")}
      style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.75rem", padding: 0, listStyle: "none" }}
    >
      {STEPS.map((step, index) => {
        const state = index < completedSteps ? "completed" : index === currentStepIndex && !isComplete ? "current" : "remaining";
        return (
          <li
            key={step.title}
            data-testid={`onboarding-step-${index + 1}`}
            data-state={state}
            aria-current={state === "current" ? "step" : undefined}
            style={{ padding: "0.75rem", border: "1px solid var(--border)", borderRadius: "var(--radius-sm)" }}
          >
            <strong>{t("onboarding.stepPosition", { current: index + 1, total: STEPS.length })}</strong>
            <div>{t(`onboarding.${step.title}`)}</div>
            <span style={{ color: "var(--text-muted)", fontSize: "0.8125rem" }}>{t(`onboarding.${state}`)}</span>
          </li>
        );
      })}
    </ol>
  );

  useEffect(() => {
    setStepCompleted(false);
  }, [completedSteps]);

  useEffect(() => {
    if (!router.events) return undefined;

    function handleRouteChangeStart(url) {
      if (!isDirty || allowNextRouteRef.current) {
        allowNextRouteRef.current = false;
        return;
      }

      pendingRouteRef.current = url;
      setConfirmDiscardOpen(true);
      const error = new Error("Onboarding step has unsaved changes");
      error.cancelled = true;
      throw error;
    }

    function handleBeforeUnload(event) {
      if (!isDirty) return undefined;
      event.preventDefault();
      event.returnValue = "";
      return "";
    }

    router.events.on("routeChangeStart", handleRouteChangeStart);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      router.events.off("routeChangeStart", handleRouteChangeStart);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [router.events, isDirty]);

  async function handleSave() {
    if (!stepCompleted || saving) return;
    const saved = await onSaveStep(completedSteps + 1);
    if (saved !== false) setStepCompleted(false);
  }

  function requestDismiss() {
    pendingRouteRef.current = null;
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onDismiss();
  }

  async function handleDiscard() {
    setConfirmDiscardOpen(false);
    setStepCompleted(false);
    const destination = pendingRouteRef.current;
    pendingRouteRef.current = null;

    if (!destination) {
      onDismiss();
      return;
    }

    allowNextRouteRef.current = true;
    try {
      const navigated = await router.push(destination);
      if (navigated === false) setRouteError(t("onboarding.navigationFailed"));
    } catch {
      setRouteError(t("onboarding.navigationFailed"));
    } finally {
      allowNextRouteRef.current = false;
    }
  }

  if (progress.onboardingDismissed && !isComplete) {
    return (
      <section className="card" aria-labelledby="onboarding-resume-title" style={{ marginBottom: "1.5rem" }}>
        <h2 id="onboarding-resume-title">{t("onboarding.title")}</h2>
        <p>{t("onboarding.dismissedDescription", { completed: completedSteps, total: STEPS.length })}</p>
        {progressIndicator}
        {error && <p role="alert">{error}</p>}
        <button type="button" className="btn btn-primary" onClick={onResume} disabled={saving}>
          {saving ? t("onboarding.saving") : t("onboarding.resume")}
        </button>
      </section>
    );
  }

  return (
    <>
      <section className="card" aria-labelledby="onboarding-title" style={{ marginBottom: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
          <div>
            <h2 id="onboarding-title" style={{ marginTop: 0 }}>{t("onboarding.title")}</h2>
            <p>{isComplete ? t("onboarding.completeDescription") : t("onboarding.subtitle")}</p>
          </div>
          {!isComplete && (
            <button type="button" className="btn btn-ghost" onClick={requestDismiss} disabled={saving}>
              {t("onboarding.hide")}
            </button>
          )}
        </div>

        {progressIndicator}

        {isComplete ? (
          <p role="status">{t("onboarding.completeStatus")}</p>
        ) : (
          <div aria-live="polite">
            <p><strong>{t("onboarding.stepPosition", { current: currentStepIndex + 1, total: STEPS.length })}</strong></p>
            <h3>{t(`onboarding.${currentStep.title}`)}</h3>
            <p>{t(`onboarding.${currentStep.purpose}`)}</p>
            <h4>{t("onboarding.requirementsTitle")}</h4>
            <ul>
              {currentStep.requirements.map((requirement) => (
                <li key={requirement}>{t(`onboarding.${requirement}`)}</li>
              ))}
            </ul>
            {currentStep.href && (
              <p><a href={currentStep.href}>{t(`onboarding.${currentStep.link}`)}</a></p>
            )}
            <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", margin: "1rem 0" }}>
              <input
                type="checkbox"
                checked={stepCompleted}
                onChange={(event) => setStepCompleted(event.target.checked)}
              />
              <span>{t("onboarding.markComplete")}</span>
            </label>
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={!stepCompleted || saving}>
              {saving ? t("onboarding.saving") : t("onboarding.saveProgress")}
            </button>
          </div>
        )}

        {(error || routeError) && <p role="alert">{error || routeError}</p>}
      </section>

      <ConfirmDialog
        open={confirmDiscardOpen}
        tier="LOW"
        title={t("onboarding.discardTitle")}
        description={t("onboarding.discardDescription")}
        confirmLabel={pendingRouteRef.current ? t("onboarding.leaveAndDiscard") : t("onboarding.discardChanges")}
        cancelLabel={t("onboarding.keepEditing")}
        onConfirm={handleDiscard}
        onCancel={() => setConfirmDiscardOpen(false)}
      />
    </>
  );
}
