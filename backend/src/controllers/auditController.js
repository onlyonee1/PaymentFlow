'use strict';

const auditService = require('../services/auditService');
const {
  getAuditLogs,
  getRecentAuditLogs,
  verifyAuditChain,
  exportAuditLogs,
  streamAuditLogs,
} = auditService;

/**
 * GET /api/audit-logs
 *
 * Query parameters:
 *   - action: filter by action type
 *   - targetType: filter by target type (student, payment, fee, school)
 *   - performedBy: filter by actor (admin user)
 *   - startDate: filter by date range (ISO 8601)
 *   - endDate: filter by date range (ISO 8601)
 *   - cursor: opaque pagination cursor from a prior response's nextCursor field
 *   - limit: results per page (default: 50, max: 200)
 */
async function getAuditLogsEndpoint(req, res, next) {
  try {
    const { schoolId } = req;
    const { action, targetType, performedBy, result, search, startDate, endDate, cursor, limit } = req.query;

    if (limit && (isNaN(parseInt(limit, 10)) || parseInt(limit, 10) < 1)) {
      return res.status(400).json({ error: 'limit must be a positive integer', code: 'VALIDATION_ERROR' });
    }

    const auditResult = await getAuditLogs({
      schoolId,
      action,
      targetType,
      performedBy,
      result,
      search,
      startDate,
      endDate,
      cursor,
      limit: limit ? parseInt(limit, 10) : 50,
    });

    res.json(auditResult);
  } catch (err) {
    if (err.code === 'INVALID_CURSOR') {
      return res.status(400).json({ error: err.message, code: 'INVALID_CURSOR' });
    }
    next(err);
  }
}

/**
 * GET /api/audit-logs/recent
 *
 * Returns the most recent audit logs for dashboard display.
 *
 * Query parameters:
 *   - limit: number of recent logs (default: 10, max: 50)
 */
async function getRecentAuditLogsEndpoint(req, res, next) {
  try {
    const { schoolId } = req;
    const limit = Math.min(parseInt(req.query.limit, 10) || 10, 50);

    const logs = await getRecentAuditLogs(schoolId, limit);
    res.json(logs);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/audit/export
 *
 * Download all matching audit logs as CSV or JSON (for compliance exports).
 *
 * Query parameters (all optional):
 *   - format:      'csv' (default) or 'json'
 *   - action, targetType, performedBy, result: same filters as GET /api/audit
 *   - startDate, endDate: ISO 8601 date range
 *   - limit: max rows to export (default/max: 10 000)
 *
 * CSV columns: _id, schoolId, action, targetType, targetId, performedBy,
 *              result, errorMessage, ipAddress, createdAt
 */
async function exportAuditLogsEndpoint(req, res, next) {
  try {
    const { schoolId } = req;
    const {
      format = 'csv',
      action, targetType, performedBy, result,
      startDate, endDate, limit,
    } = req.query;

    const filters = {
      schoolId, action, targetType, performedBy, result,
      startDate, endDate, limit,
    };

    if (typeof streamAuditLogs === 'function') {
      return await streamAuditExport({ res, format, filters });
    }

    // Compatibility fallback for callers that mock or provide only the legacy
    // buffered service. Production uses streamAuditLogs above.
    const logs = await exportAuditLogs(filters);
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="audit-export.json"');
      return res.json(logs);
    }
    const CSV_COLUMNS = [
      '_id', 'schoolId', 'action', 'targetType', 'targetId',
      'performedBy', 'result', 'errorMessage', 'ipAddress', 'createdAt',
    ];

    function escapeCsv(value) {
      if (value == null) return '';
      const str = String(value);
      // Wrap in double-quotes if value contains a comma, newline, or double-quote
      if (str.includes(',') || str.includes('\n') || str.includes('"')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    }

    const header = CSV_COLUMNS.join(',');
    const rows = logs.map((log) =>
      CSV_COLUMNS.map((col) => escapeCsv(log[col])).join(',')
    );
    const csv = [header, ...rows].join('\r\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="audit-export.csv"');
    return res.send(csv);
  } catch (err) {
    next(err);
  }
}

const CSV_COLUMNS = [
  '_id', 'schoolId', 'action', 'targetType', 'targetId',
  'performedBy', 'result', 'errorMessage', 'ipAddress', 'createdAt',
];

function escapeCsv(value) {
  if (value == null) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('\n') || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function writeChunk(res, chunk) {
  return new Promise((resolve, reject) => {
    if (res.write(chunk) !== false) {
      resolve();
      return;
    }
    if (typeof res.once !== 'function') {
      resolve();
      return;
    }

    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onError = (err) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      res.removeListener('drain', onDrain);
      res.removeListener('error', onError);
    };
    res.once('drain', onDrain);
    res.once('error', onError);
  });
}

function addExportTrailers(res, status, rowCount, errorCode = null) {
  if (typeof res.addTrailers !== 'function') return;
  res.addTrailers({
    'X-Export-Status': status,
    'X-Export-Row-Count': String(rowCount),
    ...(errorCode && { 'X-Export-Error': errorCode }),
  });
}

async function streamAuditExport({ res, format, filters }) {
  const isNdjson = format === 'json';
  const extension = isNdjson ? 'ndjson' : 'csv';
  res.setHeader('Content-Type', isNdjson ? 'application/x-ndjson' : 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="audit-export.${extension}"`);
  res.setHeader('Trailer', 'X-Export-Status, X-Export-Row-Count, X-Export-Error');

  let rowCount = 0;
  let headersSent = false;
  try {
    if (!isNdjson) {
      await writeChunk(res, `${CSV_COLUMNS.join(',')}\r\n`);
      headersSent = true;
    }

    for await (const log of streamAuditLogs(filters)) {
      const chunk = isNdjson
        ? `${JSON.stringify(log)}\n`
        : `${CSV_COLUMNS.map((col) => escapeCsv(log[col])).join(',')}\r\n`;
      await writeChunk(res, chunk);
      rowCount += 1;
      headersSent = true;
    }

    addExportTrailers(res, 'success', rowCount);
    res.end();
  } catch (err) {
    if (!headersSent && !res.headersSent) throw err;

    const errorCode = err.code || 'STREAM_FAILED';
    if (isNdjson) {
      try {
        await writeChunk(res, `${JSON.stringify({
          type: 'export_metadata',
          status: 'partial',
          rows: rowCount,
          error: errorCode,
        })}\n`);
      } catch (_) {
        // The response is already unusable; trailers still carry the failure metadata.
      }
    }
    addExportTrailers(res, 'partial', rowCount, errorCode);
    res.end();
  }
}

module.exports = { getAuditLogsEndpoint, getRecentAuditLogsEndpoint, verifyChainEndpoint, exportAuditLogsEndpoint };

async function verifyChainEndpoint(req, res, next) {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 1000, 5000);
    const report = await verifyAuditChain(req.schoolId, { limit });
    res.json(report);
  } catch (err) {
    next(err);
  }
}
