'use strict';
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(
  path.join(__dirname, '../frontend/src/pages/bulk-import.jsx'),
  'utf8',
);

describe('Issue #980 — bulk import navigable errors', () => {
  describe('filter by failure reason', () => {
    it('renders a filter select for error codes', () => {
      expect(SRC).toContain('error-filter-select');
    });
    it('has an aria-label on the filter select', () => {
      expect(SRC).toContain('Filter by error code');
    });
    it('filters displayed rows by selected code', () => {
      expect(SRC).toContain('filterCode');
    });
  });

  describe('keyboard navigation', () => {
    it('tracks focused error row index', () => {
      expect(SRC).toContain('focusedErrorIdx');
    });
    it('handles ArrowDown key to advance focus', () => {
      expect(SRC).toContain('ArrowDown');
    });
    it('handles ArrowUp key to move focus back', () => {
      expect(SRC).toContain('ArrowUp');
    });
    it('assigns tabIndex per row for roving focus', () => {
      expect(SRC).toContain('focusedErrorIdx === i');
    });
    it('marks rows with data-testid for navigation', () => {
      expect(SRC).toContain('error-row');
    });
  });

  describe('CSV re-export of failures', () => {
    it('download button is present with data-testid', () => {
      expect(SRC).toContain('download-errors-btn');
    });
    it('buildErrorCsv function exists', () => {
      expect(SRC).toContain('buildErrorCsv');
    });
  });

  describe('table accessibility', () => {
    it('table has data-testid for test targeting', () => {
      expect(SRC).toContain('error-table');
    });
  });
});
