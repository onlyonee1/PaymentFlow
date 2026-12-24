/**
 * @jest-environment jsdom
 *
 * Interaction tests for StudentFeeHistory (issue #879).
 *
 * Covers scroll, filter, and paginate sequences as required by the acceptance
 * criteria. The react-window stub renders all rows into the DOM (no real
 * scroll viewport), so assertions can query any row by its content.
 */

'use strict';

import '@testing-library/jest-dom';
import {
  render,
  screen,
  waitFor,
  fireEvent,
  act,
} from '@testing-library/react';
import StudentFeeHistory from '../frontend/src/components/StudentFeeHistory';
import * as api from '../frontend/src/services/api';

jest.mock('../frontend/src/services/api');

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeHistory(count, overrides = {}) {
  return Array.from({ length: count }, (_, i) => ({
    _id: `id-${i}`,
    category: `Tuition ${i + 1}`,
    amount: 100 + i,
    paid: i % 2 === 0,
    totalPaid: i % 2 === 0 ? 100 + i : 0,
    remainingBalance: i % 2 === 0 ? 0 : 100 + i,
    archivedAt: new Date(2024, 0, i + 1).toISOString(),
    ...overrides,
  }));
}

function makePagination(overrides = {}) {
  return {
    page: 1,
    limit: 50,
    total: 10,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
    ...overrides,
  };
}

function mockFeeHistory(history, pagination) {
  api.getStudentFeeHistory.mockResolvedValue({
    data: { studentId: 'STU-1', history, archived: true, pagination },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
});

// ── Render & initial data load ────────────────────────────────────────────────

describe('initial render', () => {
  it('calls the API with the studentId on mount', async () => {
    mockFeeHistory(makeHistory(3), makePagination({ total: 3 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(api.getStudentFeeHistory).toHaveBeenCalledWith('STU-1', expect.objectContaining({ page: 1 }));
    });
  });

  it('renders every row returned by the API', async () => {
    const history = makeHistory(5);
    mockFeeHistory(history, makePagination({ total: 5 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      history.forEach((entry) => {
        expect(screen.getByText(entry.category)).toBeInTheDocument();
      });
    });
  });

  it('shows the entry total in the summary line', async () => {
    mockFeeHistory(makeHistory(7), makePagination({ total: 7 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(screen.getByText(/7 archived entries/i)).toBeInTheDocument();
    });
  });

  it('shows an empty state when the API returns no entries', async () => {
    mockFeeHistory([], makePagination({ total: 0, totalPages: 0 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(screen.getByText(/no archived fee entries found/i)).toBeInTheDocument();
    });
  });

  it('shows an error alert when the API rejects', async () => {
    api.getStudentFeeHistory.mockRejectedValue(new Error('network down'));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
  });
});

// ── Virtualization structure ──────────────────────────────────────────────────

describe('virtual grid structure', () => {
  it('renders a grid with columnheader roles', async () => {
    mockFeeHistory(makeHistory(3), makePagination({ total: 3 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(screen.getByRole('grid', { name: /fee history entries/i })).toBeInTheDocument();
    });

    const headers = screen.getAllByRole('columnheader');
    const labels = headers.map((h) => h.textContent.trim().toLowerCase());
    expect(labels).toContain('category');
    expect(labels).toContain('amount');
    expect(labels).toContain('status');
    expect(labels).toContain('archived');
  });

  it('marks the archived column as sorted descending', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      const archivedHeader = screen
        .getAllByRole('columnheader')
        .find((h) => /archived/i.test(h.textContent));
      expect(archivedHeader).toHaveAttribute('aria-sort', 'descending');
    });
  });

  it('renders each data row with role="row"', async () => {
    mockFeeHistory(makeHistory(4), makePagination({ total: 4 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      // role="row" appears on header + data rows; subtract 1 for the header.
      const rows = screen.getAllByRole('row');
      expect(rows.length).toBeGreaterThanOrEqual(4);
    });
  });

  it('renders gridcell roles for each data cell', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      const cells = screen.getAllByRole('gridcell');
      // 5 columns × 2 rows = 10 cells minimum
      expect(cells.length).toBeGreaterThanOrEqual(10);
    });
  });

  it('renders a live status region for screen readers', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument();
    });
  });
});

// ── Filter sequence ───────────────────────────────────────────────────────────

describe('filter sequence', () => {
  it('renders filter inputs with accessible labels', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalled());

    expect(screen.getByLabelText(/filter by category/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/filter by payment status/i)).toBeInTheDocument();
  });

  it('calls the API with the category after the debounce delay', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);
    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalledTimes(1));

    const categoryInput = screen.getByLabelText(/filter by category/i);
    fireEvent.change(categoryInput, { target: { value: 'Tuition' } });

    // Debounce has not fired yet — no additional call.
    expect(api.getStudentFeeHistory).toHaveBeenCalledTimes(1);

    // Advance the debounce timer.
    act(() => jest.runAllTimers());

    await waitFor(() => {
      expect(api.getStudentFeeHistory).toHaveBeenCalledTimes(2);
      expect(api.getStudentFeeHistory).toHaveBeenLastCalledWith(
        'STU-1',
        expect.objectContaining({ page: 1, category: 'Tuition' })
      );
    });
  });

  it('calls the API immediately when the status filter changes', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);
    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalledTimes(1));

    const statusSelect = screen.getByLabelText(/filter by payment status/i);
    fireEvent.change(statusSelect, { target: { value: 'paid' } });
    act(() => jest.runAllTimers());

    await waitFor(() => {
      expect(api.getStudentFeeHistory).toHaveBeenCalledWith(
        'STU-1',
        expect.objectContaining({ page: 1, paid: 'paid' })
      );
    });
  });

  it('shows the Clear filters button when a filter is active', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);
    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalled());

    const statusSelect = screen.getByLabelText(/filter by payment status/i);
    fireEvent.change(statusSelect, { target: { value: 'unpaid' } });

    expect(screen.getByRole('button', { name: /clear all filters/i })).toBeInTheDocument();
  });

  it('resets filters and re-fetches page 1 when Clear filters is clicked', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);
    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalled());

    // Set a filter.
    const statusSelect = screen.getByLabelText(/filter by payment status/i);
    fireEvent.change(statusSelect, { target: { value: 'paid' } });
    act(() => jest.runAllTimers());
    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalledTimes(2));

    // Clear it.
    fireEvent.click(screen.getByRole('button', { name: /clear all filters/i }));
    act(() => jest.runAllTimers());

    await waitFor(() => {
      expect(api.getStudentFeeHistory).toHaveBeenCalledTimes(3);
      const lastCall = api.getStudentFeeHistory.mock.calls[2][1];
      expect(lastCall.paid).toBeUndefined();
      expect(lastCall.category).toBeUndefined();
    });

    // Clear button disappears after reset.
    expect(screen.queryByRole('button', { name: /clear all filters/i })).not.toBeInTheDocument();
  });

  it('resets to page 1 when a filter changes', async () => {
    // Start on page 2.
    api.getStudentFeeHistory
      .mockResolvedValueOnce({
        data: {
          studentId: 'STU-1',
          history: makeHistory(50),
          archived: true,
          pagination: makePagination({ page: 2, total: 120, totalPages: 3, hasNext: true, hasPrev: true }),
        },
      })
      .mockResolvedValue({
        data: {
          studentId: 'STU-1',
          history: makeHistory(5),
          archived: true,
          pagination: makePagination({ page: 1, total: 5 }),
        },
      });

    render(<StudentFeeHistory studentId="STU-1" />);
    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalledTimes(1));

    const statusSelect = screen.getByLabelText(/filter by payment status/i);
    fireEvent.change(statusSelect, { target: { value: 'unpaid' } });
    act(() => jest.runAllTimers());

    await waitFor(() => {
      const lastCall = api.getStudentFeeHistory.mock.calls.at(-1)[1];
      expect(lastCall.page).toBe(1);
    });
  });
});

// ── Paginate sequence ─────────────────────────────────────────────────────────

describe('paginate sequence', () => {
  function setupMultiPage() {
    api.getStudentFeeHistory
      .mockResolvedValueOnce({
        data: {
          studentId: 'STU-1',
          history: makeHistory(50),
          archived: true,
          pagination: makePagination({ page: 1, total: 120, totalPages: 3, hasNext: true, hasPrev: false }),
        },
      })
      .mockResolvedValue({
        data: {
          studentId: 'STU-1',
          history: makeHistory(50),
          archived: true,
          pagination: makePagination({ page: 2, total: 120, totalPages: 3, hasNext: true, hasPrev: true }),
        },
      });
  }

  it('renders pagination controls when there are multiple pages', async () => {
    setupMultiPage();
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: /fee history pagination/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /next page/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /previous page/i })).toBeInTheDocument();
    });
  });

  it('disables Prev on the first page', async () => {
    setupMultiPage();
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /previous page/i })).toBeDisabled();
    });
  });

  it('calls the API with page 2 when Next is clicked', async () => {
    setupMultiPage();
    render(<StudentFeeHistory studentId="STU-1" />);
    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /next page/i }));

    await waitFor(() => {
      expect(api.getStudentFeeHistory).toHaveBeenCalledWith(
        'STU-1',
        expect.objectContaining({ page: 2 })
      );
    });
  });

  it('shows the page indicator', async () => {
    setupMultiPage();
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(screen.getByText(/page 1 of 3/i)).toBeInTheDocument();
    });
  });

  it('does not render pagination controls when there is only one page', async () => {
    mockFeeHistory(makeHistory(5), makePagination({ total: 5, totalPages: 1 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalled());

    expect(
      screen.queryByRole('navigation', { name: /fee history pagination/i })
    ).not.toBeInTheDocument();
  });

  it('requests page 1 again when studentId changes', async () => {
    mockFeeHistory(makeHistory(3), makePagination({ total: 3 }));
    const { rerender } = render(<StudentFeeHistory studentId="STU-1" />);
    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalledTimes(1));

    rerender(<StudentFeeHistory studentId="STU-2" />);
    act(() => jest.runAllTimers());

    await waitFor(() => {
      expect(api.getStudentFeeHistory).toHaveBeenCalledWith('STU-2', expect.objectContaining({ page: 1 }));
    });
  });
});

// ── Keyboard navigation ───────────────────────────────────────────────────────

describe('keyboard navigation', () => {
  it('focuses the first row when the grid is first rendered', async () => {
    mockFeeHistory(makeHistory(5), makePagination({ total: 5 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      const rows = screen.getAllByRole('row').filter((r) => r.getAttribute('aria-rowindex') === '2');
      expect(rows[0]).toHaveAttribute('tabindex', '0');
    });
  });

  it('moves focus down with ArrowDown', async () => {
    mockFeeHistory(makeHistory(5), makePagination({ total: 5 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(1));

    const firstDataRow = screen
      .getAllByRole('row')
      .find((r) => r.getAttribute('aria-rowindex') === '2');

    fireEvent.keyDown(firstDataRow, { key: 'ArrowDown' });

    await waitFor(() => {
      const secondRow = screen
        .getAllByRole('row')
        .find((r) => r.getAttribute('aria-rowindex') === '3');
      expect(secondRow).toHaveAttribute('tabindex', '0');
    });
  });

  it('moves focus up with ArrowUp', async () => {
    mockFeeHistory(makeHistory(5), makePagination({ total: 5 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(1));

    // Move down to index 1 first.
    const firstDataRow = screen
      .getAllByRole('row')
      .find((r) => r.getAttribute('aria-rowindex') === '2');
    fireEvent.keyDown(firstDataRow, { key: 'ArrowDown' });

    await waitFor(() => {
      const secondRow = screen
        .getAllByRole('row')
        .find((r) => r.getAttribute('aria-rowindex') === '3');
      expect(secondRow).toHaveAttribute('tabindex', '0');
      // Now move back up.
      fireEvent.keyDown(secondRow, { key: 'ArrowUp' });
    });

    await waitFor(() => {
      expect(firstDataRow).toHaveAttribute('tabindex', '0');
    });
  });

  it('jumps to the last row with End', async () => {
    const history = makeHistory(5);
    mockFeeHistory(history, makePagination({ total: 5 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(1));

    const firstDataRow = screen
      .getAllByRole('row')
      .find((r) => r.getAttribute('aria-rowindex') === '2');

    fireEvent.keyDown(firstDataRow, { key: 'End' });

    await waitFor(() => {
      const lastRow = screen
        .getAllByRole('row')
        .find((r) => r.getAttribute('aria-rowindex') === String(history.length + 1));
      expect(lastRow).toHaveAttribute('tabindex', '0');
    });
  });

  it('jumps to the first row with Home', async () => {
    mockFeeHistory(makeHistory(5), makePagination({ total: 5 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(1));

    const firstDataRow = screen
      .getAllByRole('row')
      .find((r) => r.getAttribute('aria-rowindex') === '2');

    // Go to end first.
    fireEvent.keyDown(firstDataRow, { key: 'End' });
    await waitFor(() => {
      const lastRow = screen.getAllByRole('row').find((r) => r.getAttribute('aria-rowindex') === '6');
      fireEvent.keyDown(lastRow, { key: 'Home' });
    });

    await waitFor(() => {
      expect(firstDataRow).toHaveAttribute('tabindex', '0');
    });
  });

  it('does not go below index 0 with repeated ArrowUp', async () => {
    mockFeeHistory(makeHistory(3), makePagination({ total: 3 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(1));

    const firstDataRow = screen
      .getAllByRole('row')
      .find((r) => r.getAttribute('aria-rowindex') === '2');

    fireEvent.keyDown(firstDataRow, { key: 'ArrowUp' });
    fireEvent.keyDown(firstDataRow, { key: 'ArrowUp' });

    // Should still be on the first row.
    expect(firstDataRow).toHaveAttribute('tabindex', '0');
  });
});

// ── Accessibility attributes ──────────────────────────────────────────────────

describe('accessibility attributes', () => {
  it('the section has aria-label for screen readers', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(
        screen.getByRole('region', { name: /archived fee history/i })
      ).toBeInTheDocument();
    });
  });

  it('marks the section aria-busy=true while loading', async () => {
    // Never resolves so loading state persists.
    api.getStudentFeeHistory.mockReturnValue(new Promise(() => {}));
    render(<StudentFeeHistory studentId="STU-1" />);

    expect(
      screen.getByRole('region', { name: /archived fee history/i })
    ).toHaveAttribute('aria-busy', 'true');
  });

  it('removes aria-busy after load completes', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(
        screen.getByRole('region', { name: /archived fee history/i })
      ).toHaveAttribute('aria-busy', 'false');
    });
  });

  it('filter region has role=search', async () => {
    mockFeeHistory(makeHistory(2), makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => expect(api.getStudentFeeHistory).toHaveBeenCalled());

    expect(screen.getByRole('search')).toBeInTheDocument();
  });

  it('renders Paid / Unpaid status badges for each row', async () => {
    const history = [
      { ...makeHistory(1)[0], paid: true },
      { ...makeHistory(1)[0], _id: 'id-b', paid: false, category: 'Other' },
    ];
    mockFeeHistory(history, makePagination({ total: 2 }));
    render(<StudentFeeHistory studentId="STU-1" />);

    await waitFor(() => {
      expect(screen.getByText('Paid')).toBeInTheDocument();
      expect(screen.getByText('Unpaid')).toBeInTheDocument();
    });
  });
});
