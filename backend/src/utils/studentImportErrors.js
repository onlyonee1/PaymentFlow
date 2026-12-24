'use strict';

const maxFailures = Math.max(1, parseInt(process.env.BULK_IMPORT_MAX_FAILURES, 10) || 100);

function safeRawValue(field, value) {
  if (!field) return '';
  if (!['studentId', 'class', 'feeAmount'].includes(field)) return '[REDACTED]';
  const text = value == null ? '' : String(value);
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

function failureCategory(code) {
  switch (code) {
    case 'DUPLICATE_STUDENT_ID': return 'duplicate';
    case 'STUDENT_QUOTA_EXCEEDED': return 'quota';
    case 'FEE_STRUCTURE_NOT_FOUND': return 'fee';
    case 'INSERT_ERROR': return 'insert';
    default: return 'validation';
  }
}

module.exports = { maxFailures, safeRawValue, failureCategory };
