/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import BulkImportPage from '../frontend/src/pages/bulk-import';
import { bulkImportStudents, getStudentImportStatus } from '../frontend/src/services/api';

jest.mock('../frontend/src/services/api', () => ({
  bulkImportStudents: jest.fn(),
  getStudentImportStatus: jest.fn(),
}));
jest.mock('../frontend/src/components/PageHero', () => () => null);

it('waits for the queued import and distinguishes displayed errors from total failures', async () => {
  bulkImportStudents.mockResolvedValue({ data: { jobId: 'job1', status: 'pending' } });
  let finish;
  getStudentImportStatus.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const { container } = render(<BulkImportPage />);
  const file = new File(['studentId,name,class\nxyz,A,B\nxyz,C,B'], 'students.csv', { type: 'text/csv' });
  fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [file] } });
  await screen.findByText('students.csv');
  fireEvent.click(screen.getByText('Upload CSV'));
  await screen.findByText('Stop tracking');
  expect(screen.queryByText(/Import complete/)).toBeNull();
  finish({ data: {
    status: 'completed', totalRows: 2, createdRows: 0, failedRows: 2, progressPercent: 100,
    failuresByCategory: { duplicate: 2 },
    errors: [{ row: 2, field: 'studentId', rawValue: 'xyz', error: 'Duplicate ID', code: 'DUPLICATE_STUDENT_ID' }],
  } });
  await screen.findByText(/Failed Rows \(1 of 2 shown\)/);
  expect(screen.getByText('xyz')).toBeTruthy();
  expect(screen.getByText('duplicate (2)')).toBeTruthy();
});
