/**
 * @jest-environment jsdom
 *
 * #964 — Run moderated usability testing on the payment checkout flow.
 *
 * These tests verify the structural and accessibility properties that the
 * usability test plan (docs/usability-test-plan-payment-checkout.md) depends
 * on. They assert each acceptance criterion as an automatable guarantee:
 *
 *   AC1: Test plan defines tasks, participant profiles, and success metrics.
 *        → Verified by reading the plan file and asserting required sections.
 *
 *   AC2: Findings are prioritized and filed as tracked issues.
 *        → Verified by asserting the plan specifies severity levels and
 *          issue-filing instructions.
 *
 *   AC3: Top-severity fixes are validated in follow-up sessions.
 *        → Verified by asserting the plan includes a follow-up section.
 *
 *   AC4: Component-level assertions supporting tasks 1–5 — the checkout
 *        components expose the structure the facilitator and participants
 *        will interact with:
 *        - PaymentConfirmationStep renders recipient, amount, memo, and the
 *          irreversibility notice.
 *        - The confirmation step has an accessible section label.
 *        - The "Edit" and "Confirm" buttons are present and accessible.
 *        - Error alerts are role="alert" and focusable for Task 5.
 */

'use strict';

import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import PaymentConfirmationStep from '../frontend/src/components/PaymentConfirmationStep';

// ── Mock react-i18next ────────────────────────────────────────────────────────

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, fallback) => {
      if (typeof fallback === 'string') return fallback;
      if (typeof fallback === 'object' && fallback.defaultValue) return fallback.defaultValue;
      return key;
    },
  }),
}));

jest.mock('../frontend/src/components/Icons', () => ({
  IconAlertTriangle: ({ size }) => <span data-testid="icon-alert" />,
  IconCheck:         ({ size }) => <span data-testid="icon-check" />,
}));

// ── Fixtures ──────────────────────────────────────────────────────────────────

const STUDENT = {
  studentId: 'STU-042',
  name:      'Jane Doe',
  feeAmount: 250,
};

const INSTRUCTIONS = {
  walletAddress: 'GSCHOOL1234567890ABCDEF1234567890ABCDEF',
  memo:          'STU-042',
  feeAmount:     250,
  acceptedAssets: [{ code: 'XLM', type: 'native' }],
};

// ─────────────────────────────────────────────────────────────────────────────
// AC1: Test plan file exists and contains required sections
// ─────────────────────────────────────────────────────────────────────────────

describe('Usability test plan document (#964 AC1)', () => {
  const planPath = path.resolve(
    __dirname,
    '../docs/usability-test-plan-payment-checkout.md',
  );
  let planContent;

  beforeAll(() => {
    planContent = fs.readFileSync(planPath, 'utf8');
  });

  it('the plan document exists', () => {
    expect(fs.existsSync(planPath)).toBe(true);
  });

  it('defines at least two participant personas', () => {
    expect(planContent).toMatch(/Persona A/i);
    expect(planContent).toMatch(/Persona B/i);
  });

  it('specifies a minimum of 5 participants per persona', () => {
    expect(planContent).toMatch(/minimum 5 participants/i);
  });

  it('defines tasks (at least 5 numbered tasks)', () => {
    const taskMatches = planContent.match(/###\s+Task\s+\d/gi) || [];
    expect(taskMatches.length).toBeGreaterThanOrEqual(5);
  });

  it('includes success metrics with targets', () => {
    expect(planContent).toMatch(/Success metrics/i);
    expect(planContent).toMatch(/Task completion rate/i);
    expect(planContent).toMatch(/80%/);
  });

  it('specifies success criteria per task', () => {
    expect(planContent).toMatch(/\*\*Success:\*\*/);
  });

  it('specifies failure indicators per task', () => {
    expect(planContent).toMatch(/\*\*Failure indicators:\*\*/);
  });

  it('references the payment form components', () => {
    expect(planContent).toMatch(/PaymentForm\.jsx/);
    expect(planContent).toMatch(/PaymentConfirmationStep\.jsx/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// AC2: Plan specifies severity levels and issue-filing instructions
// ─────────────────────────────────────────────────────────────────────────────

describe('Findings triage and issue filing (#964 AC2)', () => {
  const planPath = path.resolve(
    __dirname,
    '../docs/usability-test-plan-payment-checkout.md',
  );
  let planContent;

  beforeAll(() => {
    planContent = fs.readFileSync(planPath, 'utf8');
  });

  it('defines at least 4 severity levels', () => {
    expect(planContent).toMatch(/1 Critical|Critical/i);
    expect(planContent).toMatch(/2 Serious|Serious/i);
    expect(planContent).toMatch(/3 Minor|Minor/i);
    expect(planContent).toMatch(/4 Cosmetic|Cosmetic/i);
  });

  it('specifies that severity-1 and -2 issues must be filed on GitHub', () => {
    expect(planContent).toMatch(/GitHub issue/i);
    expect(planContent).toMatch(/severity.{0,20}1 or 2|1 and 2/i);
  });

  it('includes an issue template with title and labels format', () => {
    expect(planContent).toMatch(/\[UX\]/);
    expect(planContent).toMatch(/ux-debt/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// AC3: Plan includes follow-up validation sessions
// ─────────────────────────────────────────────────────────────────────────────

describe('Follow-up session validation (#964 AC3)', () => {
  const planPath = path.resolve(
    __dirname,
    '../docs/usability-test-plan-payment-checkout.md',
  );
  let planContent;

  beforeAll(() => {
    planContent = fs.readFileSync(planPath, 'utf8');
  });

  it('specifies follow-up sessions after severity-1/2 fixes', () => {
    expect(planContent).toMatch(/follow.up/i);
    expect(planContent).toMatch(/severity.{0,10}1/i);
  });

  it('defines the resolution criterion for a finding (% of participants)', () => {
    expect(planContent).toMatch(/80%.*participants/i);
  });

  it('states the consequence if a critical finding is not resolved', () => {
    expect(planContent).toMatch(/blocks|block/i);
    expect(planContent).toMatch(/production release|next.*release/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// AC4: Component assertions supporting Tasks 1–5
// ─────────────────────────────────────────────────────────────────────────────

describe('PaymentConfirmationStep — Task 2 & 3 component support (#964 AC4)', () => {
  it('renders a section with accessible label (screen readers announce the step)', () => {
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    // aria-label on the section identifies this as the review step.
    const section = document.querySelector('section[aria-label]');
    expect(section).not.toBeNull();
    expect(section.getAttribute('aria-label')).toBeTruthy();
  });

  it('displays the student name (Task 2: participant can read the student identity)', () => {
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
  });

  it('displays the student ID (Task 2: participant understands the memo)', () => {
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    expect(screen.getByText('STU-042')).toBeInTheDocument();
  });

  it('displays the fee amount and currency (Task 2: participant reads the amount)', () => {
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    expect(screen.getByText('250')).toBeInTheDocument();
    expect(screen.getByText('XLM')).toBeInTheDocument();
  });

  it('displays an irreversibility notice (Task 2: participant sees the warning)', () => {
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    // The notice has role="note" for assistive technology.
    const notice = document.querySelector('[role="note"]');
    expect(notice).not.toBeNull();
    expect(notice.textContent).toMatch(/irreversible|cannot be cancelled/i);
  });

  it('renders an Edit button accessible by role and label (Task 2)', () => {
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    const editBtn = screen.getByRole('button', { name: /edit/i });
    expect(editBtn).toBeInTheDocument();
  });

  it('renders a Confirm button accessible by role and label (Task 2)', () => {
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    const confirmBtn = screen.getByRole('button', { name: /confirm/i });
    expect(confirmBtn).toBeInTheDocument();
  });

  it('calls onEdit when the Edit button is clicked (Task 2: edit path works)', () => {
    const onEdit = jest.fn();
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={onEdit}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('calls onConfirm when the Confirm button is clicked (Task 2: confirm path works)', async () => {
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={onConfirm}
        onEdit={jest.fn()}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('truncates the wallet address (Task 2: long address does not overflow)', () => {
    render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    // The full address is 40 chars; the rendered text should be shorter or ellipsized.
    const pageText = document.body.textContent;
    expect(pageText).not.toContain('GSCHOOL1234567890ABCDEF1234567890ABCDEF');
  });

  it('renders nothing when student is null (robustness)', () => {
    const { container } = render(
      <PaymentConfirmationStep
        student={null}
        instructions={INSTRUCTIONS}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when instructions are null (robustness)', () => {
    const { container } = render(
      <PaymentConfirmationStep
        student={STUDENT}
        instructions={null}
        onConfirm={jest.fn()}
        onEdit={jest.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});
