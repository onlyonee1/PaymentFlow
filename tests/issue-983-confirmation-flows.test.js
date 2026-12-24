/**
 * @jest-environment jsdom
 */

import '@testing-library/jest-dom';
const React = require('react');
const { fireEvent, render, screen, waitFor } = require('@testing-library/react');

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, values) => {
      if (key === 'paymentPlan.cancelConfirmPhrase') return `CANCEL ${values.studentId}`;
      if (key === 'disputes.confirmResolvedPhrase') return 'RESOLVE';
      if (key === 'disputes.confirmRejectedPhrase') return 'REJECT';
      return key;
    },
  }),
}));

jest.mock('../frontend/src/services/api', () => ({
  getFeeStructures: jest.fn(),
  createFeeStructure: jest.fn(),
  createFeePaymentQr: jest.fn(),
  deleteFeeStructure: jest.fn(),
  getSchool: jest.fn(),
  getPaymentPlan: jest.fn(),
  createPaymentPlan: jest.fn(),
  cancelPaymentPlan: jest.fn(),
  resolveDispute: jest.fn(),
}));

jest.mock('../frontend/src/utils/classOptions', () => ({
  DEFAULT_CLASS_OPTIONS: [],
  loadSchoolClassOptions: jest.fn(),
}));

jest.mock('../frontend/src/hooks/useAbortController', () => ({
  useAbortController: () => ({ signal: undefined }),
}));

const api = require('../frontend/src/services/api');
const FeesPage = require('../frontend/src/pages/fees').default;
const PaymentPlanForm = require('../frontend/src/components/PaymentPlanForm').default;
const { ResolveForm } = require('../frontend/src/pages/disputes');

beforeEach(() => {
  jest.clearAllMocks();
  api.getFeeStructures.mockResolvedValue({
    data: {
      data: [{ _id: 'fee-1', className: 'Grade 1', feeAmount: 100 }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    },
  });
  api.deleteFeeStructure.mockResolvedValue({ data: {} });
  api.getPaymentPlan.mockResolvedValue({
    data: {
      status: 'active',
      totalAmount: 500,
      totalPaid: 0,
      remainingBalance: 500,
      installments: [],
    },
  });
  api.cancelPaymentPlan.mockResolvedValue({ data: {} });
  api.resolveDispute.mockResolvedValue({ data: { status: 'resolved' } });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('privileged destructive action confirmation flows', () => {
  it('requires the class name before deactivating a fee structure and leaves cancel safe', async () => {
    render(<FeesPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'fees.deactivateForClass' }));
    const dialog = screen.getByRole('dialog');
    const confirmButton = screen.getByRole('button', { name: 'fees.confirmDeactivate' });

    expect(dialog).toHaveTextContent('fees.deleteDescription');
    expect(confirmButton).toBeDisabled();
    expect(api.deleteFeeStructure).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'actions.cancel' }));
    expect(api.deleteFeeStructure).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'fees.deactivateForClass' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Type "Grade 1" to confirm' }), {
      target: { value: 'Grade 1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'fees.confirmDeactivate' }));
    await waitFor(() => expect(api.deleteFeeStructure).toHaveBeenCalledWith('Grade 1'));
  });

  it('requires typed confirmation before cancelling a payment plan', async () => {
    jest.spyOn(global, 'setTimeout').mockImplementation(() => 0);
    render(<PaymentPlanForm student={{ studentId: 'STU-1' }} onClose={jest.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'paymentPlan.cancelPlan' }));
    fireEvent.click(screen.getByRole('button', { name: 'actions.cancel' }));
    expect(api.cancelPaymentPlan).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'paymentPlan.cancelPlan' }));
    const phraseInput = screen.getByRole('textbox', { name: 'Type "CANCEL STU-1" to confirm' });
    const confirmButton = screen.getByRole('button', { name: 'paymentPlan.confirmCancel' });

    expect(confirmButton).toBeDisabled();
    expect(api.cancelPaymentPlan).not.toHaveBeenCalled();

    fireEvent.change(phraseInput, { target: { value: 'CANCEL STU-1' } });
    fireEvent.click(confirmButton);
    await waitFor(() => expect(api.cancelPaymentPlan).toHaveBeenCalledWith('STU-1'));
  });

  it('requires a typed status confirmation before resolving a dispute', async () => {
    const onResolved = jest.fn();
    render(
      <ResolveForm
        dispute={{ _id: 'dispute-1', studentId: 'STU-1', txHash: 'abcdef0123456789' }}
        onResolved={onResolved}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText('disputes.resolutionNotePlaceholder'), {
      target: { value: 'Verified the submitted evidence.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'disputes.reviewResolution' }));

    const phraseInput = screen.getByRole('textbox', { name: 'Type "RESOLVE" to confirm' });
    const confirmButton = screen.getByRole('button', { name: 'disputes.confirmResolution' });
    expect(confirmButton).toBeDisabled();
    expect(api.resolveDispute).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'actions.cancel' }));
    expect(api.resolveDispute).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'disputes.reviewResolution' }));
    const reopenedPhraseInput = screen.getByRole('textbox', { name: 'Type "RESOLVE" to confirm' });
    const reopenedConfirmButton = screen.getByRole('button', { name: 'disputes.confirmResolution' });
    fireEvent.change(reopenedPhraseInput, { target: { value: 'RESOLVE' } });
    fireEvent.click(reopenedConfirmButton);
    await waitFor(() => expect(api.resolveDispute).toHaveBeenCalledWith('dispute-1', {
      resolutionNote: 'Verified the submitted evidence.',
      status: 'resolved',
    }));
    expect(onResolved).toHaveBeenCalled();
  });
});
